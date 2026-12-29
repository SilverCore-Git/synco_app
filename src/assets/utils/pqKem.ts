import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import type { KeyContext } from './keyPinning';

/**
 * E2EE v5 : scellé ML-KEM-1024 `pq1` (spécification synco_pq_scellement_ml-kem.md §3, §5, §6).
 *
 * Seul module, avec pqSig.ts, à importer @noble/post-quantum. Il ne dépend que de WebCrypto : il
 * tourne aussi dans le Worker de clé (kemKey.worker.ts), qui seul appelle les fonctions « graine ».
 *
 *   pq1:<base64 standard( kem_ct (1 568 o) ‖ iv (12 o) ‖ gcm_ct (n + 16 o) )>
 *   k   = HKDF-SHA-256(ikm = secret ML-KEM, salt = 32 octets nuls, info = "synco-pq-seal-v1|ML-KEM-1024")
 *   AAD = "synco-pq-seal-v1|<contexte>|v<version>"
 *
 * Toute modification d'un paramètre crée `pq2` : ces constantes sont figées, et les mêmes octets
 * sont produits par synco_ai_runtime (synco-e2ee/src/pq.rs), vérifiés par des fixtures croisées.
 */

export const PQ_SEAL_PREFIX = 'pq1:';
export const ML_KEM_1024 = 'ML-KEM-1024';
export const AKP = 'AKP';

export type EncryptionKeyKind = 'rsa' | 'ml-kem-1024';

/**
 * Contexte d'un scellé (spéc D30) : celui des clés versionnées (KeyContext ; pour une clé de MP,
 * `dm:<idA>:<idB>` triés), plus les usages en version 0 : PrivatMeet, clés par message des MP
 * `d2`/`d3`, liens, appareils, liaison d'appareil, brouillons, parts de la clé d'équipe SAV.
 */
export type SealContext = KeyContext
    | `peer:${string}` | `msg:${string}` | `link:${string}` | `device:${string}` | `devlink:${string}`
    | `self:${string}` | `supportstaff:${string}`;

