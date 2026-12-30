import { get, set } from 'idb-keyval';
import { shallowRef } from 'vue';
import { user } from '@/assets/var';
import type { SupportChannel, SupportStaffKeyInfo } from '@/types/support';
import {
    sessionIdentitySigner,
    encryptBufferForPeer, decryptBufferFromPeer,
    encryptThreadKeyForMember, decryptThreadKeyWithRsa, generateThreadKey,
    type SealParams,
} from './crypto';
import { canonicalEncryptionJwk, canonicalRsaJwk, readPinnedSignKey, requireTrustedSignKey, UntrustedKeyError, verifyWithSignKeys } from './keyTrust';
import { generateKemSeed, KEM_LENGTHS, kemPublicKeyFromSeed, openSealedWithSeed } from './pqKem';
import { verifyIdentitySignature } from './identitySig';
import { signKeyEnvelope, verifyKeyEnvelopeFrom } from './keyEnvelope';
import { pinOrCheckKey, type KeyContext } from './keyPinning';
import { registerKeyCache } from './keyCaches';

/**
 * Chiffrement du SAV intégré (SUPPORT_FEATURE.md §2) — uniquement des
 * compositions des primitives existantes, aucune crypto écrite à la main :
 *
 * - clé d'équipe : ML-KEM-1024 (RSA-OAEP 4096 pour les versions d'avant
 *   l'E2EE v5, toujours lues), signée par le super-admin avec sa clé
 *   d'identité (FC4), dont la clé privée est scellée pour chaque membre de
 *   l'équipe par encryptBufferForPeer ;
 * - clés de ticket : une clé AES-GCM par canal (PUBLIC/INTERNAL), scellée
 *   (encryptThreadKeyForMember) pour le créateur et/ou la clé d'équipe, avec
 *   l'enveloppe signée FC4 et l'épinglage FC4 §1 comme les clés de salon.
 *
 * Rien de ce module ne parle au réseau : les appels API sont dans
 * src/services/support/. Rien n'est journalisé hormis des identifiants.
 */

// ---------------------------------------------------------------------------
// Encodage
// ---------------------------------------------------------------------------

const toB64 = (buf: ArrayBuffer | Uint8Array): string => {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    // Par blocs : String.fromCharCode(...bytes) dépasse la pile d'appel
    // au-delà de quelques dizaines de Ko (une clé pkcs8 4096 en fait ~2,4).
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
};

const fromB64 = (b64: string): ArrayBuffer => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    return bytes.buffer as ArrayBuffer;
};

// ---------------------------------------------------------------------------
// Erreurs
// ---------------------------------------------------------------------------

export type StaffKeyErrorReason =
    | 'bad-signature'       // signature de la clé d'équipe invalide
    | 'no-signer-key'       // clé de signature du signataire absente
    | 'signer-changed'      // le signataire n'est plus celui épinglé (TOFU)
    | 'signer-key-changed'  // le signataire a changé de clé de signature
    | 'key-mismatch'        // clé privée reçue ≠ clé publique signée
    | 'bad-share';          // copie illisible

export class StaffKeyError extends Error {
    readonly reason: StaffKeyErrorReason;
    constructor(reason: StaffKeyErrorReason, message?: string) {
        super(message ?? STAFF_KEY_ERROR_MESSAGES[reason]);
        this.name = 'StaffKeyError';
        this.reason = reason;
    }
}

const STAFF_KEY_ERROR_MESSAGES: Record<StaffKeyErrorReason, string> = {
    'bad-signature': "La clé de chiffrement du support n'a pas pu être authentifiée : elle n'est pas utilisée.",
    'no-signer-key': "La clé de chiffrement du support ne peut pas être vérifiée (signataire inconnu).",
    'signer-changed': "La clé de chiffrement du support a été signée par une autre personne qu'auparavant : par sécurité, elle n'est pas utilisée.",
    'signer-key-changed': "L'identité de signature de l'administrateur principal a changé : la clé de chiffrement du support n'est pas utilisée.",
    'key-mismatch': "La copie reçue de la clé d'équipe ne correspond pas à la clé publiée : elle est ignorée.",
    'bad-share': "Votre copie de la clé d'équipe du support est illisible.",
};

