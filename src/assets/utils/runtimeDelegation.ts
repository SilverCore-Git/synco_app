/**
 * Délégation des clés au Synco AI Runtime — référence TS des formats de
 * synco_ai_runtime/docs/plan/03-delegation.md : enveloppe de tête `srd1`, mandat signé par
 * l'utilisateur (v1, et v2 avec l'empreinte RSA du propriétaire et le mode, 03 §4.1), entrées `sre1`, et enveloppe FC4 `rt1` des clés créées par le runtime.
 *
 * Fonctions pures (WebCrypto), rejouées octet pour octet par la crate Rust `synco-e2ee`
 * (vecteurs : scripts/e2ee-vectors/). Réutilisées par le service de délégation (lot L10).
 *
 * Ce module ne manipule ni AK ni clé privée d'identité au-delà de la signature du mandat : aucune
 * fonction ne transmet l'une ou l'autre au runtime (03 §2).
 *
 * E2EE v5 (P3) : vers un runtime v2, enveloppe `srd2` (ML-KEM-1024, D40) et mandat v3 (empreinte de la
 * clé de chiffrement canonique du propriétaire, D41), signé ECDSA (compte v4) ou ML-DSA-87 au domaine
 * `synco-e5-rt-mandate` (compte v5) ; enveloppe `rt1` signée ML-DSA-87 (`synco-e5-rt-entry`, D42).
 */
import { keyCommitment, type KeyContext } from './keyPinning';
import type { IdentitySigner } from './identitySigner';
import { asIdentitySigner } from './identitySigner';
import { canonicalEncryptionKey, encryptionKeyKind, kemDecapsulateWithSeed, kemEncapsulate, KEM_LENGTHS } from './pqKem';
import { signKeyKind } from './pqSig';
import {
    RT_ENTRY_DOMAIN,
    RuntimeFormatError,
    assertIds,
    assertUints,
    canonicalRuntimeEcJwk,
    cskVerify,
    ecdhSharedSecret,
    ecdsaSign,
    ecdsaVerify,
    fromB64,
    fromB64u,
    hkdf32,
    isValidFprHex,
    parseCanonicalRuntimeEcJwk,
    sha256,
    toB64,
    toB64u,
    toHex,
    verifyUserIdentitySignature,
} from './runtimeCert';

const enc = new TextEncoder();

export const DELEGATION_WRAP_PREFIX = 'srd1';
export const DELEGATION_ENTRY_PREFIX = 'sre1';
export const DELEGATION_WRAP_LABEL = 'synco-rt-delegation-v1';
const KEY_LENGTH = 32;

export type DelegationScope = 'org';

/** Champs communs d'une délégation (tels que déposés à l'API). */
export interface DelegationContext {
    userId: string;
    orgId: string;
    runtimeId: string;
    delegationId: string;
    scope: DelegationScope;
    iat: number;
    exp: number;
}

function assertContext(ctx: DelegationContext, code: 'invalid_input' | 'delegation_unusable' | 'entry_unusable' = 'invalid_input'): void {
    assertIds(code, ctx.userId, ctx.orgId, ctx.runtimeId, ctx.delegationId);
    assertUints(code, ctx.iat, ctx.exp);
    if (ctx.scope !== 'org' || ctx.iat >= ctx.exp) throw new RuntimeFormatError(code);
}

async function aesKey(raw: Uint8Array | CryptoKey, usages: KeyUsage[]): Promise<CryptoKey> {
    if (raw instanceof CryptoKey) return raw;
    if (raw.length !== KEY_LENGTH) throw new RuntimeFormatError('invalid_input');
    return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, usages);
}

async function gcmSeal(key: CryptoKey, aad: string, plain: Uint8Array): Promise<Uint8Array> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: enc.encode(aad) }, key, plain as BufferSource));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out;
}

async function gcmOpen(key: CryptoKey, aad: string, blob: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(0, 12) as BufferSource, additionalData: enc.encode(aad) }, key, blob.slice(12) as BufferSource));
}

// ---------------------------------------------------------------------------
// Enveloppe de tête (03 §3)
// ---------------------------------------------------------------------------

