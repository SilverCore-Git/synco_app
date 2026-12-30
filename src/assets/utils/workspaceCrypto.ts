import sfetch from './sfetch';
import { privateKey, E2EEUnloked, decryptSpaceKeyWithRsa, generateSpaceKey, encryptSpaceKeyForMember } from './crypto';
import { registerKeyCache } from './keyCaches';
import { lookupCreatorSignKey, preloadIdentityChains, resolveRecipientKey } from './keyTrust';
import { isPinnedKey, pinOrCheckKey } from './keyPinning';
import { signKeyEnvelope } from './keyEnvelope';
import { adoptCreatedKey, attestKey } from './keyAttestation';
import { chainPageFetcher, deriveKeyAtVersion, legacyCopyFallbackAllowed, acceptServedCurrentKey, spaceMemberIds, UnprovenKeyError, verifyServedKeyEnvelope, type KeyOrigin, type ServedEnvelope } from './keyVersions';
import { ChainInvalidError } from './keyChain';
import { isFirstSeen, isShownMember, noteAccessGrants } from './keyRecipients';

export interface OpenedWorkspaceKey {
    key: CryptoKey;
    version: number;
    /** Faux : lecture seule, l'origine de la clé n'est pas prouvée sur cet appareil (KeyStanding, keyVersions.ts). */
    writable: boolean;
}

// Cache for Workspace keys (clés utilisables en écriture seulement : une clé en lecture seule est revérifiée à chaque usage)
const workspaceKeyCache = new Map<string, CryptoKey>();
const workspaceKeyVersionCache = new Map<string, number>();
// Appels en cours : N uploads lancés en même temps dans un espace partagent
// la même résolution de clé au lieu de faire N GET (et, si la clé n'existe
// pas encore, N générations concurrentes de clés différentes).
const workspaceKeyInflight = new Map<string, Promise<OpenedWorkspaceKey>>();

// Ces clés déchiffrées restaient utilisables après un verrouillage manuel de
// l'E2EE, contrairement à threadKeyCache (audit FC10).
registerKeyCache(() => {
    workspaceKeyCache.clear();
    workspaceKeyVersionCache.clear();
    workspaceKeyInflight.clear();
    lastShareAttempt.clear();
});

/** Clé courante de l'espace, pour ÉCRIRE ou la partager. Lève UnprovenKeyError si son origine n'est pas prouvée ici. */
export async function getWorkspaceKey(workspaceId: string): Promise<{ key: CryptoKey, version: number }> {
    const { key, version, writable } = await readWorkspaceKey(workspaceId);
    if (!writable) throw new UnprovenKeyError();
    return { key, version };
}

/**
 * Même clé, pour LIRE seulement (`writable` faux tant que son origine n'est pas prouvée).
 * Gets the WorkspaceKey for the given workspaceId.
 * If the key doesn't exist yet, it fetches all members' public keys,
 * generates a new WorkspaceKey (v1), encrypts it for everyone, and saves it.
 */
export function readWorkspaceKey(workspaceId: string): Promise<OpenedWorkspaceKey> {
    const inflight = workspaceKeyInflight.get(workspaceId);
    if (inflight) return inflight;
    const promise = resolveWorkspaceKey(workspaceId).finally(() => workspaceKeyInflight.delete(workspaceId));
    workspaceKeyInflight.set(workspaceId, promise);
    // Qui détient la clé la transmet aux membres qui ne l'ont pas encore.
    promise.then(({ key, version, writable }) => { if (writable) void shareWorkspaceKeyWithMissingMembers(workspaceId, key, version); }, () => {});
    return promise;
}

/**
 * La clé de l'espace existe, mais aucune copie n'a encore été scellée pour
 * ce membre (ajouté après sa création). Elle lui sera transmise dès qu'un
 * membre qui la détient utilisera l'espace.
 */
