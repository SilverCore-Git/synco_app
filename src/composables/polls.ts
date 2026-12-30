import { watch, type InjectionKey, type Ref } from 'vue';

/** Socket de la vue (obtenu après le montage) ; accesseur plutôt que Ref : `ref<Socket>` déballe son type. */
export type SocketSource = () => Socket | null | undefined;
import type { Socket } from 'socket.io-client';
import type { DMMessage, Message } from '@/types/types';
import { encryptMessageWithContentKey, openDmMessageKey, privateKey } from '@/assets/utils/crypto';
import { isConversationKeyDm, type DmKeyAt } from '@/assets/utils/messageAuth';
import { isD5Nonce, parseD4, parseD5 } from '@/assets/utils/msgV5';
import { dmKeyAtFor } from '@/assets/utils/dmCrypto';
import type { MessageKeyResolver } from '@/assets/utils/decryptMessages';
import { user } from '@/assets/var';

/**
 * Sondages (vibe/features/POLLS_FEATURE.md).
 *
 * Un sondage est un message : sa question est le contenu chiffré du message (salon : `isPoll`, MP :
 * `type: 'poll'`), ses réglages et ses votes vivent côté serveur (`poll:*`). Les libellés des options, « Autre »
 * compris, sont chiffrés sous la clé du message : clé du salon à sa version (`keyVersion`), ou clé du MP (dmPollKey).
 *
 * La carte (PollCard.vue) n'a qu'une dépendance : le PollContext fourni par la conversation (ChatTimeline pour
 * un salon, ChatView pour un MP), sous POLL_CONTEXT_KEY.
 */

export type PollKind = 'thread' | 'dm';
export type PollMessage = Message | DMMessage;

export const POLL_LIMITS = {
    minOptions: 2,
    maxOptions: 20,
    maxTotalOptions: 50,
    /** Texte clair d'une option ou de la question, avant chiffrement. */
    maxOptionLength: 200,
    maxQuestionLength: 500,
} as const;

/** Ce que remplit la fenêtre « Nouveau sondage ». */
export interface PollDraft {
    question: string;
    options: string[];
    anonymous: boolean;
    multipleChoice: boolean;
    allowOther: boolean;
    endsAt: Date | null;
}

export interface EncryptedLabel { label: string; iv: string }

/** Champ `poll` de send-message / dm:send-message (la question part dans `content`). */
export interface OutgoingPoll {
    options: EncryptedLabel[];
    anonymous: boolean;
    multipleChoice: boolean;
    allowOther: boolean;
    endsAt: string | null;
}

export interface PollOptionState {
    id: string;
    label: string;
    iv: string;
    keyVersion: number | null;
    isOther: boolean;
    count: number;
    /** Derniers votants (3 au plus) ; absent : sondage anonyme. */
    voters?: string[];
}

export interface PollState {
    id: string;
    kind: PollKind;
    messageId: string;
    creatorId: string;
    anonymous: boolean;
    multipleChoice: boolean;
    allowOther: boolean;
    endsAt: string | null;
    closedAt: string | null;
    createdAt: string;
    totalVoters: number;
    options: PollOptionState[];
    /** Absent d'une diffusion `poll:updated` (état public) : on garde alors ses votes connus. */
    myVotes?: string[];
    /** Rendu par `poll:get` seulement. */
    canAddOption?: boolean;
}

export const isPollMessage = (msg: PollMessage): boolean =>
    ('isPoll' in msg && !!msg.isPoll) || ('type' in msg && msg.type === 'poll');

export const isPollOpen = (poll: Pick<PollState, 'closedAt' | 'endsAt'>, now: number = Date.now()): boolean =>
    !poll.closedAt && (!poll.endsAt || new Date(poll.endsAt).getTime() > now);

/**
 * Choix complet après un clic sur une option : choix unique, l'option remplace le choix (un second clic le
 * retire) ; vote multiple, elle s'ajoute ou se retire.
 */
export const nextSelection = (current: readonly string[], optionId: string, multipleChoice: boolean): string[] => {
    const has = current.includes(optionId);
    if (multipleChoice) return has ? current.filter(id => id !== optionId) : [...current, optionId];
    return has ? [] : [optionId];
};

/** Part d'une option, en pour cent entier, sur les votants distincts (vote multiple : le total peut dépasser 100). */
export const optionPercent = (count: number, totalVoters: number): number =>
    totalVoters > 0 ? Math.round((count / totalVoters) * 100) : 0;

