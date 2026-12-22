import { ml_dsa44, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { AKP, fromB64u, toB64u } from './pqKem';

/**
 * E2EE v5 : signatures ML-DSA (FIPS 204), décisions D16, D17, D22, D24, D25.
 *
 * - ML-DSA-87 : clé de signature d'identité (objets rares : certificats, transitions, enveloppes, preuves).
 * - ML-DSA-44 : clé de signature de messages, une par appareil, certifiée par l'identité.
 *
 * ML-DSA pur (pas HashML-DSA). Chaque signature est liée à un domaine `synco-e5-…`, passé comme
 * chaîne de contexte FIPS 204 : une signature produite pour un usage ne se vérifie dans aucun autre.
 * La signature est « hedged » (aléa frais de 32 octets, défaut de noble).
 *
 * Clé publique : `{"alg":"ML-DSA-87"|"ML-DSA-44","kty":"AKP","pub":"<base64url>"}` (RFC 9964), forme
 * canonique dans cet ordre, sans espaces. Mêmes règles dans synco_api et synco_ai_runtime.
 */

export type PqSignAlg = 'ML-DSA-87' | 'ML-DSA-44';
export type SignKeyKind = 'ecdsa-p256' | 'ml-dsa-87' | 'ml-dsa-44';

const SCHEMES = { 'ML-DSA-87': ml_dsa87, 'ML-DSA-44': ml_dsa44 } as const;

export const SIG_LENGTHS = {
    'ML-DSA-87': { seed: 32, publicKey: 2592, signature: 4627 },
    'ML-DSA-44': { seed: 32, publicKey: 1312, signature: 2420 },
} as const;

const enc = new TextEncoder();
const DOMAIN_RE = /^synco-e5-[a-z0-9][a-z0-9.-]*$/;

/** Domaine de signature → contexte FIPS 204 (≤ 255 octets, ASCII, préfixe `synco-e5-`). */
export function signDomain(domain: string): Uint8Array {
    if (typeof domain !== 'string' || !DOMAIN_RE.test(domain) || domain.length > 255) throw new Error('Domaine de signature invalide');
    return enc.encode(domain);
}

type AnyJwk = { kty?: unknown; alg?: unknown; pub?: unknown; crv?: unknown; [k: string]: unknown };

const parseJwk = (publicKey: string | object): AnyJwk => {
    const k = (typeof publicKey === 'string' ? JSON.parse(publicKey) : publicKey) as AnyJwk;
    if (!k || typeof k !== 'object' || Array.isArray(k)) throw new Error('Clé publique invalide');
    return k;
};

/** Type d'une clé publique de signature ; lève si ce n'est ni ECDSA P-256 ni ML-DSA-87/44. */
export function signKeyKind(publicKey: string | object): SignKeyKind {
    const k = parseJwk(publicKey);
    if (k.kty === 'EC' && k.crv === 'P-256') return 'ecdsa-p256';
    if (k.kty === AKP && k.alg === 'ML-DSA-87') return 'ml-dsa-87';
    if (k.kty === AKP && k.alg === 'ML-DSA-44') return 'ml-dsa-44';
    throw new Error('Type de clé de signature inconnu');
}

/** Algorithme et octets d'une clé publique ML-DSA (longueur contrôlée, pas de `priv`). */
export function pqSignPublicKey(publicKey: string | object, expected?: PqSignAlg): { alg: PqSignAlg; pub: Uint8Array } {
    const k = parseJwk(publicKey);
    if (k.kty !== AKP || (k.alg !== 'ML-DSA-87' && k.alg !== 'ML-DSA-44') || typeof k.pub !== 'string') throw new Error('Clé publique ML-DSA invalide');
    if (expected && k.alg !== expected) throw new Error(`Clé ${expected} attendue`);
    if ('priv' in k) throw new Error('Une clé publique ne porte pas de membre priv');
    const alg = k.alg as PqSignAlg;
    const pub = fromB64u(k.pub);
    if (pub.length !== SIG_LENGTHS[alg].publicKey) throw new Error('Clé publique ML-DSA de longueur invalide');
    return { alg, pub };
}

export const pqSignPublicKeyJwk = (alg: PqSignAlg, pub: Uint8Array): string => JSON.stringify({ alg, kty: AKP, pub: toB64u(pub) });

/** Forme canonique d'une clé publique ML-DSA. */
export function canonicalPqSignKey(publicKey: string | object): string {
    const { alg, pub } = pqSignPublicKey(publicKey);
    return pqSignPublicKeyJwk(alg, pub);
}

/**
 * Vérifie une signature ML-DSA. Rend `false` (jamais d'exception) pour une signature fausse,
 * de mauvaise longueur ou d'un autre domaine ; lève seulement pour une clé ou un domaine mal formés.
 * `expected` impose le niveau (une clé d'identité ne doit pas pouvoir être une clé de messages).
 */
export function pqVerify(publicKey: string | object, signature: Uint8Array, message: Uint8Array, domain: string, expected?: PqSignAlg): boolean {
    const { alg, pub } = pqSignPublicKey(publicKey, expected);
    const context = signDomain(domain);
    if (!(signature instanceof Uint8Array) || signature.length !== SIG_LENGTHS[alg].signature) return false;
    try {
        return SCHEMES[alg].verify(signature, message, pub, { context });
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------------------
// Réservé au Worker de clé (§4.3) : jamais importé par la page.
// ---------------------------------------------------------------------------

function checkSeed(alg: PqSignAlg, seed: Uint8Array) {
    if (!(seed instanceof Uint8Array) || seed.length !== SIG_LENGTHS[alg].seed) throw new Error('Graine ML-DSA de longueur invalide');
}

/** Clé publique canonique recalculée depuis la graine ξ (32 octets, FIPS 204). */
export function pqSignPublicKeyFromSeed(alg: PqSignAlg, seed: Uint8Array): string {
    checkSeed(alg, seed);
    const { publicKey, secretKey } = SCHEMES[alg].keygen(seed);
    secretKey.fill(0);
    return pqSignPublicKeyJwk(alg, publicKey);
}

/** Signature « hedged » (D24) de `message` pour `domain` (D25). */
export function pqSignWithSeed(alg: PqSignAlg, seed: Uint8Array, message: Uint8Array, domain: string): Uint8Array {
    checkSeed(alg, seed);
    const context = signDomain(domain);
    const { secretKey } = SCHEMES[alg].keygen(seed);
    try {
        return SCHEMES[alg].sign(message, secretKey, { context });
    } finally {
        secretKey.fill(0);
    }
}

export const generatePqSignSeed = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32));
