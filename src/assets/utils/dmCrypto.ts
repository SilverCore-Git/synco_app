import sfetch from './sfetch';
import { privateKey, E2EEUnloked, kemUnlocked, decryptSpaceKeyWithRsa, generateSpaceKey, encryptSpaceKeyForMember, verifiedOwnPublicKey } from './crypto';
import { openedOrg, user } from '@/assets/var';
import { registerKeyCache } from './keyCaches';
import { requireTrustedKey, resolveRecipientKey } from './keyTrust';
import { deriveKeyAtVersion, verifyServedKeyEnvelope, type FetchChainPage } from './keyVersions';
import { sealKeyChainLink, type ChainContext } from './keyChain';
import { pinOrCheckKey } from './keyPinning';
import { dmSealContext, encryptionKeyKind } from './pqKem';
import { dmEnvelopeContext, signKeyEnvelope } from './keyEnvelope';

// Cache for DM conversation keys, keyed by peerId
const dmKeyCache = new Map<string, CryptoKey>();
const dmKeyVersionCache = new Map<string, number>();
// Appels en cours, cf. workspaceKeyInflight dans workspaceCrypto.ts.
const dmKeyInflight = new Map<string, Promise<{ key: CryptoKey, version: number }>>();
// Clés par version (`peerId|version`), pour les MP `d4` chiffrés avec une version antérieure.
const dmKeyByVersion = new Map<string, CryptoKey>();
const dmKeyAtInflight = new Map<string, Promise<CryptoKey>>();

// Cf. workspaceCrypto.ts : restait utilisable après un verrouillage manuel
// de l'E2EE avant ce registre (audit FC10).
registerKeyCache(() => {
    dmKeyCache.clear();
    dmKeyVersionCache.clear();
    dmKeyInflight.clear();
    dmKeyByVersion.clear();
    dmKeyAtInflight.clear();
});

/**
 * Gets the persistent DMConversationKey shared with peerId.
 * If it doesn't exist yet, generates a new one (v1), wraps it for both
 * participants (self + peer), and saves it.
 *
 * Mirrors getWorkspaceKey() in workspaceCrypto.ts, but a DM conversation
 * only ever has 2 participants — no "admin distributes to everyone" step,
 * whoever gets there first (sender or recipient) can mint version 1.
 */
export function getDMConversationKey(peerId: string): Promise<{ key: CryptoKey, version: number }> {
    const inflight = dmKeyInflight.get(peerId);
    if (inflight) return inflight;
    const promise = resolveDMConversationKey(peerId).finally(() => dmKeyInflight.delete(peerId));
    dmKeyInflight.set(peerId, promise);
    return promise;
}

interface ServedDmKey { encryptedKey: string; version: number; creatorId?: string | null; commitment?: string | null; signature?: string | null; rotationDue?: boolean }

async function openServedKey(peerId: string, data: ServedDmKey): Promise<CryptoKey> {
    const me = user.value?.id ?? '';
    const key = await decryptSpaceKeyWithRsa(data.encryptedKey, privateKey.value, { ctx: dmSealContext(me, peerId), version: data.version });
    // audit FC4 §2 : contexte signé par le créateur (`dm:<son pair>`), qui est `dm:<moi>` quand le pair l'a créée.
    // Version ≥ 2 (rotation, D47) : enveloppe exigée, signée par l'un des deux participants.
    await verifyServedKeyEnvelope(key, dmEnvelopeContext(data.creatorId, peerId, me), data.version, data, [me, peerId]);
    await pinOrCheckKey(key, `dm:${peerId}`, data.version); // audit FC4 §1
    return key;
}

