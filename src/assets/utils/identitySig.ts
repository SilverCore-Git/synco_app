import { canonicalEncryptionKey as canonicalEncryption, encryptionKeyKind, fromB64 } from './pqKem';
import { canonicalPqSignKey, pqSignPublicKey, pqVerify } from './pqSig';

/**
 * E2EE v5 (spéc §3.3, D22, D29) : clés d'identité des deux générations et signatures de l'identité.
 * Miroir de synco_api src/utils/identitySig.ts et de synco_ai_runtime identity_key.rs.
 *
 * - Identité v4 : chiffrement RSA (JWK `{e,kty,n}`), signature ECDSA P-256 (`{crv,kty,x,y}`).
 * - Identité v5 : chiffrement ML-KEM-1024, signature ML-DSA-87 (AKP `{alg,kty,pub}`).
 * La forme de la clé de signature choisit l'algorithme : ECDSA (P1363, sans domaine) ou ML-DSA-87
 * avec le domaine FIPS 204 de la famille d'objets (D29). Les octets signés sont inchangés.
 */

export const IDENTITY_DOMAINS = {
    keyEnvelope: 'synco-e5-key-envelope',
    deviceCert: 'synco-e5-device-cert',
    identityTransition: 'synco-e5-identity-transition',
    actionProof: 'synco-e5-action-proof',
    textDecl: 'synco-e5-text-decl',
    supportStaffKey: 'synco-e5-support-staff-key',
    rtMandate: 'synco-e5-rt-mandate',
    rtCert: 'synco-e5-rt-cert',
    rtEntry: 'synco-e5-rt-entry',
    msgKeyCert: 'synco-e5-msgkey-cert',
    identityPredecessors: 'synco-e5-identity-predecessors',
} as const;
export type IdentityFamily = keyof typeof IDENTITY_DOMAINS;

export type Generation = 'v4' | 'v5';

const parse = (raw: string | object): Record<string, unknown> | null => {
    try {
        const k = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return k && typeof k === 'object' && !Array.isArray(k) ? (k as Record<string, unknown>) : null;
    } catch {
        return null;
    }
};

const ecParts = (k: Record<string, unknown> | null) =>
    k && k.kty === 'EC' && k.crv === 'P-256' && typeof k.x === 'string' && typeof k.y === 'string' ? { x: k.x, y: k.y } : null;

/** Clé de signature d'identité canonique : EC P-256 `{crv,kty,x,y}` ou ML-DSA-87 AKP ; null sinon. */
export function canonicalIdentitySignKey(raw: string | object): { canonical: string; generation: Generation } | null {
    const ec = ecParts(parse(raw));
    if (ec) return { canonical: JSON.stringify({ crv: 'P-256', kty: 'EC', x: ec.x, y: ec.y }), generation: 'v4' };
    try {
        pqSignPublicKey(raw, 'ML-DSA-87');
        return { canonical: canonicalPqSignKey(raw), generation: 'v5' };
    } catch {
        return null;
    }
}

/** Clé de chiffrement d'identité canonique (§3.3) : RSA `{e,kty,n}` ou ML-KEM-1024 AKP ; null sinon. */
export function canonicalIdentityEncryptionKey(raw: string | object): { canonical: string; generation: Generation } | null {
    try {
        const kind = encryptionKeyKind(raw);
        return { canonical: canonicalEncryption(raw), generation: kind === 'rsa' ? 'v4' : 'v5' };
    } catch {
        return null;
    }
}

/**
 * Clé d'appareil telle que l'inclut le certificat d'appareil : EC P-256 dans l'ordre historique
 * `{kty,crv,x,y}` (e2eeV4.deviceCertBytes), ou ML-KEM-1024 AKP canonique (D15) ; null sinon.
 */
export function canonicalDeviceKey(raw: string | object): { canonical: string; generation: Generation } | null {
    const ec = ecParts(parse(raw));
    if (ec) return { canonical: JSON.stringify({ kty: 'EC', crv: 'P-256', x: ec.x, y: ec.y }), generation: 'v4' };
    const enc = canonicalIdentityEncryptionKey(raw);
    return enc && enc.generation === 'v5' ? enc : null;
}

/** Génération d'une paire d'identité, ou null si elle mélange les générations (D22 : pas de paire mixte). */
export function identityPairGeneration(encryptionKey: string | object, signKey: string | object): Generation | null {
    const e = canonicalIdentityEncryptionKey(encryptionKey);
    const s = canonicalIdentitySignKey(signKey);
    return e && s && e.generation === s.generation ? e.generation : null;
}

const b64Tolerant = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/**
 * Vérifie une signature de l'identité `publicSignKey` sur `message`. ECDSA P-256 pour une identité
 * v4 (base64 tolérant, comme avant), ML-DSA-87 avec le domaine de `family` pour une identité v5.
 * `false` pour toute clé ou signature inexploitable.
 */
export async function verifyIdentitySignature(publicSignKey: string | object, signatureB64: string, message: Uint8Array, family: IdentityFamily): Promise<boolean> {
    if (typeof signatureB64 !== 'string' || !signatureB64) return false;
    const key = canonicalIdentitySignKey(publicSignKey);
    if (!key) return false;
    try {
        if (key.generation === 'v5') {
            return pqVerify(key.canonical, fromB64(signatureB64), message, IDENTITY_DOMAINS[family], 'ML-DSA-87');
        }
        const ecKey = await crypto.subtle.importKey('jwk', JSON.parse(key.canonical), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ecKey, b64Tolerant(signatureB64) as BufferSource, message as BufferSource);
    } catch {
        return false;
    }
}
