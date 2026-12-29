/**
 * Cryptographie des demandes de signature électronique (synco_api
 * vibe/features/E_SIGNATURE_FEATURE.md §4). Aucune dépendance à l'app :
 * importé aussi par la page de share.synco.one.
 *
 *   S         secret de la demande, 32 octets (fragment de l'URL)
 *   KEK_sig   HKDF(S, "synco-sign-kek-v1|" + requestId)    emballe la DEK du PDF, ne quitte jamais le navigateur
 *   AUTH_sig  HKDF(S, "synco-sign-auth-v1|" + requestId)   preuve d'accès ; le serveur n'en garde que le SHA-256
 *
 * Contextes distincts de ceux des liens de téléchargement (sel, `info`, AAD, préfixes) : aucun
 * matériel ne passe d'un lien de téléchargement à une demande de signature, ni l'inverse.
 */

import { fromB64, fromB64Url, toB64, toB64Url, type Bytes } from './linkCrypto';

export const SIGN_SECRET_LENGTH = 32;
const HKDF_SALT = new TextEncoder().encode('synco-sign-v1');
const enc = new TextEncoder();
const dec = new TextDecoder();
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const bytes = (value: Uint8Array): Bytes => new Uint8Array(value);

const REQUEST_ID = /^[A-Za-z0-9_-]{22}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

/** Identifiant de demande : 16 octets aléatoires, base64url (22 caractères). */
export const newSignRequestId = () => toB64Url(random(16));
export const newSignSecret = () => random(SIGN_SECRET_LENGTH);
export const isSignRequestId = (value: string) => REQUEST_ID.test(value);

export interface SignKeys {
    kek: CryptoKey;
    /** AUTH_sig en base64url (43 caractères). */
    auth: string;
}

export async function deriveSignKeys(requestId: string, secret: Uint8Array): Promise<SignKeys> {
    if (secret.length !== SIGN_SECRET_LENGTH) throw new Error('Secret de demande invalide.');
    const base = await crypto.subtle.importKey('raw', bytes(secret), 'HKDF', false, ['deriveKey', 'deriveBits']);
    const kek = await crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: enc.encode(`synco-sign-kek-v1|${requestId}`) },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    );
    const auth = new Uint8Array(await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: enc.encode(`synco-sign-auth-v1|${requestId}`) },
        base,
        256,
    ));
    return { kek, auth: toB64Url(auth) };
}

/** Empreinte stockée par le serveur : SHA-256 de AUTH_sig, en hexadécimal. */
export async function signAuthHashOf(auth: string): Promise<string> {
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(fromB64Url(auth)))));
}

export const hex = (value: Uint8Array) => Array.from(value, b => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: Uint8Array): Promise<string> {
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(data))));
}

async function seal(key: CryptoKey, aad: string, plain: Bytes): Promise<Uint8Array> {
    const iv = random(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, plain));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv, 0);
    out.set(ct, iv.length);
    return out;
}

async function open(key: CryptoKey, aad: string, sealed: Uint8Array): Promise<Bytes> {
    if (sealed.length < 12 + 16) throw new Error('Chiffré tronqué.');
    return new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: sealed.slice(0, 12), additionalData: enc.encode(aad) },
        key,
        sealed.slice(12),
    ));
}

const DEK_PREFIX = 's1:';

/** fileUid du format v3 (tel qu'écrit dans encryptedFileKey) : il lie l'emballage au fichier. */
export function fileUidOf(encryptedFileKey: string): string {
    const parts = encryptedFileKey.startsWith('v3:') ? encryptedFileKey.slice(3).split(':') : [];
    if (parts.length !== 3 || !parts[0]) throw new Error('Format de clé de fichier v3 attendu.');
    return parts[0];
}

/** DEK brute → "s1:" + b64(iv ‖ AES-GCM(KEK_sig, DEK)), liée à la demande et au fichier. */
export async function wrapDekForSignature(rawDek: ArrayBuffer | Uint8Array, kek: CryptoKey, requestId: string, fileUid: string): Promise<string> {
    const raw = rawDek instanceof Uint8Array ? bytes(rawDek) : new Uint8Array(rawDek);
    if (raw.length !== 32) throw new Error('DEK invalide.');
    try {
        return DEK_PREFIX + toB64(await seal(kek, `synco-sign-dek-v1|${requestId}|${fileUid}`, raw));
    } finally {
        raw.fill(0);
    }
}

/**
 * DEK du PDF, extractible : le signataire chiffre le PDF signé sous la même DEK (il n'a pas la clé
 * de l'espace). Échoue si l'emballage vient d'une autre demande ou d'un autre fichier.
 */
