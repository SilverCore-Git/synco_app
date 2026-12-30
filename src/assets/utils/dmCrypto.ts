import { ref } from 'vue';
import sfetch from './sfetch';
import { privateKey, E2EEUnloked, kemUnlocked, decryptSpaceKeyWithRsa, generateSpaceKey, encryptSpaceKeyForMember, verifiedOwnPublicKey } from './crypto';
import { openedOrg, user } from '@/assets/var';
import { registerKeyCache } from './keyCaches';
import { requireTrustedKey, resolveRecipientKey } from './keyTrust';
import { acceptServedCurrentKey, deriveKeyAtVersion, UnprovenKeyError, type FetchChainPage } from './keyVersions';
import { sealKeyChainLink, type ChainContext } from './keyChain';
import { isPinnedKey, noteCurrentVersion, pinOrCheckKey } from './keyPinning';
import { attestKey } from './keyAttestation';
import { dmSealContext, encryptionKeyKind } from './pqKem';
import { dmEnvelopeContext, signKeyEnvelope } from './keyEnvelope';

/** Clé de conversation ouverte. `writable` faux : elle sert à lire, son origine n'est pas prouvée ici (KeyStanding, keyVersions.ts). */
export interface DmKey { key: CryptoKey; version: number; writable: boolean }

const dmKeyCache = new Map<string, DmKey>();
// Appels en cours, cf. workspaceKeyInflight dans workspaceCrypto.ts.
const dmKeyInflight = new Map<string, Promise<DmKey | null>>();
// Clés par version (`peerId|version`), pour les MP `d4` chiffrés avec une version antérieure. Clés prouvées seulement.
const dmKeyByVersion = new Map<string, CryptoKey>();
const dmKeyAtInflight = new Map<string, Promise<{ key: CryptoKey; writable: boolean }>>();

// Cf. workspaceCrypto.ts : restait utilisable après un verrouillage manuel
// de l'E2EE avant ce registre (audit FC10).
registerKeyCache(() => {
    dmKeyCache.clear();
    dmKeyInflight.clear();
    dmKeyByVersion.clear();
    dmKeyAtInflight.clear();
});

/** La conversation a une clé, mais cet appareil ne peut pas l'ouvrir (compte réinitialisé : elle est scellée pour l'ancien). */
export class DmKeyUnusableError extends Error {
    readonly version: number;
    constructor(version: number) {
        super("Cet appareil ne peut pas ouvrir la clé de cette conversation. Ouvrez-la pour créer une nouvelle clé.");
        this.name = 'DmKeyUnusableError';
        this.version = version;
    }
}

interface ServedDmKey {
    encryptedKey: string; version: number; creatorId?: string | null; commitment?: string | null; signature?: string | null;
    rotationDue?: boolean;
    /** Indice de l'API : une copie de cette clé attend une enveloppe. */
    unsigned?: boolean;
}

const myId = () => user.value?.id ?? '';

const unseal = (peerId: string, data: Pick<ServedDmKey, 'encryptedKey' | 'version'>): Promise<CryptoKey> =>
    decryptSpaceKeyWithRsa(data.encryptedKey, privateKey.value, { ctx: dmSealContext(myId(), peerId), version: data.version });

/** Clé courante servie, ouverte et vérifiée ; `null` : la conversation n'a pas encore de clé. */
async function fetchDMConversationKey(peerId: string): Promise<DmKey | null> {
    const res = await sfetch(`/api/dm/${peerId}/key`, { method: 'GET' });
    if (res.status === 404) {
        const { currentVersion } = await res.json().catch(() => ({})) as { currentVersion?: unknown };
        if (typeof currentVersion === 'number' && Number.isSafeInteger(currentVersion) && currentVersion >= 1) throw new DmKeyUnusableError(currentVersion);
        return null;
    }
    if (!res.ok) throw new Error(`Failed to fetch DM conversation key: ${res.status}`);
    const data = await res.json() as ServedDmKey;
    const key = await unseal(peerId, data).catch((e) => {
        if (!E2EEUnloked.value) throw e;
        throw new DmKeyUnusableError(data.version);
    });
    // audit FC4 §1-2 : pas de retour en arrière, enveloppe signée par l'un des deux participants (contexte `dm:<son pair>`,
    // donc `dm:<moi>` quand le pair l'a créée), épingle. Version ≥ 2 (rotation, D47) : enveloppe exigée.
    const { writable, needsEnvelope } = await acceptServedCurrentKey(
        key, `dm:${peerId}`, data.version, data, [myId(), peerId], dmEnvelopeContext(data.creatorId, peerId, myId()));
    const opened = { key, version: data.version, writable };
    dmKeyCache.set(peerId, opened);
    if (writable) {
        dmKeyByVersion.set(`${peerId}|${data.version}`, key);
        if (needsEnvelope || data.unsigned) void attestKey('dm', peerId, key, data.version);
        if (data.rotationDue) scheduleDmRotation(peerId);
    }
    return opened;
}