async function fetchDMConversationKey(peerId: string, response?: Response): Promise<{ key: CryptoKey, version: number } | null> {
    const res = response ?? await sfetch(`/api/dm/${peerId}/key`, { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json() as ServedDmKey;
    const key = await openServedKey(peerId, data);
    dmKeyByVersion.set(`${peerId}|${data.version}`, key);
    dmKeyCache.set(peerId, key);
    dmKeyVersionCache.set(peerId, data.version);
    if (data.rotationDue) scheduleDmRotation(peerId);
    return { key, version: data.version };
}

// --- Rotation (E2EE v5, D47) -----------------------------------------------------------------------------------------

/** Conversations déjà traitées pendant cette session : une seule tentative chacune. */
const rotationTried = new Set<string>();
registerKeyCache(() => rotationTried.clear());

/** Oublie la clé courante d'une conversation (l'autre participant, ou un autre appareil, vient de la renouveler). */
export function forgetDMConversationKey(peerId: string): void {
    dmKeyCache.delete(peerId);
    dmKeyVersionCache.delete(peerId);
}

function scheduleDmRotation(peerId: string): void {
    if (rotationTried.has(peerId) || !kemUnlocked.value) return;
    rotationTried.add(peerId);
    void rotateDMConversationKey(peerId).catch((e) => console.warn('[E2EE v5] clé de conversation non renouvelée :', e));
}

/**
 * Remplace la clé d'une conversation dont les deux participants sont en v5 et qui a encore une copie scellée en RSA :
 * version suivante scellée `pq1` pour chacun, ancienne clé enfermée sous la nouvelle (`skc1`). Faux si l'autre
 * participant l'a déjà fait (sa clé fait foi).
 */
export async function rotateDMConversationKey(peerId: string): Promise<boolean> {
    const me = user.value?.id;
    const own = await verifiedOwnPublicKey(user.value?.publicKey);
    const peerServed = peerId === me ? own : openedOrg.value?.members?.find(m => m.user?.id === peerId)?.user?.publicKey;
    if (!me || !own || !peerServed || encryptionKeyKind(own) !== 'ml-kem-1024' || encryptionKeyKind(peerServed) !== 'ml-kem-1024') return false;
    // resolveRecipientKey, sans dialogue : une clé du pair qui a changé sans preuve arrête la rotation.
    const peerKey = peerId === me ? own : await resolveRecipientKey(peerId, peerServed);

    const current = await getDMConversationKey(peerId);
    const version = current.version + 1;
    const ctx = dmSealContext(me, peerId);
    const next = await generateSpaceKey();
    const envelope = await signKeyEnvelope(next, `dm:${peerId}`, version);
    const body = {
        fromVersion: current.version,
        encryptedKeyForMe: await encryptSpaceKeyForMember(next, own, { ctx, version }),
        encryptedKeyForPeer: await encryptSpaceKeyForMember(next, peerKey, { ctx, version }),
        ...envelope,
        chain: await sealKeyChainLink(next, await crypto.subtle.exportKey('raw', current.key), ctx as ChainContext, version),
    };
    const res = await sfetch(`/api/dm/${peerId}/key/rotate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
        forgetDMConversationKey(peerId);
        if (res.status === 409) return false;
        throw new Error(`DM key rotation failed: ${res.status}`);
    }
    await pinOrCheckKey(next, `dm:${peerId}`, version);
    dmKeyByVersion.set(`${peerId}|${version}`, next);
    dmKeyCache.set(peerId, next);
    dmKeyVersionCache.set(peerId, version);
    return true;
}

const dmChainFetcher = (peerId: string): FetchChainPage => async () => {
    const res = await sfetch(`/api/dm/${peerId}/key/chain`, { method: 'GET' });
    return res.ok ? { links: ((await res.json()) as { links: Array<{ version: number; chain: string }> }).links, next: null } : null;
};

/**
 * Clé de conversation de version `version` (E2EE v5, D27 : un MP `d4` cite la version k avec laquelle il est
 * chiffré ; un fichier, celle qui emballe sa clé) : la courante, ou une ancienne dérivée par la chaîne `skc1`.
 */
export function getDMConversationKeyAt(peerId: string, version: number): Promise<CryptoKey> {
    if (!Number.isSafeInteger(version) || version < 1) return Promise.reject(new Error('Invalid DM key version'));
    const id = `${peerId}|${version}`;
    const cached = dmKeyByVersion.get(id);
    if (cached) return Promise.resolve(cached);
    if (dmKeyVersionCache.get(peerId) === version) return Promise.resolve(dmKeyCache.get(peerId)!);
    const inflight = dmKeyAtInflight.get(id);
    if (inflight) return inflight;
    const promise = (async () => {
        if (!E2EEUnloked.value) throw new Error('Private key not loaded');
        let current = await getDMConversationKey(peerId);
        if (current.version < version) {
            // Renouvelée depuis : la clé en mémoire est périmée.
            forgetDMConversationKey(peerId);
            current = await getDMConversationKey(peerId);
        }
        const key = await deriveKeyAtVersion(dmSealContext(user.value?.id ?? '', peerId) as ChainContext, current, version, dmChainFetcher(peerId), `dm:${peerId}`);
        dmKeyByVersion.set(id, key);
        return key;
    })().finally(() => dmKeyAtInflight.delete(id));
    dmKeyAtInflight.set(id, promise);
    return promise;
}

async function resolveDMConversationKey(peerId: string): Promise<{ key: CryptoKey, version: number }> {

    // 1. Check cache
    if (dmKeyCache.has(peerId)) {
        return {
            key: dmKeyCache.get(peerId)!,
            version: dmKeyVersionCache.get(peerId)!
        };
    }

    if (!E2EEUnloked.value) {
        throw new Error("Private key not loaded");
    }

    // 2. Fetch the current key for this conversation
    try {
        const response = await sfetch(`/api/dm/${peerId}/key`, { method: 'GET' });

        if (response.ok) {
            return (await fetchDMConversationKey(peerId, response))!;
        }
        else if (response.status === 404)
        {
            // 3. Key doesn't exist yet: generate it and wrap it for both participants
            const peerPublicKey = openedOrg.value?.members?.find(m => m.user?.id === peerId)?.user?.publicKey;
            if (!peerPublicKey) {
                throw new Error("Recipient's public key not available");
            }
            if (!user.value?.publicKey) {
                throw new Error("Own public key not available");
            }

            const newKey = await generateSpaceKey();

            // Clé épinglée du pair (audit FC1) : la clé de conversation
            // chiffre toutes les pièces jointes du DM.
            // Scellé lié au contexte commun aux deux participants (D30) et à la version 1.
            const seal = { ctx: dmSealContext(user.value.id, peerId), version: 1 };
            const encryptedKeyForPeer = await encryptSpaceKeyForMember(newKey, await requireTrustedKey(peerId, peerPublicKey), seal);
            const encryptedKeyForMe = await encryptSpaceKeyForMember(newKey, user.value.publicKey, seal);
            const envelope = await signKeyEnvelope(newKey, `dm:${peerId}`, 1).catch(() => null);

            const saveResponse = await sfetch(`/api/dm/${peerId}/key`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ encryptedKeyForMe, encryptedKeyForPeer, ...envelope })
            });

            if (saveResponse.status === 409) {
                // Le pair a créé la clé en même temps que nous : la sienne
                // fait foi, la nôtre est jetée.
                const persisted = await fetchDMConversationKey(peerId);
                if (!persisted) throw new Error("Failed to fetch concurrently created DMConversationKey");
                return persisted;
            }

            if (!saveResponse.ok) {
                throw new Error("Failed to save new DMConversationKey");
            }

            dmKeyCache.set(peerId, newKey);
            dmKeyVersionCache.set(peerId, 1);
            return { key: newKey, version: 1 };
        }
        else {
            throw new Error(`Failed to fetch DM conversation key: ${response.status}`);
        }
    } catch (e) {
        console.error("Error getting DMConversationKey:", e);
        throw e;
    }
}

/** Résolveur de clé par version pour un MP `d4` entre `senderId` et `recipientId` : la conversation avec l'autre participant. */
export const dmKeyAtFor = (senderId: string, recipientId: string) =>
    (version: number): Promise<CryptoKey> => getDMConversationKeyAt(senderId === user.value?.id ? recipientId : senderId, version);
