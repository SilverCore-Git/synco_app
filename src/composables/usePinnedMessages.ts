import { computed, ref, shallowRef } from 'vue';
import type { Socket } from 'socket.io-client';
import useWSocket from '@/composables/useWSocket';
import { user } from '@/assets/var';

/**
 * Messages épinglés de la conversation ouverte (salon texte ou DM).
 *
 * Une seule conversation est ouverte à la fois (le serveur ne garde le socket
 * que dans une salle thread:/dm:) : l'état est donc un singleton, partagé par
 * l'en-tête (bouton + panneau, PinnedMessagesButton.vue) et les messages
 * (action « Épingler »).
 *
 * La vue de la conversation (ThreadView, ChatView) s'enregistre comme hôte :
 * elle seule sait déchiffrer ses messages, charger l'historique plus ancien
 * et mettre à jour sa liste affichée.
 *
 * Point rouge : une épingle plus récente que la dernière ouverture du panneau
 * (seenAt, stocké côté serveur pour suivre l'utilisateur d'un appareil à
 * l'autre). Ses propres épingles ne comptent pas : le serveur avance seenAt.
 */

export type PinTarget = { threadId: string } | { recipientId: string };
export type PinKind = 'thread' | 'dm';

export interface PinEvent {
    messageId: string;
    pinnedAt: string | null;
    pinnedById: string | null;
}

export interface PinnedHost {
    kind: PinKind;
    target: PinTarget;
    /** Déchiffre des messages bruts du serveur (même forme que l'historique). */
    decrypt: (messages: any[]) => Promise<any[]>;
    /** Charge l'historique jusqu'au message puis le met en évidence. */
    jumpTo: (messageId: string) => Promise<void>;
    /** Reporte une (dés)épingle sur la liste affichée. */
    applyPin: (event: PinEvent) => void;
}

const host = shallowRef<PinnedHost | null>(null);

const count = ref(0);
const latestPinnedAt = ref<string | null>(null);
const latestPinnedById = ref<string | null>(null);
const seenAt = ref<string | null>(null);
const canPin = ref(false);

const panelOpen = ref(false);
const panelLoading = ref(false);
const panelError = ref<string | null>(null);
const pinnedMessages = ref<any[]>([]);

const targetKey = (t: PinTarget | null | undefined) =>
    !t ? null : 'threadId' in t ? `thread:${t.threadId}` : `dm:${t.recipientId}`;

const hasUnseen = computed(() => {
    if (!latestPinnedAt.value || count.value === 0) return false;
    if (latestPinnedById.value && latestPinnedById.value === user.value?.id) return false;
    if (!seenAt.value) return true;
    return new Date(latestPinnedAt.value).getTime() > new Date(seenAt.value).getTime();
});

const emitAck = async <T = any>(event: string, payload: unknown): Promise<T> => {
    const socket = await useWSocket();
    return new Promise((resolve) => {
        if (!socket.value) return resolve({ error: 'Non connecté au serveur.' } as T);
        socket.value.timeout(15000).emit(event, payload, (err: unknown, res: T) => {
            resolve(err ? ({ error: 'Le serveur ne répond pas.' } as T) : res);
        });
    });
};

const resetState = () => {
    count.value = 0;
    latestPinnedAt.value = null;
    latestPinnedById.value = null;
    seenAt.value = null;
    canPin.value = false;
    panelOpen.value = false;
    panelError.value = null;
    pinnedMessages.value = [];
};

const refreshStatus = async () => {
    const current = host.value;
    if (!current) return;
    const res = await emitAck<any>('pins:status', current.target);
    // Conversation quittée pendant la requête.
    if (host.value !== current || res?.error) return;
    count.value = res.count ?? 0;
    latestPinnedAt.value = res.latestPinnedAt ?? null;
    latestPinnedById.value = res.latestPinnedById ?? null;
    seenAt.value = res.seenAt ?? null;
    canPin.value = !!res.canPin;
};

const loadPinned = async () => {
    const current = host.value;
    if (!current) return;
    panelLoading.value = true;
    panelError.value = null;
    try {
        const res = await emitAck<any>('pins:list', current.target);
        if (host.value !== current) return;
        if (res?.error) { panelError.value = res.error; return; }
        canPin.value = !!res.canPin;
        const decrypted = await current.decrypt(res.messages ?? []);
        if (host.value !== current) return;
        pinnedMessages.value = decrypted;
        count.value = decrypted.length;
    } catch (e) {
        console.error('[pins] chargement impossible', e);
        if (host.value === current) panelError.value = 'Impossible de charger les messages épinglés.';
    } finally {
        if (host.value === current) panelLoading.value = false;
    }
};

const markSeen = () => {
    const current = host.value;
    if (!current) return;
    seenAt.value = new Date().toISOString();
    emitAck('pins:seen', current.target);
};

// ── Temps réel ──────────────────────────────────────────────────────────

const isForCurrent = (kind: PinKind, ev: { threadId?: string; participants?: string[] }) => {
    const current = host.value;
    if (!current || current.kind !== kind) return false;
    if ('threadId' in current.target) return ev.threadId === current.target.threadId;
    return !!ev.participants?.includes(current.target.recipientId) && !!user.value?.id && ev.participants.includes(user.value.id);
};