/**
 * Clé courante pour LIRE ; `null` si la conversation n'en a pas encore (rien n'est créé). Une clé non prouvée est relue à
 * chaque fois : une preuve a pu arriver.
 */
export async function peekDMConversationKey(peerId: string): Promise<DmKey | null> {
    const cached = dmKeyCache.get(peerId);
    if (cached?.writable) return cached;
    const inflight = dmKeyInflight.get(peerId);
    if (inflight) return inflight;
    if (!E2EEUnloked.value) throw new Error("Private key not loaded");
    const promise = fetchDMConversationKey(peerId).finally(() => { if (dmKeyInflight.get(peerId) === promise) dmKeyInflight.delete(peerId); });
    dmKeyInflight.set(peerId, promise);
    return promise;
}

const dmKeyCreation = new Map<string, Promise<DmKey>>();
registerKeyCache(() => dmKeyCreation.clear());

/**
 * Clé de conversation persistante partagée avec peerId, pour ÉCRIRE (messages `d4`, pièces jointes). Créée (v1) et scellée
 * pour les deux participants si elle n'existe pas : le premier qui en a besoin la crée.
 * Lève UnprovenKeyError si son origine n'est pas prouvée sur cet appareil. Pour lire : getDMConversationKeyAt.
 */
export async function getDMConversationKey(peerId: string): Promise<{ key: CryptoKey, version: number }> {
    let current = await peekDMConversationKey(peerId);
    if (!current) {
        let creation = dmKeyCreation.get(peerId);
        if (!creation) {
            creation = createDMConversationKey(peerId).finally(() => dmKeyCreation.delete(peerId));
            dmKeyCreation.set(peerId, creation);
        }
        current = await creation;
    }
    if (!current.writable) throw new UnprovenKeyError();
    return { key: current.key, version: current.version };
}