/** `ctx` de l'enveloppe de tête : contexte complet, `kex` du runtime et `epk` en JWK canonique. */
export function delegationWrapContext(ctx: DelegationContext, kex: string | object, epk: string | object): string {
    assertContext(ctx);
    return `${DELEGATION_WRAP_LABEL}|${ctx.userId}|${ctx.orgId}|${ctx.runtimeId}|${ctx.delegationId}|${ctx.scope}|${ctx.iat}|${ctx.exp}|${canonicalRuntimeEcJwk(kex)}|${canonicalRuntimeEcJwk(epk)}`;
}

/** KEK en clé AES non extractable ; le secret ECDH reçu et les octets de la KEK sont effacés. */
async function wrapKek(shared: Uint8Array, context: string): Promise<CryptoKey> {
    let kek: Uint8Array | null = null;
    try {
        kek = await hkdf32(shared, DELEGATION_WRAP_LABEL, context);
        return await crypto.subtle.importKey('raw', kek as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    } finally {
        shared.fill(0);
        kek?.fill(0);
    }
}

/**
 * Chiffre `DK` (32 octets) vers la clé `kex` du runtime (celle du certificat vérifié) :
 * `srd1.<b64u(epk)>.<b64u(iv ‖ GCM(KEK, DK))>`.
 */
export async function sealDelegationWrap(ctx: DelegationContext, runtimeKex: string | object, dk: Uint8Array): Promise<string> {
    if (dk.length !== KEY_LENGTH) throw new RuntimeFormatError('invalid_input');
    const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const epk = canonicalRuntimeEcJwk(await crypto.subtle.exportKey('jwk', eph.publicKey));
    const context = delegationWrapContext(ctx, runtimeKex, epk);
    const kek = await wrapKek(await ecdhSharedSecret(eph.privateKey, runtimeKex), context);
    const blob = await gcmSeal(kek, context, dk);
    return `${DELEGATION_WRAP_PREFIX}.${toB64u(enc.encode(epk))}.${toB64u(blob)}`;
}

/**
 * Ouvre l'enveloppe de tête avec la clé privée `kex` (côté runtime ; ici pour les vecteurs Rust → TS).
 * Tout refus : `delegation_unusable`. Renvoie `DK` en clair : l'appelant doit l'importer en clé non
 * extractable et l'effacer (`fill(0)`) aussitôt. Limite : en JavaScript, rien ne garantit l'absence de
 * copies (moteur, ramasse-miettes) ; l'effacement réduit seulement la durée d'exposition.
 */
export async function openDelegationWrap(ctx: DelegationContext, kexPrivateKey: CryptoKey, kexPublic: string | object, wrap: string): Promise<Uint8Array> {
    try {
        const parts = wrap.split('.');
        if (parts.length !== 3 || parts[0] !== DELEGATION_WRAP_PREFIX) throw new Error('forme');
        const epk = parseCanonicalRuntimeEcJwk(new TextDecoder('utf-8', { fatal: true }).decode(fromB64u(parts[1]!)));
        const blob = fromB64u(parts[2]!);
        if (blob.length < 12 + KEY_LENGTH + 16) throw new Error('longueur');
        const context = delegationWrapContext(ctx, kexPublic, epk);
        const kek = await wrapKek(await ecdhSharedSecret(kexPrivateKey, epk), context);
        const dk = await gcmOpen(kek, context, blob);
        if (dk.length !== KEY_LENGTH) {
            dk.fill(0);
            throw new Error('longueur');
        }
        return dk;
    } catch {
        throw new RuntimeFormatError('delegation_unusable');
    }
}

// ---------------------------------------------------------------------------
// Enveloppe de tête v2 `srd2` (D40) : ML-KEM-1024 vers la `kex` d'un runtime v2
// ---------------------------------------------------------------------------

export const DELEGATION_WRAP_PREFIX_V2 = 'srd2';
export const DELEGATION_WRAP_LABEL_V2 = 'synco-rt-delegation-v2';

/** `ctx` de `srd2` : contexte complet et `kex` ML-KEM-1024 canonique du runtime (pas de clé éphémère). */
export function delegationWrapContextV2(ctx: DelegationContext, kex: string | object): string {
    assertContext(ctx);
    let kexCanonical: string;
    try {
        if (encryptionKeyKind(kex) !== 'ml-kem-1024') throw new Error('kex');
        kexCanonical = canonicalEncryptionKey(kex);
    } catch {
        throw new RuntimeFormatError('invalid_input');
    }
    return `${DELEGATION_WRAP_LABEL_V2}|${ctx.userId}|${ctx.orgId}|${ctx.runtimeId}|${ctx.delegationId}|${ctx.scope}|${ctx.iat}|${ctx.exp}|${kexCanonical}`;
}

async function wrapKekV2(shared: Uint8Array, context: string): Promise<CryptoKey> {
    let kek: Uint8Array | null = null;
    try {
        kek = await hkdf32(shared, DELEGATION_WRAP_LABEL_V2, context);
        return await crypto.subtle.importKey('raw', kek as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    } finally {
        shared.fill(0);
        kek?.fill(0);
    }
}

/** `srd2.<b64u(ct)>.<b64u(iv ‖ GCM(KEK, DK, aad ctx))>`, KEK = HKDF(ss, "synco-rt-delegation-v2", ctx). */
export async function sealDelegationWrapV2(ctx: DelegationContext, runtimeKex: string | object, dk: Uint8Array): Promise<string> {
    if (dk.length !== KEY_LENGTH) throw new RuntimeFormatError('invalid_input');
    const context = delegationWrapContextV2(ctx, runtimeKex);
    const { cipherText, sharedSecret } = kemEncapsulate(runtimeKex);
    const kek = await wrapKekV2(sharedSecret, context);
    const blob = await gcmSeal(kek, context, dk);
    return `${DELEGATION_WRAP_PREFIX_V2}.${toB64u(cipherText)}.${toB64u(blob)}`;
}

/** Ouvre `srd2` avec la graine `kex` (côté runtime ; ici pour les vecteurs Rust → TS). Refus : `delegation_unusable`. */
export async function openDelegationWrapV2WithSeed(ctx: DelegationContext, kexSeed: Uint8Array, kexPublic: string | object, wrap: string): Promise<Uint8Array> {
    try {
        const parts = wrap.split('.');
        if (parts.length !== 3 || parts[0] !== DELEGATION_WRAP_PREFIX_V2) throw new Error('forme');
        const ct = fromB64u(parts[1]!);
        if (ct.length !== KEM_LENGTHS.cipherText) throw new Error('longueur');
        const blob = fromB64u(parts[2]!);
        if (blob.length < 12 + KEY_LENGTH + 16) throw new Error('longueur');
        const context = delegationWrapContextV2(ctx, kexPublic);
        const kek = await wrapKekV2(kemDecapsulateWithSeed(ct, kexSeed), context);
        const dk = await gcmOpen(kek, context, blob);
        if (dk.length !== KEY_LENGTH) {
            dk.fill(0);
            throw new Error('longueur');
        }
        return dk;
    } catch {
        throw new RuntimeFormatError('delegation_unusable');
    }
}

/** `wrapHash` = `b64u(SHA-256(utf8(wrap)))`. */
export const delegationWrapHash = async (wrap: string): Promise<string> => toB64u(await sha256(enc.encode(wrap)));

// ---------------------------------------------------------------------------
// Mandat (03 §4)
// ---------------------------------------------------------------------------

export function mandateBytes(ctx: DelegationContext, fprHex: string, wrapHash: string): string {
    assertContext(ctx);
    if (!isValidFprHex(fprHex)) throw new RuntimeFormatError('invalid_input');
    try {
        if (fromB64u(wrapHash).length !== 32) throw new Error('wrapHash');
    } catch {
        throw new RuntimeFormatError('invalid_input');
    }
    return `synco-rt-mandate-v1|${ctx.userId}|${ctx.orgId}|${ctx.runtimeId}|${ctx.delegationId}|${ctx.scope}|${ctx.iat}|${ctx.exp}|${fprHex}|${wrapHash}`;
}

/** Signe le mandat avec la clé de signature d'identité de l'utilisateur (`privateSignKey`), `b64`. */
export async function signMandate(userSignKey: CryptoKey, ctx: DelegationContext, fprHex: string, wrap: string): Promise<string> {
    return toB64(await ecdsaSign(userSignKey, mandateBytes(ctx, fprHex, await delegationWrapHash(wrap))));
}

/**
 * Vérifie un mandat avec UNE clé de l'utilisateur (rappel de `verifyWithSignKeys`) sur l'enveloppe de
 * tête ELLE-MÊME : le hash engagé est recalculé à partir de `wrap`. `false` au moindre écart.
 */
export async function verifyMandate(userPublicSignKey: string | object, ctx: DelegationContext, fprHex: string, wrap: string, signature: string): Promise<boolean> {
    return verifyMandateOfflineFromWrapHash(userPublicSignKey, ctx, fprHex, await delegationWrapHash(wrap), signature);
}

/**
 * Vérification HORS LIGNE à partir d'un `wrapHash` servi par l'API (vérification d'une enveloppe
 * `rt1`, 03 §10 étape 3 : l'API sert le hash, pas l'enveloppe). Ne prouve rien sur une enveloppe de
 * tête donnée : ne jamais s'en servir pour accepter ou ouvrir une enveloppe (une API malveillante
 * peut garder le mandat et son hash et servir une autre enveloppe) ; utiliser `verifyMandate`.
 */
export async function verifyMandateOfflineFromWrapHash(userPublicSignKey: string | object, ctx: DelegationContext, fprHex: string, wrapHash: string, signature: string): Promise<boolean> {
    try {
        return await ecdsaVerify(userPublicSignKey, mandateBytes(ctx, fprHex, wrapHash), fromB64(signature));
    } catch {
        return false;
    }
}

// ---------------------------------------------------------------------------
// Mandat v2 (03 §4.1) : empreinte RSA du propriétaire et mode
// ---------------------------------------------------------------------------

/** Mode signé par un mandat v2 (12 §10) ; tout mandat v1 est lu comme `plan`. */
export type MandateMode = 'plan' | 'auto';
export const MANDATE_MODES: readonly MandateMode[] = ['plan', 'auto'];
const isMandateMode = (mode: unknown): mode is MandateMode => mode === 'plan' || mode === 'auto';

/** `ownerRsaSpkiHex` = `hex(SHA-256(SPKI DER))` de la clé RSA d'identité (`exportKey('spki')`). */
export const ownerRsaSpkiHex = async (spkiDer: Uint8Array): Promise<string> => toHex(await sha256(spkiDer));

/** `mandateBytes v2` : les neuf champs du v1, puis `ownerRsaSpkiHex` (64 `[0-9a-f]`) et le mode. */
export function mandateBytesV2(ctx: DelegationContext, fprHex: string, wrapHash: string, ownerRsaSpki: string, mode: MandateMode): string {
    const v1 = mandateBytes(ctx, fprHex, wrapHash);
    if (!isValidFprHex(ownerRsaSpki) || !isMandateMode(mode)) throw new RuntimeFormatError('invalid_input');
    return `synco-rt-mandate-v2|${v1.slice('synco-rt-mandate-v1|'.length)}|${ownerRsaSpki}|${mode}`;
}

/** Signe un mandat v2 (seule version écrite par les clients, 03 §4.1), `b64`. */
export async function signMandateV2(userSignKey: CryptoKey, ctx: DelegationContext, fprHex: string, wrap: string, ownerRsaSpki: string, mode: MandateMode): Promise<string> {
    return toB64(await ecdsaSign(userSignKey, mandateBytesV2(ctx, fprHex, await delegationWrapHash(wrap), ownerRsaSpki, mode)));
}

// ---------------------------------------------------------------------------
// Mandat v3 (D41) : empreinte de la clé de chiffrement du propriétaire et mode
// ---------------------------------------------------------------------------

/**
 * `ownerEncKeyFp` (D41) : clé RSA → `hex(SHA-256(SPKI DER))` (même valeur que `ownerRsaSpkiHex`) ;
 * clé ML-KEM-1024 → `hex(SHA-256(utf8(AKP canonique)))`.
 */
export async function ownerEncKeyFp(publicKey: string | object): Promise<string> {
    if (encryptionKeyKind(publicKey) === 'rsa') {
        const jwk = (typeof publicKey === 'string' ? JSON.parse(publicKey) : publicKey) as JsonWebKey;
        const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSA-OAEP', hash: 'SHA-256' }, true, ['encrypt']);
        return ownerRsaSpkiHex(new Uint8Array(await crypto.subtle.exportKey('spki', key)));
    }
    return toHex(await sha256(enc.encode(canonicalEncryptionKey(publicKey))));
}

/** `mandateBytes v3` : les neuf champs du v1, puis `ownerEncKeyFp` (64 `[0-9a-f]`) et le mode. */
export function mandateBytesV3(ctx: DelegationContext, fprHex: string, wrapHash: string, ownerFp: string, mode: MandateMode): string {
    const v1 = mandateBytes(ctx, fprHex, wrapHash);
    if (!isValidFprHex(ownerFp) || !isMandateMode(mode)) throw new RuntimeFormatError('invalid_input');
    return `synco-rt-mandate-v3|${v1.slice('synco-rt-mandate-v1|'.length)}|${ownerFp}|${mode}`;
}

/** Signe un mandat v3 (seule version écrite vers un runtime v2, D43) : identité v4 (ECDSA) ou v5 (ML-DSA-87), `b64`. */
export async function signMandateV3(userSigner: CryptoKey | IdentitySigner, ctx: DelegationContext, fprHex: string, wrap: string, ownerFp: string, mode: MandateMode): Promise<string> {
    return asIdentitySigner(userSigner).sign(enc.encode(mandateBytesV3(ctx, fprHex, await delegationWrapHash(wrap), ownerFp, mode)), 'rtMandate');
}

/** Champs servis avec la délégation : sans valeur tant que la signature n'est pas vérifiée. */
export interface ServedMandate {
    /** `mandateVersion` servi (absent = 1). */
    mandateVersion?: number;
    /** Ignoré pour un v1. */
    mode?: string;
    /** v2 seulement. */
    ownerRsaSpkiHex?: string;
    /** v3 seulement (D41). */
    ownerEncKeyFp?: string;
}

/** Mandat dont la signature est vérifiée : seule source du mode retenu. */
export interface VerifiedMandate {
    version: 1 | 2 | 3;
    mode: MandateMode;
    /**
     * Épingle de la clé de chiffrement du propriétaire (12 §10.3, PC46) : `ownerRsaSpkiHex` d'un v2,
     * `ownerEncKeyFp` d'un v3 (même valeur pour une clé RSA) ; `null` en v1.
     */
    ownerEncKeyFp: string | null;
}

/**
 * Vérification d'un mandat v1 ou v2 HORS LIGNE à partir d'un `wrapHash` servi (enveloppe `rt1`,
 * 12 §10.2) ; mêmes réserves que `verifyMandateOfflineFromWrapHash`. Version 1 ou absente : octets v1,
 * mode servi ignoré, mode `plan` (échec fermé) ; 2 : octets v2 avec le mode et l'empreinte servis ;
 * autre : refus. Tout refus : `delegation_unusable`.
 */
export async function verifyMandateVersionedOfflineFromWrapHash(
    userPublicSignKey: string | object,
    ctx: DelegationContext,
    fprHex: string,
    wrapHash: string,
    signature: string,
    served: ServedMandate,
): Promise<VerifiedMandate> {
    const fail = () => new RuntimeFormatError('delegation_unusable');
    let bytes: string;
    let verified: VerifiedMandate;
    try {
        if (served.mandateVersion === undefined || served.mandateVersion === 1) {
            bytes = mandateBytes(ctx, fprHex, wrapHash);
            verified = { version: 1, mode: 'plan', ownerEncKeyFp: null };
        } else if (served.mandateVersion === 2 && isMandateMode(served.mode) && served.ownerRsaSpkiHex !== undefined) {
            bytes = mandateBytesV2(ctx, fprHex, wrapHash, served.ownerRsaSpkiHex, served.mode);
            verified = { version: 2, mode: served.mode, ownerEncKeyFp: served.ownerRsaSpkiHex };
        } else if (served.mandateVersion === 3 && isMandateMode(served.mode) && served.ownerEncKeyFp !== undefined) {
            bytes = mandateBytesV3(ctx, fprHex, wrapHash, served.ownerEncKeyFp, served.mode);
            verified = { version: 3, mode: served.mode, ownerEncKeyFp: served.ownerEncKeyFp };
        } else {
            throw fail();
        }
        // v1 et v2 : ECDSA seulement (aucun compte v5 ne les signe, D43) ; v3 : ECDSA ou ML-DSA-87.
        if (verified.version !== 3 && signKeyKind(userPublicSignKey) !== 'ecdsa-p256') throw fail();
        if (await verifyUserIdentitySignature(userPublicSignKey, bytes, signature, 'rtMandate')) return verified;
    } catch {
        throw fail();
    }
    throw fail();
}

/** Variante sur l'enveloppe de tête ELLE-MÊME (hash recalculé depuis `wrap`). */
export async function verifyMandateVersioned(
    userPublicSignKey: string | object,
    ctx: DelegationContext,
    fprHex: string,
    wrap: string,
    signature: string,
    served: ServedMandate,
): Promise<VerifiedMandate> {
    return verifyMandateVersionedOfflineFromWrapHash(userPublicSignKey, ctx, fprHex, await delegationWrapHash(wrap), signature, served);
}

/** Sort d'une enveloppe `rt1` chez un client à jour (12 §10.2). */
export type Rt1Verdict = 'verified' | 'rejected' | 'tofu_warning';

/**
 * Règle de 12 §10.2 : `mandate` = mandat VÉRIFIÉ (`null` s'il est illisible). v2 `auto` et enveloppe
 * valide : `verified` ; v2 `plan` : `rejected` (le runtime n'avait pas le droit de créer) ; v1 et
 * enveloppe valide : `rejected` en production, `tofu_warning` hors production seulement (PC32) ;
 * sinon `rejected`.
 *
 * `production` vaut `true` PAR DÉFAUT : un mandat v1 n'est admis (avec avertissement) que si
 * l'appelant passe explicitement `false`. Même paramètre que `rt1_verdict` de la crate.
 */
export function rt1Verdict(mandate: VerifiedMandate | null, envelopeValid: boolean, production = true): Rt1Verdict {
    if (!mandate || !envelopeValid) return 'rejected';
    if (mandate.version === 1) return production ? 'rejected' : 'tofu_warning';
    return mandate.mode === 'auto' ? 'verified' : 'rejected';
}

// ---------------------------------------------------------------------------
// Entrées (03 §5)
// ---------------------------------------------------------------------------

/** Liste FERMÉE des clés délégables (03 §2). */
export const DELEGATION_ENTRY_KINDS = ['thread', 'space', 'conv', 'memory'] as const;
export type DelegationEntryKind = (typeof DELEGATION_ENTRY_KINDS)[number];

export const isDelegationEntryKind = (kind: string): kind is DelegationEntryKind =>
    (DELEGATION_ENTRY_KINDS as readonly string[]).includes(kind);

export interface DelegationEntryMeta {
    kind: DelegationEntryKind;
    ref: string;
    version: number;
}

export function delegationEntryAad(ctx: DelegationContext, meta: DelegationEntryMeta, code: 'invalid_input' | 'entry_unusable' = 'invalid_input'): string {
    assertContext(ctx, code);
    if (!isDelegationEntryKind(meta.kind)) throw new RuntimeFormatError(code);
    assertIds(code, meta.ref);
    assertUints(code, meta.version);
    if (meta.version < 1) throw new RuntimeFormatError(code);
    return `synco-rt-entry-v1|${ctx.delegationId}|${ctx.userId}|${ctx.orgId}|${ctx.runtimeId}|${meta.kind}|${meta.ref}|${meta.version}`;
}

/** Chiffre une clé de l'org (32 octets) sous `DK` : `sre1.<b64u(iv ‖ GCM(DK, clé))>`. */
export async function sealDelegationEntry(dk: Uint8Array | CryptoKey, ctx: DelegationContext, meta: DelegationEntryMeta, key: Uint8Array): Promise<string> {
    if (key.length !== KEY_LENGTH) throw new RuntimeFormatError('invalid_input');
    const aad = delegationEntryAad(ctx, meta);
    return `${DELEGATION_ENTRY_PREFIX}.${toB64u(await gcmSeal(await aesKey(dk, ['encrypt']), aad, key))}`;
}

/**
 * Ouvre une entrée à partir de ses métadonnées en clair ; un `kind` hors liste est refusé AVANT
 * tout déchiffrement. Tout refus : `entry_unusable`.
 */
export async function openDelegationEntry(
    dk: Uint8Array | CryptoKey,
    ctx: DelegationContext,
    entry: { kind: string; ref: string; version: number; ciphertext: string },
): Promise<Uint8Array> {
    if (!isDelegationEntryKind(entry.kind)) throw new RuntimeFormatError('entry_unusable');
    const aad = delegationEntryAad(ctx, { kind: entry.kind, ref: entry.ref, version: entry.version }, 'entry_unusable');
    try {
        const parts = entry.ciphertext.split('.');
        if (parts.length !== 2 || parts[0] !== DELEGATION_ENTRY_PREFIX) throw new Error('forme');
        const blob = fromB64u(parts[1]!);
        if (blob.length < 12 + 16) throw new Error('longueur');
        const key = await gcmOpen(await aesKey(dk, ['decrypt']), aad, blob);
        if (key.length !== KEY_LENGTH) {
            key.fill(0);
            throw new Error('longueur');
        }
        return key;
    } catch {
        throw new RuntimeFormatError('entry_unusable');
    }
}

// ---------------------------------------------------------------------------
// Enveloppe rt1 des clés créées par le runtime (03 §10)
// ---------------------------------------------------------------------------

export const RT1_CREATOR_PREFIX = 'rt1:';

export function rt1CreatorId(delegationId: string): string {
    assertIds('invalid_input', delegationId);
    return `${RT1_CREATOR_PREFIX}${delegationId}`;
}

/** `delegationId` d'un `creatorId` `rt1:…`, ou `null` pour un créateur ordinaire. */
export function parseRt1Creator(creatorId: string): string | null {
    if (!creatorId.startsWith(RT1_CREATOR_PREFIX)) return null;
    const id = creatorId.slice(RT1_CREATOR_PREFIX.length);
    return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

/** Contexte accepté : salon ou espace (`thread:<id>`, `space:<id>`). */
export type Rt1KeyContext = Extract<KeyContext, `thread:${string}` | `space:${string}`>;

export function rt1EnvelopeBytes(ctx: Rt1KeyContext, version: number, commitment: string, delegationId: string): string {
    const m = /^(thread|space):([A-Za-z0-9_-]{1,64})$/.exec(ctx);
    if (!m) throw new RuntimeFormatError('invalid_input');
    assertUints('invalid_input', version);
    assertIds('invalid_input', delegationId);
    return `synco-key-envelope-rt-v1|${ctx}|${version}|${commitment}|${delegationId}`;
}

/** Côté runtime (référence pour les vecteurs) : signature `csk` ECDSA (runtime v1) de l'enveloppe. */
export async function signRt1Envelope(cskPrivateKey: CryptoKey, rawKey: ArrayBuffer, ctx: Rt1KeyContext, version: number, delegationId: string): Promise<{ commitment: string; signature: string }> {
    const commitment = await keyCommitment(rawKey, ctx, version);
    return { commitment, signature: toB64(await ecdsaSign(cskPrivateKey, rt1EnvelopeBytes(ctx, version, commitment, delegationId))) };
}

/**
 * Vérifie l'enveloppe `rt1` avec la `csk` du certificat (03 §10 étape 5) : commitment
 * (`key_commitment_mismatch`) puis signature (`key_bad_signature`). Le mandat se vérifie à part
 * (`verifyMandateOfflineFromWrapHash`, étape 3, avec le `wrapHash` servi).
 */
export async function verifyRt1Envelope(
    cskPublic: string | object,
    rawKey: ArrayBuffer,
    envelope: { ctx: Rt1KeyContext; version: number; commitment: string; signature: string },
    delegationId: string,
): Promise<void> {
    let bytes: string;
    try {
        bytes = rt1EnvelopeBytes(envelope.ctx, envelope.version, envelope.commitment, delegationId);
    } catch {
        throw new RuntimeFormatError('key_bad_signature');
    }
    if ((await keyCommitment(rawKey, envelope.ctx, envelope.version)) !== envelope.commitment) throw new RuntimeFormatError('key_commitment_mismatch');
    let sig: Uint8Array;
    try {
        sig = fromB64(envelope.signature);
    } catch {
        throw new RuntimeFormatError('key_bad_signature');
    }
    // csk EC (runtime v1) : ECDSA sans domaine ; csk ML-DSA-87 (runtime v2) : domaine `synco-e5-rt-entry` (D42).
    if (!(await cskVerify(cskPublic, bytes, sig, RT_ENTRY_DOMAIN))) throw new RuntimeFormatError('key_bad_signature');
}