/** Une option déjà présente (casse et espaces ignorés) : « Autre » vote pour elle au lieu d'en créer une seconde. */
export const findSameLabel = (labels: ReadonlyMap<string, string>, text: string): string | undefined => {
    const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr');
    const wanted = norm(text);
    for (const [id, label] of labels) if (norm(label) === wanted) return id;
    return undefined;
};

/** Brouillon valide : question, au moins deux options distinctes non vides, fin dans le futur. */
export const draftProblem = (draft: PollDraft, now: number = Date.now()): string | null => {
    if (!draft.question.trim()) return 'Posez une question.';
    const options = draft.options.map(o => o.trim()).filter(Boolean);
    if (options.length < POLL_LIMITS.minOptions) return 'Proposez au moins deux options.';
    if (new Set(options.map(o => o.toLocaleLowerCase('fr'))).size !== options.length) return 'Deux options sont identiques.';
    if (draft.endsAt && draft.endsAt.getTime() <= now) return 'La fin doit être dans le futur.';
    return null;
};


// ── Transport ─────────────────────────────────────────────────────────────

type Ack<T> = T | { error: string };

export interface PollApi {
    get(messageId: string): Promise<PollState>;
    vote(messageId: string, optionIds: string[]): Promise<PollState>;
    addOption(messageId: string, label: EncryptedLabel, keyVersion?: number): Promise<PollState>;
    close(messageId: string): Promise<PollState>;
    voters(messageId: string, optionId: string): Promise<string[]>;
    /** Diffusions du serveur ; renvoie la fonction de désabonnement. */
    subscribe(messageId: string, onUpdate: (poll: PollState) => void, onMyVotes: (myVotes: string[]) => void): () => void;
}

const POLL_TIMEOUT_MS = 10000;

export const createSocketPollApi = (socket: SocketSource, kind: PollKind): PollApi => {

    const call = <T>(event: string, payload: Record<string, unknown>): Promise<T> => new Promise((resolve, reject) => {
        const sock = socket();
        if (!sock) return reject(new Error('Non connecté au serveur.'));
        sock.timeout(POLL_TIMEOUT_MS).emit(event, { kind, ...payload }, (err: Error | null, res: Ack<T>) => {
            if (err) return reject(new Error('Le serveur n\'a pas répondu.'));
            if (res && typeof res === 'object' && 'error' in res) return reject(new Error(res.error));
            resolve(res as T);
        });
    });

    return {
        get: (messageId) => call<PollState>('poll:get', { messageId }),
        vote: (messageId, optionIds) => call<PollState>('poll:vote', { messageId, optionIds }),
        addOption: (messageId, label, keyVersion) => call<PollState>('poll:add-option', { messageId, ...label, keyVersion }),
        close: (messageId) => call<PollState>('poll:close', { messageId }),
        voters: async (messageId, optionId) => (await call<{ userIds: string[] }>('poll:voters', { messageId, optionId })).userIds,
        subscribe: (messageId, onUpdate, onMyVotes) => {
            const updated = (poll: PollState) => { if (poll.kind === kind && poll.messageId === messageId) onUpdate(poll); };
            const mine = (data: { kind: PollKind; messageId: string; myVotes: string[] }) => {
                if (data.kind === kind && data.messageId === messageId) onMyVotes(data.myVotes);
            };
            const detach = (sock: Socket | null | undefined) => {
                sock?.off('poll:updated', updated);
                sock?.off('poll:my-votes', mine);
            };
            // Socket obtenu après le montage (ThreadView, ChatView) : on s'accroche dès qu'il existe.
            const stop = watch(socket, (sock, previous) => {
                detach(previous);
                sock?.on('poll:updated', updated);
                sock?.on('poll:my-votes', mine);
            }, { immediate: true });
            return () => { stop(); detach(socket()); };
        },
    };

};


// ── Chiffrement des libellés ──────────────────────────────────────────────

export interface PollContext {
    kind: PollKind;
    api: PollApi;
    /** Chiffre un libellé « Autre » sous la clé courante du message ; `keyVersion` à transmettre (salon). */
    encryptOption(msg: PollMessage, text: string): Promise<EncryptedLabel & { keyVersion?: number }>;
    /** Déchiffre le libellé d'une option ; lève si la clé manque. */
    decryptOption(msg: PollMessage, option: Pick<PollOptionState, 'label' | 'iv' | 'keyVersion'>): Promise<string>;
}

export const POLL_CONTEXT_KEY: InjectionKey<PollContext> = Symbol('pollContext');