/** Contexte de scellé d'une clé de MP : identifiants des deux participants triés (D30). */
export const dmSealContext = (a: string, b: string): SealContext => (a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`);

const SEAL_INFO = 'synco-pq-seal-v1|ML-KEM-1024';
const SEAL_AAD_PREFIX = 'synco-pq-seal-v1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const enc = new TextEncoder();

export const KEM_LENGTHS = {
    seed: 64,
    publicKey: 1568,
    cipherText: 1568,
} as const;

// ---------------------------------------------------------------------------
// Encodages
// ---------------------------------------------------------------------------

export function toB64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

/**
 * base64 standard strict : remplissage obligatoire et forme canonique (bits de fin nuls), comme
 * `from_b64` de synco-e2ee (Rust) : un même scellé est accepté ou refusé des deux côtés.
 */
export function fromB64(b64: string): Uint8Array {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(b64)) throw new Error('base64 invalide');
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    if (toB64(bytes) !== b64) throw new Error('base64 non canonique');
    return bytes;
}

/** base64url sans remplissage (membres `pub` des clés AKP, RFC 9964). */
export const toB64u = (bytes: Uint8Array): string => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function fromB64u(b64u: string): Uint8Array {
    if (!/^[A-Za-z0-9_-]*$/.test(b64u) || b64u.length % 4 === 1) throw new Error('base64url invalide');
    const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = fromB64(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    // Forme unique : les bits de remplissage du dernier caractère doivent être nuls.
    if (toB64u(bytes) !== b64u) throw new Error('base64url non canonique');
    return bytes;
}

// ---------------------------------------------------------------------------
// Clé publique (§3)
// ---------------------------------------------------------------------------

type AnyJwk = { kty?: unknown; alg?: unknown; pub?: unknown; n?: unknown; e?: unknown; [k: string]: unknown };

const parseJwk = (publicKey: string | object): AnyJwk => {
    const k = (typeof publicKey === 'string' ? JSON.parse(publicKey) : publicKey) as AnyJwk;
    if (!k || typeof k !== 'object' || Array.isArray(k)) throw new Error('Clé publique invalide');
    return k;
};

/** Type d'une clé publique de chiffrement ; lève si ce n'est ni RSA ni ML-KEM-1024. */
export function encryptionKeyKind(publicKey: string | object): EncryptionKeyKind {
    const k = parseJwk(publicKey);
    if (k.kty === 'RSA') return 'rsa';
    if (k.kty === AKP && k.alg === ML_KEM_1024) return 'ml-kem-1024';
    throw new Error('Type de clé de chiffrement inconnu');
}

/** Octets de la clé publique ML-KEM-1024 (longueur contrôlée ; le contrôle de modulus est fait par encapsulate). */
export function kemPublicKeyBytes(publicKey: string | object): Uint8Array {
    const k = parseJwk(publicKey);
    if (k.kty !== AKP || k.alg !== ML_KEM_1024 || typeof k.pub !== 'string') throw new Error('Clé publique ML-KEM invalide');
    if ('priv' in k) throw new Error('Une clé publique ne porte pas de membre priv');
    const pub = fromB64u(k.pub);
    if (pub.length !== KEM_LENGTHS.publicKey) throw new Error('Clé publique ML-KEM de longueur invalide');
    return pub;
}

export const kemPublicKeyJwk = (pub: Uint8Array): string => JSON.stringify({ alg: ML_KEM_1024, kty: AKP, pub: toB64u(pub) });

/**
 * Forme canonique d'une clé publique de chiffrement (§3.3) :
 * - RSA : RFC 7638 `{"e","kty","n"}`, mêmes octets que keyTrust.canonicalRsaJwk ;
 * - ML-KEM-1024 : `{"alg","kty","pub"}` sans espaces.
 */
export function canonicalEncryptionKey(publicKey: string | object): string {
    const k = parseJwk(publicKey);
    if (encryptionKeyKind(k) === 'rsa') {
        if (typeof k.n !== 'string' || typeof k.e !== 'string') throw new Error('Clé publique RSA invalide');
        return JSON.stringify({ e: k.e, kty: 'RSA', n: k.n });
    }
    return kemPublicKeyJwk(kemPublicKeyBytes(k));
}

export const isPqSealed = (s: string) => typeof s === 'string' && s.startsWith(PQ_SEAL_PREFIX);

// ---------------------------------------------------------------------------
// Scellé pq1 (§5)
// ---------------------------------------------------------------------------

/** AAD liant le scellé à (contexte, version), décision D5. */
export function sealAad(ctx: SealContext, version: number): string {
    if (typeof ctx !== 'string' || !/^[a-z]+:[^|]+$/.test(ctx)) throw new Error('Contexte de scellé invalide');
    if (!Number.isSafeInteger(version) || version < 0) throw new Error('Version de scellé invalide');
    return `${SEAL_AAD_PREFIX}|${ctx}|v${version}`;
}

async function sealKey(sharedSecret: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
    const ikm = await crypto.subtle.importKey('raw', sharedSecret as BufferSource, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(SEAL_INFO) },
        ikm,
        { name: 'AES-GCM', length: 256 },
        false,
        [usage]
    );
}

/** Octets bruts `kem_ct ‖ iv ‖ gcm_ct` (aussi utilisés tels quels par PeerJS en P1). */
export async function sealToBytes(publicKey: string | object, raw: Uint8Array, ctx: SealContext, version: number): Promise<Uint8Array> {
    const aad = enc.encode(sealAad(ctx, version));
    const { cipherText, sharedSecret } = ml_kem1024.encapsulate(kemPublicKeyBytes(publicKey));
    try {
        const key = await sealKey(sharedSecret, 'encrypt');
        const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, raw as BufferSource));
        const out = new Uint8Array(cipherText.length + IV_LENGTH + ct.length);
        out.set(cipherText, 0);
        out.set(iv, cipherText.length);
        out.set(ct, cipherText.length + IV_LENGTH);
        return out;
    } finally {
        sharedSecret.fill(0);
    }
}

/** Scelle `raw` pour le détenteur de `publicKey` (ML-KEM-1024), lié à (ctx, version). Aucun secret requis. */
export async function sealTo(publicKey: string, raw: Uint8Array, ctx: SealContext, version: number): Promise<string> {
    return PQ_SEAL_PREFIX + toB64(await sealToBytes(publicKey, raw, ctx, version));
}

/**
 * Encapsulation ML-KEM-1024 nue vers `publicKey` (runtime IA v2 : défi D39, enveloppe `srd2` D40) :
 * chiffré (1 568 octets) et secret partagé (32 octets, à effacer par l'appelant).
 */
export function kemEncapsulate(publicKey: string | object): { cipherText: Uint8Array; sharedSecret: Uint8Array } {
    return ml_kem1024.encapsulate(kemPublicKeyBytes(publicKey));
}

/** Décode un scellé `pq1:` (préfixe et longueur minimale contrôlés). */
export function pqSealedBytes(sealed: string): Uint8Array {
    if (!isPqSealed(sealed)) throw new Error('Scellé pq1 attendu');
    const bytes = fromB64(sealed.slice(PQ_SEAL_PREFIX.length));
    if (bytes.length < KEM_LENGTHS.cipherText + IV_LENGTH + TAG_LENGTH) throw new Error('Scellé pq1 tronqué');
    return bytes;
}

// ---------------------------------------------------------------------------
// Réservé au Worker de clé (§4.3) : jamais importé par la page.
// ---------------------------------------------------------------------------

function keyPairFromSeed(seed: Uint8Array) {
    if (!(seed instanceof Uint8Array) || seed.length !== KEM_LENGTHS.seed) throw new Error('Graine ML-KEM de longueur invalide');
    return ml_kem1024.keygen(seed);
}

/** Clé publique canonique recalculée depuis la graine `d ‖ z` (64 octets, FIPS 203). */
export function kemPublicKeyFromSeed(seed: Uint8Array): string {
    const { publicKey, secretKey } = keyPairFromSeed(seed);
    secretKey.fill(0);
    return kemPublicKeyJwk(publicKey);
}

export async function openSealedBytesWithSeed(bytes: Uint8Array, seed: Uint8Array, ctx: SealContext, version: number): Promise<Uint8Array> {
    const aad = enc.encode(sealAad(ctx, version));
    if (bytes.length < KEM_LENGTHS.cipherText + IV_LENGTH + TAG_LENGTH) throw new Error('Scellé pq1 tronqué');
    const kemCt = bytes.subarray(0, KEM_LENGTHS.cipherText);
    const iv = bytes.subarray(KEM_LENGTHS.cipherText, KEM_LENGTHS.cipherText + IV_LENGTH);
    const ct = bytes.subarray(KEM_LENGTHS.cipherText + IV_LENGTH);
    const { secretKey } = keyPairFromSeed(seed);
    let sharedSecret: Uint8Array | undefined;
    try {
        // Chiffré altéré : rejet implicite (FIPS 203), clé fausse, puis échec GCM ci-dessous.
        sharedSecret = ml_kem1024.decapsulate(kemCt, secretKey);
        const key = await sealKey(sharedSecret, 'decrypt');
        return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad }, key, ct as BufferSource));
    } finally {
        secretKey.fill(0);
        sharedSecret?.fill(0);
    }
}

export async function openSealedWithSeed(sealed: string, seed: Uint8Array, ctx: SealContext, version: number): Promise<Uint8Array> {
    return openSealedBytesWithSeed(pqSealedBytes(sealed), seed, ctx, version);
}

/** Décapsulation nue avec la graine (côté runtime : rejeu des vecteurs du runtime IA v2). */
export function kemDecapsulateWithSeed(cipherText: Uint8Array, seed: Uint8Array): Uint8Array {
    if (!(cipherText instanceof Uint8Array) || cipherText.length !== KEM_LENGTHS.cipherText) throw new Error('Chiffré ML-KEM de longueur invalide');
    const { secretKey } = keyPairFromSeed(seed);
    try {
        return ml_kem1024.decapsulate(cipherText, secretKey);
    } finally {
        secretKey.fill(0);
    }
}

/** Nouvelle graine ML-KEM-1024 (crypto.getRandomValues, puis keygen(seed) : §4.1). */
export const generateKemSeed = (): Uint8Array => crypto.getRandomValues(new Uint8Array(KEM_LENGTHS.seed));
