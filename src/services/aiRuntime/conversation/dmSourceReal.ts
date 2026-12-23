/**
 * Branchement réel de `DmSource` : annuaire de l'org ouverte, socket `join-dm`, déchiffrement de l'appareil
 * (mêmes fonctions que `ChatView.vue`). À vérifier à la main dans le navigateur (recette).
 */
import { openedOrg, user } from '@/assets/var';
import { E2EEUnloked, decryptFromPeer, privateKey } from '@/assets/utils/crypto';
import { decryptDmV2, dmMessageSeal, findReplayedDms, isAuthenticatedDmNonce, isConversationKeyDm } from '@/assets/utils/messageAuth';
import { dmKeyAtFor } from '@/assets/utils/dmCrypto';
import useWSocket from '@/composables/useWSocket';
import { filterPeers, toLines, LOAD_LIMIT, type DmSource, type RawDm } from './dmSource';

const JOIN_TIMEOUT_MS = 15_000;

async function decryptOne(msg: RawDm, replayed: boolean): Promise<{ text: string; ok: boolean }> {
    const me = user.value?.id;
    if (!me || !E2EEUnloked.value || !privateKey.value || !msg.isE2EE || !msg.nonce) return { text: '', ok: false };
    const key = msg.senderId === me ? msg.selfEncryptedAesKey : msg.encryptedAesKey;
    if (!key && !isConversationKeyDm(msg.nonce)) return { text: '', ok: false };
    try {
        if (isAuthenticatedDmNonce(msg.nonce)) {
            const { text, auth } = await decryptDmV2({ ...msg, nonce: msg.nonce }, key, privateKey.value, { senderId: msg.senderId, recipientId: msg.recipientId, createdAt: msg.createdAt }, replayed, dmKeyAtFor(msg.senderId, msg.recipientId));
            return { text, ok: auth !== 'invalid' };
        }
        if (!key) return { text: '', ok: false };
        return { text: await decryptFromPeer(msg.content, key, msg.nonce, privateKey.value, dmMessageSeal({ senderId: msg.senderId, recipientId: msg.recipientId })), ok: true };
    } catch {
        return { text: '', ok: false };
    }
}

export function createRealDmSource(): DmSource {
    return {
        searchPeers: query => filterPeers(
            (openedOrg.value?.members ?? []).map(m => ({ id: m.user?.id ?? m.userId, name: m.user?.name ?? '', pseudo: m.user?.pseudo ?? null })),
            user.value?.id,
            query,
        ),
        async loadLines(peerId, last) {
            const me = user.value?.id;
            if (!me) return [];
            const ws = await useWSocket();
            const socket = ws.value;
            if (!socket) throw new Error('socket_unavailable');
            const res: { error?: string; messages?: RawDm[] } = await new Promise(resolve => {
                socket.timeout(JOIN_TIMEOUT_MS).emit('join-dm', { recipientId: peerId, orgId: openedOrg.value?.id, joinId: Date.now() }, (err: Error | null, r: { error?: string; messages?: RawDm[] }) =>
                    resolve(err ? { error: 'timeout' } : r));
            });
            if (res.error || !res.messages) throw new Error(res.error ?? 'no_messages');
            return toLines(res.messages, { me, decrypt: decryptOne, findReplayed: list => findReplayedDms(list as never) }, Math.min(last, LOAD_LIMIT));
        },
    };
}
