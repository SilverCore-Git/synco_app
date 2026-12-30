import { sign as kemSign } from './kemKey';
import { IDENTITY_DOMAINS, type Generation, type IdentityFamily } from './identitySig';

/**
 * Signature par la clé d'identité du compte, quelle que soit sa génération (spéc D29) :
 * - v4 : ECDSA P-256 (`CryptoKey` non extractable dans la page), sans domaine, signature P1363 ;
 * - v5 : ML-DSA-87 dans le Worker de clé (kemKey.sign('identity', …)), avec le domaine FIPS 204 de la
 *   famille d'objets (identitySig.IDENTITY_DOMAINS). La graine ne quitte jamais le Worker.
 * Les octets signés sont les mêmes pour les deux générations ; seule la clé (et donc le vérificateur,
 * identitySig.verifyIdentitySignature) change. Signature rendue en base64 standard.
 * Module sans état ni Vue (utilisé par e2eeV4.ts) ; le signataire de la session déverrouillée est
 * crypto.sessionIdentitySigner().
 */
export interface IdentitySigner {
    readonly generation: Generation;
    sign(bytes: Uint8Array, family: IdentityFamily): Promise<string>;
}

const toB64 = (buf: ArrayBuffer | Uint8Array): string => {
    const bytes = new Uint8Array(buf);
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
};

/** Identité v4 : clé ECDSA P-256 donnée (session, ou clé rouverte le temps d'une opération). */
export const ecdsaIdentitySigner = (key: CryptoKey): IdentitySigner => ({
    generation: 'v4',
    async sign(bytes) {
        return toB64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes as BufferSource));
    },
});

/** Identité v5 : graine ML-DSA-87 chargée dans le Worker de clé. */
export const workerIdentitySigner: IdentitySigner = {
    generation: 'v5',
    async sign(bytes, family) {
        return toB64(await kemSign('identity', bytes, IDENTITY_DOMAINS[family]));
    },
};

/** Identité préparée dans le Worker (kemKey.prepareNext) : certifie les appareils pendant une rotation. */
export const nextIdentitySigner: IdentitySigner = {
    generation: 'v5',
    async sign(bytes, family) {
        return toB64(await kemSign('next-identity', bytes, IDENTITY_DOMAINS[family]));
    },
};

/** Accepte l'ancienne forme (`CryptoKey` ECDSA) partout où un signataire est attendu. */
export const asIdentitySigner = (k: CryptoKey | IdentitySigner): IdentitySigner =>
    (typeof CryptoKey !== 'undefined' && k instanceof CryptoKey) ? ecdsaIdentitySigner(k) : (k as IdentitySigner);
