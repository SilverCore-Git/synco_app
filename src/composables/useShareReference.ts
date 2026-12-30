import { user } from '@/assets/var';
import useWSocket from '@/composables/useWSocket';
import {
    encryptMessageWithContentKey,
    E2EEUnloked,
} from '@/assets/utils/crypto';
import { KeyChangedError } from '@/assets/utils/keyPinning';
import { openServedThreadKey, THREAD_ACCESS_PAYLOAD, ThreadUpdateRequiredError, type ServedThreadAccess } from '@/assets/utils/threadKeys';
import { requireTrustedKey } from '@/assets/utils/keyTrust';
import { DmKeyUnusableError } from '@/assets/utils/dmCrypto';
import { UnprovenKeyError } from '@/assets/utils/keyVersions';
import { encryptDm, encryptThreadMessage } from '@/assets/utils/messageAuth';
import { buildReferenceToken, extractReferenceTokens, type ReferenceKind } from '@/composables/useReferences';

/**
 * Envoyer une référence <file:id>/<folder:id> dans un salon ou une DM
 * quelconque, depuis n'importe où dans l'app (ex. ShareToTargetModal lancé
 * depuis le file manager) — sans que la conversation cible soit déjà
 * ouverte/montée.
 *
 * Réutilise exactement les mêmes primitives que ChatTimeline.vue (send de
 * salon) et ChatView.vue (send de DM) : la clé socket/privateKey/E2EEUnloked
 * sont des singletons module-level (useWSocket, assets/utils/crypto), donc
 * rien n'empêche de rejouer ici le même chiffrement sans monter la vue de
 * chat correspondante.
 */

export type ShareTarget =
    | { kind: 'thread'; threadId: string; spaceId?: string }
    | { kind: 'dm'; recipientId: string; recipientPublicKey: string };

export interface ShareReferenceResult {
    ok: boolean;
    error?: string;
}

/**
 * Pointeur de provenance pour un message transféré — pure métadonnée de
 * navigation ("Voir l'original"), jamais une source de contenu : le serveur
 * la revalide par EXPÉDITEUR à l'envoi (messageTransferService) et par
 * LECTEUR à la résolution (GET /api/messages/transfer-origin), voir
 * forwardMessage ci-dessous.
 */
export interface TransferOrigin {
    kind: 'thread' | 'dm';
    id: string;
}

const buildContent = (refKind: ReferenceKind, refId: string, note?: string): string => {
    const token = buildReferenceToken(refKind, refId);
    return note?.trim() ? `${note.trim()}\n${token}` : token;
};

async function sendToThread(threadId: string, spaceId: string | undefined, content: string, transferOrigin?: TransferOrigin): Promise<ShareReferenceResult> {
    const socketRef = await useWSocket();
    const socket = socketRef.value;
    if (!socket) return { ok: false, error: 'Non connecté au serveur.' };

    if (!E2EEUnloked.value) return { ok: false, error: 'Déverrouillez le chiffrement (code PIN) pour partager ce fichier.' };
    let key: CryptoKey;
    let keyVersion: number;
    try {
        ({ key, version: keyVersion } = await openServedThreadKey(threadId, await new Promise<ServedThreadAccess>((resolve) => {
            socket.timeout(10000).emit('get-thread-access', THREAD_ACCESS_PAYLOAD(threadId), (err: Error | null, res: ServedThreadAccess) => {
                resolve(err ? { error: "Le serveur n'a pas répondu." } : res);
            });
        })));
    } catch (e) {
        if (e instanceof KeyChangedError) {
            return { ok: false, error: 'La clé de sécurité de ce salon a changé — ouvrez-le pour vérifier avant de partager.' };
        }
        if (e instanceof ThreadUpdateRequiredError) return { ok: false, error: e.message };
        console.error('[useShareReference] thread key error:', e);
        return { ok: false, error: e instanceof Error && e.message ? e.message : 'Échec du déchiffrement de la clé du salon.' };
    }

    const { ciphertext, iv } = user.value?.id
        ? await encryptThreadMessage(content, key, { threadId, senderId: user.value.id })
        : await encryptMessageWithContentKey(content, key);
    const references = extractReferenceTokens(content);

    const response: any = await new Promise((resolve) => {
        socket.emit('send-message', {
            threadId,
            content: ciphertext,
            iv,
            nonce: `n_${Date.now()}`,
            context: spaceId ? 'workspace' : 'home',
            references,
            transferOrigin,
            keyVersion,
        }, (res: any) => resolve(res));
    });

    if (response?.error) return { ok: false, error: response.error };
    return { ok: true };
}