async function createDMConversationKey(peerId: string): Promise<DmKey> {
    const peerPublicKey = openedOrg.value?.members?.find(m => m.user?.id === peerId)?.user?.publicKey;
    if (!peerPublicKey) throw new Error("Recipient's public key not available");
    if (!user.value?.publicKey) throw new Error("Own public key not available");

    const key = await generateSpaceKey();
    // Clé épinglée du pair (audit FC1) : la clé de conversation chiffre toutes les pièces jointes du DM.
    // Scellé lié au contexte commun aux deux participants (D30) et à la version 1.
    const seal = { ctx: dmSealContext(user.value.id, peerId), version: 1 };
    const encryptedKeyForPeer = await encryptSpaceKeyForMember(key, await requireTrustedKey(peerId, peerPublicKey), seal);
    const encryptedKeyForMe = await encryptSpaceKeyForMember(key, user.value.publicKey, seal);
    const envelope = await signKeyEnvelope(key, `dm:${peerId}`, 1).catch(() => null);

    const res = await sfetch(`/api/dm/${peerId}/key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ encryptedKeyForMe, encryptedKeyForPeer, ...envelope })
    });
    if (res.status === 409) {
        // Le pair a créé la clé en même temps que nous : la sienne fait foi, la nôtre est jetée.
        const persisted = await fetchDMConversationKey(peerId);
        if (!persisted) throw new Error("Failed to fetch concurrently created DMConversationKey");
        return persisted;
    }
    if (!res.ok) throw new Error("Failed to save new DMConversationKey");
    return adoptOwnKey(peerId, key, 1);
}

/** Clé tirée sur cet appareil et enregistrée : connue ici, donc épinglée. */
async function adoptOwnKey(peerId: string, key: CryptoKey, version: number): Promise<DmKey> {
    await pinOrCheckKey(key, `dm:${peerId}`, version);
    await noteCurrentVersion(`dm:${peerId}`, version);
    const opened = { key, version, writable: true };
    dmKeyByVersion.set(`${peerId}|${version}`, key);
    dmKeyCache.set(peerId, opened);
    return opened;
}

// --- Rotation (E2EE v5, D47) -----------------------------------------------------------------------------------------

/** Conversations déjà traitées pendant cette session : une seule tentative chacune. */
const rotationTried = new Set<string>();
registerKeyCache(() => rotationTried.clear());

/** Oublie la clé courante d'une conversation. */
export function forgetDMConversationKey(peerId: string): void {
    dmKeyCache.delete(peerId);
    dmKeyInflight.delete(peerId);
}

/** Dernier changement annoncé par le serveur sur une clé de conversation : l'écran ouvert revérifie la sienne. */
export const dmKeyNews = ref<{ peerId: string } | null>(null);

/** Clé renouvelée ou confirmée par l'autre participant, ou par un autre appareil. */
export function onDmKeyChanged(peerId: string): void {
    forgetDMConversationKey(peerId);
    dmKeyNews.value = { peerId };
}

function scheduleDmRotation(peerId: string): void {
    if (rotationTried.has(peerId) || !kemUnlocked.value) return;
    rotationTried.add(peerId);
    void rotateDMConversationKey(peerId).catch((e) => console.warn('[E2EE v5] clé de conversation non renouvelée :', e));
}

/** Clés publiques des deux participants ; celle du pair passe par l'épingle, sans dialogue : changée sans preuve, elle arrête tout. */
async function participantKeys(peerId: string, kind?: 'ml-kem-1024'): Promise<{ own: string; peer: string } | null> {
    const own = await verifiedOwnPublicKey(user.value?.publicKey);
    const served = peerId === myId() ? own : openedOrg.value?.members?.find(m => m.user?.id === peerId)?.user?.publicKey;
    if (!myId() || !own || !served) return null;
    if (kind && (encryptionKeyKind(own) !== kind || encryptionKeyKind(served) !== kind)) return null;
    return { own, peer: peerId === myId() ? own : await resolveRecipientKey(peerId, served) };
}

/** Publie la version suivante, signée et scellée pour les deux. `previous` absent : pas de maillon. Faux : une autre a été publiée avant. */
async function publishNextKey(peerId: string, keys: { own: string; peer: string }, fromVersion: number, previous: CryptoKey | null, manual: boolean): Promise<boolean> {
    const version = fromVersion + 1;
    const ctx = dmSealContext(myId(), peerId);
    const next = await generateSpaceKey();
    const body = {
        fromVersion,
        encryptedKeyForMe: await encryptSpaceKeyForMember(next, keys.own, { ctx, version }),
        encryptedKeyForPeer: await encryptSpaceKeyForMember(next, keys.peer, { ctx, version }),
        ...await signKeyEnvelope(next, `dm:${peerId}`, version),
        ...(previous ? { chain: await sealKeyChainLink(next, await crypto.subtle.exportKey('raw', previous), ctx as ChainContext, version) } : {}),
        ...(manual ? { manual: true } : {}),
    };
    const res = await sfetch(`/api/dm/${peerId}/key/rotate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
        forgetDMConversationKey(peerId);
        const { reason } = await res.json().catch(() => ({})) as { reason?: string };
        if (res.status === 409 && reason !== 'stale_recipient') return false;
        throw new Error(`DM key rotation failed: ${res.status}`);
    }
    await adoptOwnKey(peerId, next, version);
    return true;
}

/**
 * Remplace la clé d'une conversation dont les deux participants sont en v5 et qui a encore une copie scellée en RSA :
 * version suivante scellée `pq1` pour chacun, ancienne clé enfermée sous la nouvelle (`skc1`). Faux si l'autre
 * participant l'a déjà fait (sa clé fait foi). Part d'une clé prouvée : la chaîne garantit l'ancienne aux deux.
 */
export async function rotateDMConversationKey(peerId: string): Promise<boolean> {
    const keys = await participantKeys(peerId, 'ml-kem-1024');
    if (!keys) return false;
    const current = await getDMConversationKey(peerId);
    return publishNextKey(peerId, keys, current.version, current.key, false);
}

/**
 * Nouvelle clé demandée par l'utilisateur, quand l'actuelle n'est pas prouvée ici ou ne s'ouvre plus. Dans le second cas,
 * pas de maillon : l'autre participant garde son ancienne copie, donc son historique.
 */
