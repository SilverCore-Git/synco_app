import sfetch from './sfetch';
import { privateKey, E2EEUnloked, decryptSpaceKeyWithRsa, generateSpaceKey, encryptSpaceKeyForMember } from './crypto';
import { openedOrg, user } from '@/assets/var';
import { registerKeyCache } from './keyCaches';
import { requireTrustedKey } from './keyTrust';
import { pinOrCheckKey } from './keyPinning';
import { dmSealContext } from './pqKem';
import { dmEnvelopeContext, signKeyEnvelope, verifyKeyEnvelopeIfPresent } from './keyEnvelope';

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

async function fetchDMConversationKey(peerId: string, response?: Response, wanted?: number): Promise<{ key: CryptoKey, version: number } | null> {
    const res = response ?? await sfetch(`/api/dm/${peerId}/key${wanted === undefined ? '' : `?version=${wanted}`}`, { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json();
    if (wanted !== undefined && data.version !== wanted) throw new Error('DM key version mismatch');
    const decryptedKey = await decryptSpaceKeyWithRsa(data.encryptedKey, privateKey.value, { ctx: dmSealContext(user.value?.id ?? '', peerId), version: data.version });
    // audit FC4 §2 : contexte signé par le créateur (`dm:<son pair>`), qui est `dm:<moi>` quand le pair l'a créée.
    await verifyKeyEnvelopeIfPresent(decryptedKey, dmEnvelopeContext(data.creatorId, peerId, user.value?.id ?? ""), data.version, data);
    await pinOrCheckKey(decryptedKey, `dm:${peerId}`, data.version); // audit FC4 §1
    dmKeyByVersion.set(`${peerId}|${data.version}`, decryptedKey);
    if (wanted === undefined) {
        dmKeyCache.set(peerId, decryptedKey);
        dmKeyVersionCache.set(peerId, data.version);
    }
    return { key: decryptedKey, version: data.version };
}

/**
 * Clé de conversation de version `version` (E2EE v5, D27 : un MP `d4` cite la version k avec
 * laquelle il est chiffré, qui n'est plus forcément la dernière après une rotation). Mêmes
 * contrôles que la clé courante : scellé lié à (contexte, version), enveloppe FC4, épinglage.
 */
export function getDMConversationKeyAt(peerId: string, version: number): Promise<CryptoKey> {
    if (!Number.isSafeInteger(version) || version < 1) return Promise.reject(new Error('Invalid DM key version'));
    const cached = dmKeyByVersion.get(`${peerId}|${version}`);
    if (cached) return Promise.resolve(cached);
    if (dmKeyVersionCache.get(peerId) === version) return Promise.resolve(dmKeyCache.get(peerId)!);
    const id = `${peerId}|${version}`;
    const inflight = dmKeyAtInflight.get(id);
    if (inflight) return inflight;
    const promise = (async () => {
        if (!E2EEUnloked.value) throw new Error('Private key not loaded');
        const r = await fetchDMConversationKey(peerId, undefined, version);
        if (!r) throw new Error(`DM key version ${version} not found`);
        return r.key;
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