async function sendToDM(recipientId: string, recipientPublicKey: string, content: string, transferOrigin?: TransferOrigin): Promise<ShareReferenceResult> {
    const socketRef = await useWSocket();
    const socket = socketRef.value;
    if (!socket) return { ok: false, error: 'Non connecté au serveur.' };
    if (!E2EEUnloked.value) return { ok: false, error: 'Déverrouillez le chiffrement (code PIN) pour partager ce fichier.' };

    try {
        await requireTrustedKey(recipientId, recipientPublicKey);
    } catch {
        return { ok: false, error: 'La clé de sécurité de ce contact a changé — ouvrez la conversation pour vérifier avant de partager.' };
    }

    let encrypted;
    try {
        if (!user.value?.id) throw new Error('Session introuvable.');
        encrypted = await encryptDm(content, recipientPublicKey, user.value.publicKey || undefined, { senderId: user.value.id, recipientId });
    } catch (e) {
        console.error('[useShareReference] DM encryption failed:', e);
        return { ok: false, error: e instanceof UnprovenKeyError || e instanceof DmKeyUnusableError ? e.message : 'Erreur lors du chiffrement.' };
    }

    const references = extractReferenceTokens(content);
    const payload = {
        recipientId,
        content: encrypted.ciphertext,
        encryptedAesKey: encrypted.encryptedAesKey,
        selfEncryptedAesKey: encrypted.selfEncryptedAesKey || undefined,
        nonce: encrypted.iv,
        isE2EE: true,
        references,
        transferOrigin,
    };

    const response: any = await new Promise((resolve) => {
        socket.timeout(10000).emit('dm:send-message', payload, (err: Error | null, res: any) => {
            resolve(err ? { error: "Le serveur n'a pas répondu." } : res);
        });
    });

    if (response?.error) return { ok: false, error: response.error };
    return { ok: true };
}

/** Partage une référence fichier/dossier vers un salon ou une DM, avec une note optionnelle. */
export async function shareReference(
    target: ShareTarget,
    ref: { kind: 'file' | 'folder'; id: string },
    note?: string
): Promise<ShareReferenceResult> {
    const content = buildContent(ref.kind, ref.id, note);
    return target.kind === 'thread'
        ? sendToThread(target.threadId, target.spaceId, content)
        : sendToDM(target.recipientId, target.recipientPublicKey, content);
}

/**
 * Transfère un message déjà déchiffré (son contenu en mémoire, puisqu'il est
 * affiché) vers un autre salon ou une DM — contrairement à shareReference,
 * `content` n'est PAS une référence `<kind:id>` mais le texte déjà prêt à
 * chiffrer pour la destination (attribution + citation, voir
 * ChatMessage.vue/ThreadMessage.vue). `origin` ne voyage que comme métadonnée
 * de navigation (voir TransferOrigin) : le serveur la revalide par
 * expéditeur avant de la persister, jamais utilisée pour reconstruire le
 * contenu lui-même.
 */
export async function forwardMessage(
    target: ShareTarget,
    content: string,
    origin: TransferOrigin
): Promise<ShareReferenceResult> {
    return target.kind === 'thread'
        ? sendToThread(target.threadId, target.spaceId, content, origin)
        : sendToDM(target.recipientId, target.recipientPublicKey, content, origin);
}