export async function renewDMConversationKey(peerId: string): Promise<boolean> {
    const keys = await participantKeys(peerId);
    if (!keys) throw new Error("Recipient's public key not available");
    forgetDMConversationKey(peerId);
    let from: { version: number; key: CryptoKey | null };
    try {
        const current = await peekDMConversationKey(peerId);
        if (!current || current.writable) return false;
        from = current;
    } catch (e) {
        if (!(e instanceof DmKeyUnusableError)) throw e;
        from = { version: e.version, key: null };
    }
    return publishNextKey(peerId, keys, from.version, from.key, true);
}

// --- Versions antérieures --------------------------------------------------------------------------------------------

const fetchDmLinks = async (peerId: string) => {
    const res = await sfetch(`/api/dm/${peerId}/key/chain`, { method: 'GET' });
    return res.ok ? ((await res.json()) as { links: Array<{ version: number; chain: string }> }).links : null;
};

/**
 * Version d'où repartir pour atteindre `version` : la courante, ou une ancienne copie gardée quand une clé a été créée sans
 * maillon entre les deux. Un maillon présent mais invalide n'est jamais contourné.
 */
async function startingKey(peerId: string, current: DmKey, version: number, links: Array<{ version: number }>): Promise<DmKey> {
    const linked = new Set(links.map((l) => l.version));
    let v = version;
    while (v < current.version && linked.has(v + 1)) v += 1;
    if (v >= current.version) return current;
    const res = await sfetch(`/api/dm/${peerId}/key?version=${v}`, { method: 'GET' });
    if (!res.ok) throw new DmKeyUnusableError(v);
    const key = await unseal(peerId, { ...await res.json() as ServedDmKey, version: v });
    return { key, version: v, writable: await isPinnedKey(key, `dm:${peerId}`, v) };
}

/**
 * Clé de conversation de version `version` (E2EE v5, D27 : un MP `d4` cite la version k avec laquelle il est
 * chiffré ; un fichier, celle qui emballe sa clé) : la courante, ou une ancienne dérivée par la chaîne `skc1`.
 * `forWriting` : lève UnprovenKeyError si la clé courante ou celle-ci n'est pas prouvée sur cet appareil.
 */
export async function getDMConversationKeyAt(peerId: string, version: number, forWriting = false): Promise<CryptoKey> {
    if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid DM key version');
    if (forWriting) await getDMConversationKey(peerId);
    const id = `${peerId}|${version}`;
    const cached = dmKeyByVersion.get(id);
    if (cached) return cached;
    let pending = dmKeyAtInflight.get(id);
    if (!pending) {
        pending = resolveKeyAt(peerId, version).finally(() => dmKeyAtInflight.delete(id));
        dmKeyAtInflight.set(id, pending);
    }
    const { key, writable } = await pending;
    if (writable) dmKeyByVersion.set(id, key);
    else if (forWriting) throw new UnprovenKeyError();
    return key;
}

async function resolveKeyAt(peerId: string, version: number): Promise<{ key: CryptoKey; writable: boolean }> {
    if (!E2EEUnloked.value) throw new Error('Private key not loaded');
    let current = dmKeyCache.get(peerId) ?? await peekDMConversationKey(peerId);
    if (current && current.version < version) {
        // Renouvelée depuis : la clé en mémoire est périmée.
        forgetDMConversationKey(peerId);
        current = await peekDMConversationKey(peerId);
    }
    if (!current) throw new Error('No DM conversation key');
    if (current.version === version) return current;
    const links = await fetchDmLinks(peerId);
    if (!links) throw new Error('DM key chain unavailable');
    const start = await startingKey(peerId, current, version, links);
    const page: FetchChainPage = async () => ({ links, next: null });
    const key = await deriveKeyAtVersion(dmSealContext(myId(), peerId) as ChainContext, start, version, page, `dm:${peerId}`);
    return { key, writable: start.writable };
}

/** Résolveur de clé par version pour un MP `d4` entre `senderId` et `recipientId` : la conversation avec l'autre participant. */
export const dmKeyAtFor = (senderId: string, recipientId: string) =>
    (version: number): Promise<CryptoKey> => getDMConversationKeyAt(senderId === user.value?.id ? recipientId : senderId, version);