export class WorkspaceKeyNotSharedError extends Error {
    constructor() {
        super("La clé de chiffrement de cet espace ne vous a pas encore été transmise. Elle le sera dès qu'un membre qui la possède ouvrira l'espace ; réessayez ensuite.");
        this.name = 'WorkspaceKeyNotSharedError';
    }
}

// Au plus un partage par espace et par intervalle : appelé à chaque usage
// de la clé, il ne coûte qu'une requête quand tout le monde l'a déjà.
const SHARE_INTERVAL_MS = 2 * 60 * 1000;
const lastShareAttempt = new Map<string, number>();

/**
 * Scelle la clé de l'espace pour chaque membre qui ne l'a pas encore (clé
 * publique RSA ou ML-KEM) et dépose ces copies via l'API. Au mieux : un échec est
 * seulement journalisé. `force` ignore l'intervalle (ajout d'un membre).
 */
export async function shareWorkspaceKeyWithMissingMembers(workspaceId: string, key: CryptoKey, version: number, force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - (lastShareAttempt.get(workspaceId) ?? 0) < SHARE_INTERVAL_MS) return;
    lastShareAttempt.set(workspaceId, now);

    try {
        const res = await sfetch(`/api/spaces/${workspaceId}/key/missing`, { method: 'GET' });
        if (!res.ok) return;
        const missing: { version: number; members: { id: string; publicKey: string }[]; unsigned?: boolean } = await res.json();
        if (missing.version !== version) return;
        if (missing.unsigned) void attestKey('space', workspaceId, key, version);
        if (missing.members.length === 0) return;

        const keys = [];
        const firstSeen: string[] = [];
        await preloadIdentityChains(missing.members);
        for (const member of missing.members) {
            try {
                // Absente de la liste affichée : elle ne reçoit rien (keyRecipients.ts).
                if (!await isShownMember('space', workspaceId, member.id)) throw new Error('hors de la liste des membres');
                const unseen = await isFirstSeen(member.id, member.publicKey);
                // Clé épinglée uniquement : une clé substituée par le serveur
                // pour un membre connu ne reçoit rien (audit FC1).
                const pk = await resolveRecipientKey(member.id, member.publicKey);
                keys.push({ userId: member.id, encryptedKey: await encryptSpaceKeyForMember(key, pk, { ctx: `space:${workspaceId}`, version }) });
                if (unseen) firstSeen.push(member.id);
            } catch {
                console.warn(`[E2EE] Clé publique inutilisable ou non vérifiée pour ${member.id} : clé d'espace non transmise.`);
            }
        }
        if (keys.length === 0) return;

        // FC4 §2 : signe l'enveloppe si notre propre clé d'identité est
        // déverrouillée ; sinon, partage quand même la clé (comportement
        // inchangé) mais sans enveloppe — le destinataire la traitera comme
        // non vérifiable, pas comme invalide.
        const envelope = await signKeyEnvelope(key, `space:${workspaceId}`, version).catch(() => null);

        // Noté avant l'envoi : une copie partie donne l'accès, même si la réponse se perd.
        await noteAccessGrants('space', workspaceId, firstSeen);
        await sfetch(`/api/spaces/${workspaceId}/key/share`, {
            method: 'POST',
            body: JSON.stringify({ version, keys, ...envelope }),
        });
    } catch (e) {
        console.warn("[E2EE] Partage de la clé d'espace impossible :", e);
    }
}

async function fetchWorkspaceKey(workspaceId: string, response?: Response): Promise<OpenedWorkspaceKey | null> {
    const res = response ?? await sfetch(`/api/spaces/${workspaceId}/key`, { method: 'GET' });
    if (!res.ok) return null;
    const data = await res.json();
    const decryptedKey = await decryptSpaceKeyWithRsa(data.encryptedKey, privateKey.value, { ctx: `space:${workspaceId}`, version: data.version });
    // FC4 §1-2, 14 §3.4 : jamais plus ancienne que la dernière version utilisée ici ; enveloppe obligatoire et signée par
    // un membre dès la version 2 ; une clé différente de celle épinglée pour cette version est refusée.
    const { writable, needsEnvelope } = await acceptServedCurrentKey(decryptedKey, `space:${workspaceId}`, data.version, data, spaceMemberIds(workspaceId));
    if (!writable) return { key: decryptedKey, version: data.version, writable };
    if (needsEnvelope) void attestKey('space', workspaceId, decryptedKey, data.version);
    workspaceKeyCache.set(workspaceId, decryptedKey);
    workspaceKeyVersionCache.set(workspaceId, data.version);
    return { key: decryptedKey, version: data.version, writable };
}