const onPinUpdated = (kind: PinKind) => (ev: PinEvent & { threadId?: string; participants?: string[] }) => {
    if (!isForCurrent(kind, ev)) return;
    host.value!.applyPin(ev);

    if (ev.pinnedAt) {
        latestPinnedAt.value = ev.pinnedAt;
        latestPinnedById.value = ev.pinnedById;
        // Panneau ouvert : l'épingle est vue en direct.
        if (panelOpen.value || ev.pinnedById === user.value?.id) seenAt.value = ev.pinnedAt;
    }
    if (panelOpen.value) loadPinned();
    else refreshStatus();
};

const onDeleted = (messageId: string) => {
    if (!pinnedMessages.value.some(m => m.id === messageId) && count.value === 0) return;
    pinnedMessages.value = pinnedMessages.value.filter(m => m.id !== messageId);
    refreshStatus();
};

const onThreadPin = onPinUpdated('thread');
const onDmPin = onPinUpdated('dm');
let boundSocket: Socket | null = null;

const bindSocket = async () => {
    const socket = (await useWSocket()).value;
    if (!socket || socket === boundSocket) return;
    if (boundSocket) {
        boundSocket.off('message-pin-updated', onThreadPin);
        boundSocket.off('dm:message-pin-updated', onDmPin);
        boundSocket.off('delete-message', onDeleted);
        boundSocket.off('dm:delete-message', onDeleted);
        boundSocket.off('connect', refreshStatus);
    }
    boundSocket = socket;
    // Handlers nommés : on ne retire jamais l'événement entier (d'autres
    // composants écoutent delete-message / connect).
    socket.on('message-pin-updated', onThreadPin);
    socket.on('dm:message-pin-updated', onDmPin);
    socket.on('delete-message', onDeleted);
    socket.on('dm:delete-message', onDeleted);
    socket.on('connect', refreshStatus);
};

// ── API ─────────────────────────────────────────────────────────────────

/**
 * Enregistre la conversation ouverte. Renvoie la fonction de retrait, à
 * appeler au changement de conversation ou au démontage.
 */
export const registerPinnedHost = (next: PinnedHost): (() => void) => {
    if (targetKey(host.value?.target) !== targetKey(next.target)) resetState();
    host.value = next;
    bindSocket().then(refreshStatus);
    return () => {
        if (host.value === next) {
            host.value = null;
            resetState();
        }
    };
};

export const usePinnedMessages = () => {

    const openPanel = async () => {
        panelOpen.value = true;
        markSeen();
        await loadPinned();
    };

    const closePanel = () => { panelOpen.value = false; };

    /** Épingle / désépingle ; résout avec un message d'erreur à afficher, ou null. */
    const togglePin = async (kind: PinKind, messageId: string, pinned: boolean): Promise<string | null> => {
        const res = await emitAck<any>('pins:toggle', { kind, messageId, pinned });
        if (res?.error) return res.error;
        if (!res?.unchanged && host.value) {
            host.value.applyPin({ messageId, pinnedAt: res.pinnedAt ?? null, pinnedById: res.pinnedById ?? null });
            if (!pinned) pinnedMessages.value = pinnedMessages.value.filter(m => m.id !== messageId);
        }
        return null;
    };

    /** L'action « Épingler » est proposée sur ce message (conversation ouverte, droit accordé). */
    const canPinMessage = (kind: PinKind, msg: { id: string; threadId?: string; senderId?: string | null; recipientId?: string }) => {
        const current = host.value;
        if (!current || current.kind !== kind || !canPin.value) return false;
        // Envoi pas encore confirmé par le serveur.
        if (String(msg.id).startsWith('temp-')) return false;
        if (kind === 'thread') return 'threadId' in current.target && msg.threadId === current.target.threadId;
        return true;
    };

    const jumpTo = async (messageId: string) => {
        panelOpen.value = false;
        await host.value?.jumpTo(messageId);
    };

    return {
        host,
        count,
        hasUnseen,
        canPin,
        panelOpen,
        panelLoading,
        panelError,
        pinnedMessages,
        openPanel,
        closePanel,
        togglePin,
        canPinMessage,
        jumpTo,
    };
};

/**
 * Charge des pages d'historique plus anciennes jusqu'à trouver un message
 * (ou épuiser l'historique). `loadOlder` doit passer `isBusy` à vrai de façon
 * synchrone, comme les « charger plus » des deux vues.
 */
export const revealByPaging = async (opts: {
    has: () => boolean;
    hasMore: () => boolean;
    isBusy: () => boolean;
    loadOlder: () => void;
    maxPages?: number;
}): Promise<boolean> => {
    const waitIdle = async () => {
        const deadline = Date.now() + 10000;
        while (opts.isBusy() && Date.now() < deadline) await new Promise(r => setTimeout(r, 60));
    };
    const max = opts.maxPages ?? 40;
    await waitIdle();
    for (let i = 0; i < max && !opts.has() && opts.hasMore(); i++) {
        opts.loadOlder();
        await waitIdle();
    }
    return opts.has();
};