/**
 * Alertes à présenter (bandeau du panel support / admin) : changement de
 * signataire ou de signature de la clé d'équipe. Même esprit que
 * keyTrustAlerts (keyTrust.ts) — pas de dialogue natif.
 */
export const staffKeyAlert = shallowRef<{ reason: StaffKeyErrorReason; signerId: string } | null>(null);

// ---------------------------------------------------------------------------
// Clé d'équipe : génération, signature, vérification
// ---------------------------------------------------------------------------

/** Octets signés par le super-admin (§2.1) ; clé d'équipe RSA ou ML-KEM-1024 (forme canonique §3.3). */
export function staffKeySignedBytes(version: number, publicKeyJwk: string | object): Uint8Array {
    return new TextEncoder().encode(`synco-support-staff-key-v1|${version}|${canonicalEncryptionJwk(publicKeyJwk)}`);
}

/** Graine ML-KEM-1024 d'une version récente de la clé d'équipe. */
export interface StaffKeySeed { readonly seed: Uint8Array }

/** Clé privée d'équipe : graine ML-KEM (E2EE v5, D14), ou clé RSA d'une version antérieure, lue seulement. */
export type StaffPrivateKey = CryptoKey | StaffKeySeed;

const isSeed = (k: StaffPrivateKey | null): k is StaffKeySeed => !!k && 'seed' in k;

export interface GeneratedStaffKey {
    /** JWK publique (chaîne JSON), telle que publiée. */
    publicKey: string;
    /** Clé privée, re-scellée à chaque nomination. */
    privateKey: StaffKeySeed;
}

/** Nouvelle clé d'équipe : ML-KEM-1024. */
export function generateStaffKeyPair(): GeneratedStaffKey {
    const seed = generateKemSeed();
    return { publicKey: kemPublicKeyFromSeed(seed), privateKey: { seed } };
}

/** Signature (base64) de la version `version` par la clé d'identité déverrouillée. */
export async function signStaffKey(version: number, publicKeyJwk: string): Promise<string> {
    const signer = sessionIdentitySigner();
    if (!signer) throw new Error('Clé de signature verrouillée');
    return signer.sign(staffKeySignedBytes(version, publicKeyJwk), 'supportStaffKey');
}

/** Vérification pure de la signature (aucun épinglage). */
export async function verifyStaffKeySignature(
    version: number,
    publicKeyJwk: string,
    signature: string,
    signerPublicSignKeyJwk: string | object
): Promise<void> {
    // ECDSA (identité v4) ou ML-DSA-87, domaine `synco-e5-support-staff-key` (identité v5, D29).
    let ok = false;
    try {
        ok = await verifyIdentitySignature(signerPublicSignKeyJwk, signature, staffKeySignedBytes(version, publicKeyJwk), 'supportStaffKey');
    } catch {
        ok = false;
    }
    if (!ok) throw new StaffKeyError('bad-signature');
}

/**
 * La clé de signature servie est-elle celle de la session ouverte ici ? Prouvé par la clé privée déverrouillée (la
 * signature d'essai n'est ni gardée ni envoyée), pas par ce que dit l'API.
 */
async function isOwnIdentity(info: SupportStaffKeyInfo): Promise<boolean> {
    if (!user.value?.id || info.signerId !== user.value.id || !info.signerPublicSignKey) return false;
    try {
        await verifyStaffKeySignature(info.version, info.publicKey, await signStaffKey(info.version, info.publicKey), info.signerPublicSignKey);
        return true;
    } catch {
        return false;
    }
}

const signerSlot = () => `support-staff-signer:${user.value?.id ?? 'anon'}`;

/**
 * Vérifie une version de la clé d'équipe avant tout usage (chiffrement d'une
 * copie de ticket, acceptation d'une copie privée) :
 *  1. le signataire est celui épinglé à la première vue (TOFU, §2.1) ;
 *  2. la signature est valide pour la clé de signature fournie, ou pour une
 *     ancienne clé du signataire prouvée sur cet appareil ;
 *  3. cette clé de signature est celle épinglée pour le signataire, ou suit sa
 *     chaîne de transitions (requireTrustedSignKey, FC4 §2) — épinglée à la première vue.
 * Le signataire n'est épinglé qu'après une signature valide : une première
 * réponse falsifiée ne peut pas imposer son signataire.
 *
 * Rend `false` si la version est signée par une ancienne clé du signataire : elle est valable ici, mais un appareil
 * neuf la refusera tant que le signataire ne l'a pas signée à nouveau (resignStaffKeys).
 */