async function resolveWorkspaceKey(workspaceId: string): Promise<OpenedWorkspaceKey> {
    
    // 1. Check cache
    if (workspaceKeyCache.has(workspaceId)) {
        return {
            key: workspaceKeyCache.get(workspaceId)!,
            version: workspaceKeyVersionCache.get(workspaceId)!,
            writable: true,
        };
    }

    if (!E2EEUnloked.value) {
        throw new Error("Private key not loaded");
    }

    // 2. Fetch the current key for the user
    try {
        const response = await sfetch(`/api/spaces/${workspaceId}/key`, { method: 'GET' });
        
        if (response.ok) {
            return (await fetchWorkspaceKey(workspaceId, response))!;
        }
        else if (response.status === 404 && (await response.clone().json().catch(() => null))?.keyExists)
        {
            // Une clé existe déjà : en générer une autre la rendrait
            // illisible pour tous les autres membres.
            throw new WorkspaceKeyNotSharedError();
        }
        else if (response.status === 404) 
        {
            // 3. Key doesn't exist, we must generate it (Key Generation)
            // Only admins should ideally do this, but the API restricts saving to admins.
            // If the user isn't an admin, the POST will fail, but that's expected.
            const membersResponse = await sfetch(`/api/spaces/${workspaceId}/members-keys`, { method: 'GET' });
            
            if (!membersResponse.ok) {
                throw new Error("Failed to fetch members keys");
            }
            
            const members = await membersResponse.json();
            
            const newSpaceKey = await generateSpaceKey();
            const version = 1;
            
            const keysToDistribute = [];
            const firstSeen: string[] = [];
            await preloadIdentityChains(members);
            for (const member of members) {
                if (!member.publicKey) continue; // Skip users who haven't generated their keypair yet
                
                try {
                    if (!await isShownMember('space', workspaceId, member.id)) throw new Error('hors de la liste des membres');
                    const unseen = await isFirstSeen(member.id, member.publicKey);
                    // encryptSpaceKeyForMember() already imports the JWK itself
                    // (crypto.ts:313-335) — passing it an already-imported
                    // CryptoKey here made it re-run importKey("jwk", ...) on a
                    // CryptoKey object instead of a JsonWebKey, which throws and
                    // was silently swallowed below, so no member ever actually
                    // got a wrapped copy and key generation always failed.
                    const encryptedKeyBase64 = await encryptSpaceKeyForMember(newSpaceKey, await resolveRecipientKey(member.id, member.publicKey), { ctx: `space:${workspaceId}`, version });
                    keysToDistribute.push({
                        userId: member.id,
                        encryptedKey: encryptedKeyBase64
                    });
                    if (unseen) firstSeen.push(member.id);
                } catch (e) {
                    console.warn(`Could not encrypt WorkspaceKey for user ${member.id}`);
                }
            }
            
            if (keysToDistribute.length > 0) {
                const envelope = await signKeyEnvelope(newSpaceKey, `space:${workspaceId}`, version).catch(() => null);
                await noteAccessGrants('space', workspaceId, firstSeen);
                const saveResponse = await sfetch(`/api/spaces/${workspaceId}/key`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ keys: keysToDistribute, version, ...envelope })
                });
                
                if (saveResponse.ok) {
                    workspaceKeyCache.set(workspaceId, newSpaceKey);
                    workspaceKeyVersionCache.set(workspaceId, version);
                    await adoptCreatedKey('space', workspaceId, newSpaceKey, !envelope);
                    return { key: newSpaceKey, version, writable: true };
                } else if (saveResponse.status === 409) {
                    // Un autre client a persisté sa clé avant nous : c'est
                    // elle qui fait foi, la nôtre est jetée.
                    const persisted = await fetchWorkspaceKey(workspaceId);
                    if (!persisted) throw new Error("Failed to fetch concurrently created WorkspaceKey");
                    return persisted;
                } else {
                    throw new Error("Failed to save new WorkspaceKey");
                }
            } else {
                throw new Error("No members with valid public keys to distribute to.");
            }
        }
        else {
            throw new Error(`Failed to fetch workspace key: ${response.status}`);
        }
    } catch (e) {
        console.error("Error getting WorkspaceKey:", e);
        throw e;
    }
}