export const encryptLabels = async (texts: string[], key: CryptoKey): Promise<EncryptedLabel[]> =>
    Promise.all(texts.map(async t => {
        const { ciphertext, iv } = await encryptMessageWithContentKey(t, key);
        return { label: ciphertext, iv };
    }));

const UNDECRYPTABLE = Symbol('undecryptable');

/** decryptMessageWithContentKey rend un texte d'erreur au lieu de lever : on lève, la carte affiche l'état. */
const decryptLabel = async (option: Pick<PollOptionState, 'label' | 'iv'>, key: CryptoKey): Promise<string> => {
    try {
        const ciphertext = Uint8Array.from(atob(option.label), c => c.charCodeAt(0));
        const iv = Uint8Array.from(atob(option.iv), c => c.charCodeAt(0));
        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext));
    } catch {
        throw UNDECRYPTABLE;
    }
};

/** Salon : clé courante pour écrire, clé de la version de chaque option pour lire (rotation, docs/plan/14 §3.3). */
export const threadPollContext = (opts: {
    socket: SocketSource;
    encryptionKey: Readonly<Ref<CryptoKey | null>>;
    decryptionKey?: Readonly<Ref<CryptoKey | MessageKeyResolver | null>>;
    keyVersion?: Readonly<Ref<number>>;
}): PollContext => ({
    kind: 'thread',
    api: createSocketPollApi(opts.socket, 'thread'),
    encryptOption: async (_msg, text) => {
        const key = opts.encryptionKey.value;
        if (!key) throw new Error('Clé du salon indisponible.');
        const [label] = await encryptLabels([text], key);
        return { ...label!, keyVersion: opts.keyVersion?.value };
    },
    decryptOption: async (msg, option) => {
        const source = opts.decryptionKey?.value ?? opts.encryptionKey.value;
        const key = typeof source === 'function'
            ? await source({ ...(msg as Message), keyVersion: option.keyVersion })
            : source;
        if (!key) throw UNDECRYPTABLE;
        return decryptLabel(option, key);
    },
});

/**
 * Clé des libellés d'un sondage de MP. Message d'un compte v5 (`d4`, `d5`) : clé de conversation, à la version que
 * cite le message. Message antérieur : sa clé AES, ouverte avec ma clé privée RSA (courante ou archivée).
 */
export async function dmPollKey(
    dm: Pick<DMMessage, 'senderId' | 'recipientId' | 'nonce'> & { encryptedAesKey?: string | null; selfEncryptedAesKey?: string | null },
    keyAt: DmKeyAt = dmKeyAtFor(dm.senderId, dm.recipientId),
): Promise<CryptoKey> {
    const nonce = dm.nonce;
    if (nonce && isConversationKeyDm(nonce)) {
        const { k } = isD5Nonce(nonce) ? parseD5(nonce) : parseD4(nonce);
        return keyAt(k);
    }
    const wrapped = dm.senderId === user.value?.id ? dm.selfEncryptedAesKey : dm.encryptedAesKey;
    if (!wrapped) throw UNDECRYPTABLE;
    return openDmMessageKey(wrapped, privateKey.value);
}

/** MP : clé du message porteur, ouverte une fois par message. */
export const dmPollContext = (socket: SocketSource): PollContext => {
    const keys = new Map<string, Promise<CryptoKey>>();
    const keyOf = (msg: PollMessage): Promise<CryptoKey> => {
        const dm = msg as DMMessage;
        let key = keys.get(dm.id);
        if (!key) {
            key = dmPollKey(dm);
            key.catch(() => keys.delete(dm.id));
            keys.set(dm.id, key);
        }
        return key;
    };
    return {
        kind: 'dm',
        api: createSocketPollApi(socket, 'dm'),
        encryptOption: async (msg, text) => {
            const [label] = await encryptLabels([text], await keyOf(msg));
            return label!;
        },
        decryptOption: async (msg, option) => decryptLabel(option, await keyOf(msg)),
    };
};

/** Brouillon → champ `poll` à envoyer avec le message (la question part chiffrée dans `content`). */
export const outgoingPoll = async (draft: PollDraft, key: CryptoKey): Promise<OutgoingPoll> => ({
    options: await encryptLabels(draft.options.map(o => o.trim()).filter(Boolean), key),
    anonymous: draft.anonymous,
    multipleChoice: draft.multipleChoice,
    allowOther: draft.allowOther,
    endsAt: draft.endsAt ? draft.endsAt.toISOString() : null,
});