export async function verifyStaffKey(info: SupportStaffKeyInfo): Promise<boolean> {
    const pinnedSigner = await get<string>(signerSlot());
    if (pinnedSigner && pinnedSigner !== info.signerId) {
        staffKeyAlert.value = { reason: 'signer-changed', signerId: info.signerId };
        throw new StaffKeyError('signer-changed');
    }
    if (!info.signerPublicSignKey) throw new StaffKeyError('no-signer-key');

    let byCurrentKey = true;
    try {
        await verifyStaffKeySignature(info.version, info.publicKey, info.signature, info.signerPublicSignKey);
    } catch (e) {
        // Rien d'épinglé pour ce signataire : aucune ancienne clé ne peut être prouvée. Sauf si c'est soi-même : sa clé
        // actuelle est sûre (déverrouillée ici), et ce sont les clés qu'elle a reconnues qui font preuve.
        if (!(await readPinnedSignKey(info.signerId)) && !(await isOwnIdentity(info))) throw e;
        byCurrentKey = false;
    }

    try {
        if (byCurrentKey) {
            await requireTrustedSignKey(info.signerId, info.signerPublicSignKey);
        } else {
            // Version signée avant un renouvellement d'identité du super-admin : seulement par une ancienne clé PROUVÉE ici.
            const trust = await verifyWithSignKeys(info.signerId, info.signerPublicSignKey, (jwk) =>
                verifyStaffKeySignature(info.version, info.publicKey, info.signature, jwk).then(() => true));
            if (trust !== 'trusted') throw new StaffKeyError('bad-signature');
        }
    } catch (e) {
        if (e instanceof UntrustedKeyError) {
            staffKeyAlert.value = { reason: 'signer-key-changed', signerId: info.signerId };
            throw new StaffKeyError('signer-key-changed');
        }
        throw e;
    }
    if (!pinnedSigner) await set(signerSlot(), info.signerId);
    return byCurrentKey;
}

// ---------------------------------------------------------------------------
// Copies (shares) de la clé privée d'équipe
// ---------------------------------------------------------------------------

const SHARE_PREFIX = 'v1';
/** Copie pour une clé ML-KEM : même découpage, clé AES scellée en pq1 (octets bruts). */
const SHARE_PREFIX_PQ = 'v2';

/** Contexte du scellé d'une copie de la clé d'équipe (D30) : destinataire et version de la clé d'équipe. */
export const staffShareSeal = (recipientUserId: string, staffKeyVersion: number): SealParams =>
    ({ ctx: `supportstaff:${recipientUserId}`, version: staffKeyVersion });

/**
 * Scelle la clé privée d'équipe pour un membre (encryptBufferForPeer) : graine de 64 octets, ou pkcs8 d'une ancienne
 * version RSA. Chaîne opaque `v1.<clé AES scellée>.<iv>.<chiffré>` (sous la borne de 16 384 caractères de l'API) ;
 * `v2.…` quand le destinataire a une clé ML-KEM (scellé pq1 lié à `seal`).
 * `recipientPublicKey` doit déjà être la clé épinglée (resolveRecipientKey).
 */
export async function encryptStaffKeyShare(privateKey: StaffPrivateKey, recipientPublicKey: string, seal: SealParams): Promise<string> {
    const raw = isSeed(privateKey) ? privateKey.seed.slice().buffer as ArrayBuffer : await crypto.subtle.exportKey('pkcs8', privateKey);
    try {
        const { ciphertext, encryptedAesKey, iv, alg } = await encryptBufferForPeer(raw, recipientPublicKey, seal);
        return [alg === 'pq1' ? SHARE_PREFIX_PQ : SHARE_PREFIX, toB64(encryptedAesKey), toB64(iv), toB64(ciphertext)].join('.');
    } finally {
        new Uint8Array(raw).fill(0);
    }
}