/** Adopte la clé qu'on vient de renouveler (rotation, 14 §4.4) : cache de session de l'espace. */
export function adoptWorkspaceKey(workspaceId: string, key: CryptoKey, version: number): void {
    workspaceKeyCache.set(workspaceId, key);
    workspaceKeyVersionCache.set(workspaceId, version);
}

/** Origine d'une ancienne copie : une enveloppe absente ou d'un ex-membre est tolérée (`unproven`), une fausse est refusée. */
async function oldCopyOrigin(key: CryptoKey, ctx: `space:${string}`, version: number, data: ServedEnvelope, workspaceId: string): Promise<KeyOrigin> {
    if (!data.creatorId || !data.commitment || !data.signature || !lookupCreatorSignKey(data.creatorId)) return 'unproven';
    return verifyServedKeyEnvelope(key, ctx, version, data, [...spaceMemberIds(workspaceId), data.creatorId]);
}

/**
 * Clé d'espace en une version donnée (14 §3.3, §5.2) : la courante, sinon dérivée par la chaîne `skc1` ; une ancienne
 * version sans maillon (rotation d'avant la chaîne) est lue par sa copie (`GET …/key?version=n`). Épinglée à sa version.
 * `forWriting` : la clé servira à écrire (fichier existant modifié sous sa clé) ; une origine non prouvée est refusée.
 */
export async function getWorkspaceKeyAtVersion(workspaceId: string, version: number, forWriting = false): Promise<CryptoKey> {
    const current = await readWorkspaceKey(workspaceId);
    if (forWriting && !current.writable) throw new UnprovenKeyError();
    if (version === current.version) return current.key;
    if (version > current.version || version < 1) throw new Error('Version de clé d\'espace inconnue.');
    const fetchPage = chainPageFetcher('space', workspaceId);
    try {
        return await deriveKeyAtVersion(`space:${workspaceId}`, current, version, fetchPage);
    } catch (e) {
        if (!(e instanceof ChainInvalidError)) throw e;
        // Revue L21c : repli par copie seulement si aucun maillon n'existe pour cette version (sinon le refus tient).
        if (!(await legacyCopyFallbackAllowed(fetchPage, version))) throw e;
    }
    const res = await sfetch(`/api/spaces/${workspaceId}/key?version=${version}`, { method: 'GET' });
    if (!res.ok) throw new Error('Ancienne clé de l\'espace indisponible.');
    const data = await res.json();
    if (data.version !== version || !E2EEUnloked.value) throw new Error('Ancienne clé de l\'espace illisible.');
    const key = await decryptSpaceKeyWithRsa(data.encryptedKey, privateKey.value, { ctx: `space:${workspaceId}`, version });
    // Une ancienne copie d'origine non prouvée se lit, sans épingle ; elle ne sert à écrire que si elle était déjà épinglée.
    const ctx = `space:${workspaceId}` as const;
    if (current.writable && await oldCopyOrigin(key, ctx, version, data, workspaceId) === 'proven') await pinOrCheckKey(key, ctx, version);
    else if (!await isPinnedKey(key, ctx, version) && forWriting) throw new UnprovenKeyError();
    return key;
}