export async function unwrapDekForSignature(wrapped: string, kek: CryptoKey, requestId: string, fileUid: string): Promise<Uint8Array> {
    if (!wrapped.startsWith(DEK_PREFIX)) throw new Error('Format de clé de demande inconnu.');
    const raw = await open(kek, `synco-sign-dek-v1|${requestId}|${fileUid}`, fromB64(wrapped.slice(DEK_PREFIX.length)));
    if (raw.length !== 32) throw new Error('DEK invalide.');
    return raw;
}

/** Ce que le signataire lit, et lui seul (avec le créateur). */
export interface SignRequestMeta {
    fileName: string;
    /** Message du créateur au signataire, texte brut. */
    message: string;
    /** Nom du créateur, affiché au signataire. */
    from: string;
    /** La zone à signer (nom complet du champ de signature) : la seule que ce lien signe. */
    field: string;
    /** Nom attendu du signataire, proposé dans le dialogue (facultatif). */
    signerLabel?: string;
}

export const SIGN_MESSAGE_MAX = 2000;

export async function sealSignMeta(meta: SignRequestMeta, kek: CryptoKey, requestId: string): Promise<string> {
    return toB64(await seal(kek, `synco-sign-meta-v1|${requestId}`, enc.encode(JSON.stringify(meta))));
}

export async function openSignMeta(sealed: string, kek: CryptoKey, requestId: string): Promise<SignRequestMeta> {
    const parsed: unknown = JSON.parse(dec.decode(await open(kek, `synco-sign-meta-v1|${requestId}`, fromB64(sealed))));
    const value = parsed as Partial<SignRequestMeta> | null;
    if (typeof value?.fileName !== 'string' || typeof value.message !== 'string' || typeof value.from !== 'string'
        || typeof value.field !== 'string' || !value.field || value.message.length > SIGN_MESSAGE_MAX
        || (value.signerLabel !== undefined && typeof value.signerLabel !== 'string')) {
        throw new Error('Métadonnées de demande invalides.');
    }
    return {
        fileName: value.fileName, message: value.message, from: value.from, field: value.field,
        ...(value.signerLabel ? { signerLabel: value.signerLabel } : {}),
    };
}

const SPACE_SECRET_PREFIX = 'ss1:';

/** S emballé par la clé d'espace : le créateur et ceux au-dessus de lui réaffichent le lien. */
export async function wrapSignSecretForSpace(spaceKey: CryptoKey, requestId: string, secret: Uint8Array): Promise<string> {
    return SPACE_SECRET_PREFIX + toB64(await seal(spaceKey, `synco-sign-secret-v1|${requestId}`, bytes(secret)));
}

export async function unwrapSignSecretFromSpace(wrapped: string, spaceKey: CryptoKey, requestId: string): Promise<Uint8Array> {
    if (!wrapped.startsWith(SPACE_SECRET_PREFIX)) throw new Error('Format de secret de demande inconnu.');
    const secret = await open(spaceKey, `synco-sign-secret-v1|${requestId}`, fromB64(wrapped.slice(SPACE_SECRET_PREFIX.length)));
    if (secret.length !== SIGN_SECRET_LENGTH) throw new Error('Secret de demande invalide.');
    return secret;
}

/** URL d'une demande. Le secret va dans le fragment : jamais envoyé au serveur. */
export function buildSignUrl(baseUrl: string, requestId: string, secret: Uint8Array): string {
    return `${baseUrl.replace(/\/+$/, '')}/s/${requestId}#${toB64Url(secret)}`;
}

/** Identifiant et secret d'une URL de demande (chemin /s/<id>, fragment #<S>). */
export function parseSignLocation(pathname: string, hash: string): { requestId: string; secret: Uint8Array } | null {
    const match = /^\/s\/([A-Za-z0-9_-]{22})\/?$/.exec(pathname);
    const fragment = hash.replace(/^#/, '');
    if (!match || !SECRET.test(fragment)) return null;
    return { requestId: match[1]!, secret: fromB64Url(fragment) };
}

/**
 * Le PDF signé prolonge-t-il exactement la version préparée ? Une signature PAdES n'ajoute que des
 * révisions : les `baseLength` premiers octets doivent être ceux qui ont été préparés.
 */
export async function extendsBase(signed: Uint8Array, baseSha256: string, baseLength: number): Promise<boolean> {
    if (signed.length <= baseLength) return false;
    return (await sha256Hex(signed.subarray(0, baseLength))) === baseSha256;
}