/**
 * Ouvre sa propre copie. La clé privée doit correspondre à `expectedPublicKey`, la clé publique signée de cette
 * version, si elle est fournie : une copie fabriquée par un tiers à partir d'une autre paire est refusée.
 */
export async function decryptStaffKeyShare(
    share: string,
    myPrivateKey: CryptoKey | null,
    seal: SealParams,
    expectedPublicKey?: string
): Promise<StaffPrivateKey> {
    const parts = share.split('.');
    if (parts.length !== 4 || (parts[0] !== SHARE_PREFIX && parts[0] !== SHARE_PREFIX_PQ)) throw new StaffKeyError('bad-share');

    let raw: ArrayBuffer;
    try {
        raw = await decryptBufferFromPeer(fromB64(parts[3]!), fromB64(parts[1]!), fromB64(parts[2]!), myPrivateKey, seal, parts[0] === SHARE_PREFIX_PQ ? 'pq1' : 'rsa');
    } catch {
        throw new StaffKeyError('bad-share');
    }

    try {
        let key: StaffPrivateKey;
        let mine: string;
        if (raw.byteLength === KEM_LENGTHS.seed) {
            const seed = new Uint8Array(raw).slice();
            key = { seed };
            mine = kemPublicKeyFromSeed(seed);
        } else {
            key = await crypto.subtle.importKey('pkcs8', raw, { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['decrypt'])
                .catch(() => { throw new StaffKeyError('bad-share'); });
            const jwk = await crypto.subtle.exportKey('jwk', key);
            mine = canonicalRsaJwk({ kty: jwk.kty, n: jwk.n, e: jwk.e });
        }
        if (expectedPublicKey && mine !== canonicalEncryptionJwk(expectedPublicKey)) throw new StaffKeyError('key-mismatch');
        return key;
    } finally {
        new Uint8Array(raw).fill(0);
    }
}

// ---------------------------------------------------------------------------
// Clés de ticket (PUBLIC / INTERNAL)
// ---------------------------------------------------------------------------

/** Contexte FC4 d'une clé de ticket (§2.2) ; version toujours 1. */
export const supportKeyContext = (ticketId: string, channel: SupportChannel): KeyContext =>
    `support:${ticketId}:${channel === 'PUBLIC' ? 'public' : 'internal'}`;

export const SUPPORT_KEY_VERSION = 1;

/** Nouvelle clé de canal (AES-GCM 256, comme une clé de salon). */
export const generateTicketKey = (): Promise<CryptoKey> => generateThreadKey();

/** Scelle une clé de canal pour une clé publique (créateur ou clé d'équipe), liée au ticket et au canal (D30). */
export const sealTicketKey = (key: CryptoKey, publicKeyJwk: string | object, ticketId: string, channel: SupportChannel): Promise<string> =>
    encryptThreadKeyForMember(key, publicKeyJwk, { ctx: supportKeyContext(ticketId, channel), version: SUPPORT_KEY_VERSION });

/**
 * Enveloppe FC4 du créateur de la clé. `null` si la clé d'identité n'est pas
 * déverrouillée (compte pas encore migré) : la clé part alors sans
 * enveloppe, comme ailleurs dans l'app (verifyKeyEnvelopeIfPresent la
 * traitera comme non vérifiable, pas comme invalide).
 */
export async function signTicketKey(key: CryptoKey, ticketId: string, channel: SupportChannel): Promise<{ commitment: string; signature: string } | null> {
    if (!sessionIdentitySigner()) return null;
    return signKeyEnvelope(key, supportKeyContext(ticketId, channel), SUPPORT_KEY_VERSION);
}

export interface TicketKeyEnvelopeData {
    creatorId?: string | null;
    commitment?: string | null;
    signature?: string | null;
}

/**
 * Vérifie l'enveloppe d'une clé de ticket, sur le modèle de
 * verifyKeyEnvelopeIfPresent (keyEnvelope.ts) mais avec un annuaire fourni
 * par l'appelant : le créateur d'un ticket n'est pas membre de
 * l'organisation ouverte, lookupCreatorSignKey ne le trouverait pas.
 * - pas d'enveloppe : toléré (TOFU simple via pinOrCheckKey) ;
 * - signataire inconnu localement : toléré, journalisé ;
 * - enveloppe présente mais fausse : KeyEnvelopeError.
 */
export async function verifyTicketKeyEnvelope(
    key: CryptoKey,
    ticketId: string,
    channel: SupportChannel,
    data: TicketKeyEnvelopeData,
    signKeyOf: (userId: string) => string | null | undefined
): Promise<void> {
    if (!data.creatorId || !data.commitment || !data.signature) return;
    const signKey = data.creatorId === user.value?.id ? user.value?.publicSignKey : signKeyOf(data.creatorId);
    if (!signKey) {
        console.warn(`[E2EE] Clé de signature de ${data.creatorId} introuvable : enveloppe du ticket ${ticketId} non vérifiée.`);
        return;
    }
    await verifyKeyEnvelopeFrom(
        key,
        { ctx: supportKeyContext(ticketId, channel), version: SUPPORT_KEY_VERSION, commitment: data.commitment, signature: data.signature },
        data.creatorId,
        signKey
    );
}

/**
 * Ouvre une copie de clé de ticket avec la clé qui la déchiffre (clé
 * personnelle pour le créateur, clé d'équipe de la bonne version pour
 * l'équipe), vérifie son enveloppe puis l'épingle (FC4 §1) : une clé
 * différente servie plus tard pour le même ticket et canal est refusée
 * (KeyChangedError).
 */
export async function openTicketKey(
    encryptedKey: string,
    opener: StaffPrivateKey | null,
    ticketId: string,
    channel: SupportChannel,
    envelope: TicketKeyEnvelopeData,
    signKeyOf: (userId: string) => string | null | undefined
): Promise<CryptoKey> {
    const seal: SealParams = { ctx: supportKeyContext(ticketId, channel), version: SUPPORT_KEY_VERSION };
    let key: CryptoKey;
    if (isSeed(opener)) {
        const raw = await openSealedWithSeed(encryptedKey, opener.seed, seal.ctx, seal.version);
        try {
            key = await crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        } finally {
            raw.fill(0);
        }
    } else {
        key = await decryptThreadKeyWithRsa(encryptedKey, opener, seal);
    }
    await verifyTicketKeyEnvelope(key, ticketId, channel, envelope, signKeyOf);
    await pinOrCheckKey(key, supportKeyContext(ticketId, channel), SUPPORT_KEY_VERSION);
    return key;
}

// ---------------------------------------------------------------------------
// Caches mémoire (vidés au verrouillage, cf. keyCaches.ts)
// ---------------------------------------------------------------------------

const staffPrivateKeys = new Map<number, StaffPrivateKey>();
const ticketKeys = new Map<string, { encryptedKey: string; key: CryptoKey }>();

registerKeyCache(() => {
    for (const k of staffPrivateKeys.values()) if (isSeed(k)) k.seed.fill(0);
    staffPrivateKeys.clear();
    ticketKeys.clear();
});

export const getCachedStaffPrivateKey = (version: number) => staffPrivateKeys.get(version);
export const setCachedStaffPrivateKey = (version: number, key: StaffPrivateKey) => { staffPrivateKeys.set(version, key); };
export const cachedStaffKeyVersions = (): number[] => [...staffPrivateKeys.keys()].sort((a, b) => a - b);

const ticketSlot = (ticketId: string, channel: SupportChannel) => `${ticketId}:${channel}`;

/** Clé de canal en cache, si la copie chiffrée n'a pas changé depuis (ou sans contrôle si `encryptedKey` omis). */
export function getCachedTicketKey(ticketId: string, channel: SupportChannel, encryptedKey?: string): CryptoKey | undefined {
    const entry = ticketKeys.get(ticketSlot(ticketId, channel));
    if (!entry) return undefined;
    if (encryptedKey !== undefined && entry.encryptedKey !== encryptedKey) return undefined;
    return entry.key;
}

export function setCachedTicketKey(ticketId: string, channel: SupportChannel, encryptedKey: string, key: CryptoKey): void {
    ticketKeys.set(ticketSlot(ticketId, channel), { encryptedKey, key });
}
