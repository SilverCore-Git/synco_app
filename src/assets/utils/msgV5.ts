import { canonicalPqSignKey, pqVerify } from './pqSig';
import { fromB64, toB64u } from './pqKem';

/**
 * Formats v5 des messages signés (spéc D26-D28).
 *
 * - Certificat de clé de messages `mkc1` : la clé ML-DSA-44 d'un appareil, certifiée par
 *   l'identité ML-DSA-87 du compte. Référencé dans chaque message par son `mkid`.
 * - Salon `m4` (champ `iv`) et message privé `d4` (champ `nonce`, clé de conversation de version k).
 *
 * Ce module ne fait que construire, analyser et vérifier : la signature est produite par le
 * Worker de clés (kemKey.sign('message', …, MESSAGE_DOMAIN)).
 *
 *   m4 : "m4." ivB64 "." clientMsgId "." mkid "." sigB64 "." rev
 *   d4 : "d4." ivB64 "." clientMsgId "." k "." mkid "." sigB64 "." rev
 */

export const MKC1_DOMAIN = 'synco-e5-msgkey-cert';
export const MESSAGE_DOMAIN = 'synco-e5-message';
export const M4_PREFIX = 'm4.';
export const D4_PREFIX = 'd4.';

const enc = new TextEncoder();
const IV_BYTES = 12;
const MSG_SIG_BYTES = 2420;
const MKID_RE = /^[A-Za-z0-9_-]{22}$/;
const CLIENT_MSG_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const UINT_RE = /^(0|[1-9][0-9]{0,15})$/;

export class MsgV5Error extends Error {}

/** Champ d'une chaîne signée : non vide, sans séparateur `|` ni caractère de contrôle. */
function field(name: string, v: string): string {
    // eslint-disable-next-line no-control-regex
    if (typeof v !== 'string' || !v || /[|\u0000-\u001f\u007f]/.test(v)) throw new MsgV5Error(`Champ ${name} invalide`);
    return v;
}

function uint(name: string, v: number): number {
    if (!Number.isSafeInteger(v) || v < 0) throw new MsgV5Error(`Entier ${name} invalide`);
    return v;
}

function parseUint(name: string, raw: string | undefined): number {
    if (raw === undefined || !UINT_RE.test(raw)) throw new MsgV5Error(`Entier ${name} invalide`);
    return uint(name, Number(raw));
}

function clientMsgId(v: string): string {
    if (typeof v !== 'string' || !CLIENT_MSG_ID_RE.test(v)) throw new MsgV5Error('clientMsgId invalide');
    return v;
}

function mkidField(v: string): string {
    if (typeof v !== 'string' || !MKID_RE.test(v)) throw new MsgV5Error('mkid invalide');
    return v;
}

function ivField(v: string): string {
    let ok = false;
    try { ok = fromB64(v).length === IV_BYTES; } catch { /* rejeté plus bas */ }
    if (!ok) throw new MsgV5Error('IV invalide');
    return v;
}

function sigField(v: string): string {
    let ok = false;
    try { ok = fromB64(v).length === MSG_SIG_BYTES; } catch { /* rejeté plus bas */ }
    if (!ok) throw new MsgV5Error('Signature invalide');
    return v;
}

// ── Identifiant et certificat de clé de messages ──────────────────────────────

/** mkid : base64url (sans bourrage) des 16 premiers octets de SHA-256(clé ML-DSA-44 canonique). */
export async function messageKeyId(publicKey: string | object): Promise<string> {
    const canonical = canonicalPqSignKey(publicKey);
    if (!canonical.includes('"ML-DSA-44"')) throw new MsgV5Error('Clé de messages : ML-DSA-44 attendu');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(canonical)));
    return toB64u(digest.subarray(0, 16));
}

export interface MessageKeyCertBody {
    userId: string;
    deviceId: string;
    mkid: string;
    /** Clé publique ML-DSA-44 (AKP), canonisée avant signature. */
    publicKey: string;
    /** Date d'émission, en millisecondes. */
    issuedAt: number;
}

export interface MessageKeyCert extends MessageKeyCertBody {
    /** Signature ML-DSA-87 de l'identité, base64. */
    certificate: string;
    /** Date de révocation posée par le serveur (ms) ; absente tant que l'appareil existe. */
    revokedAt?: number | null;
}

/** Octets signés du certificat `mkc1`. */
export function mkc1Bytes(c: MessageKeyCertBody): Uint8Array {
    return enc.encode([
        'synco-mkc1', field('userId', c.userId), field('deviceId', c.deviceId), mkidField(c.mkid),
        canonicalPqSignKey(c.publicKey), String(uint('issuedAt', c.issuedAt)),
    ].join('|'));
}

/**
 * Vérifie un certificat contre la clé d'identité ML-DSA-87 du compte : signature, et mkid qui
 * correspond bien à la clé certifiée. Faux pour tout certificat mal formé.
 */
export async function verifyMkc1(c: MessageKeyCert, identityKey: string | object): Promise<boolean> {
    try {
        if (await messageKeyId(c.publicKey) !== c.mkid) return false;
        return pqVerify(identityKey, fromB64(c.certificate), mkc1Bytes(c), MKC1_DOMAIN, 'ML-DSA-87');
    } catch {
        return false;
    }
}

/**
 * D28 : un message signé par une clé révoquée reste vérifié s'il est antérieur à la révocation
 * (date du serveur), sinon il est invalide.
 */
export function messageKeyValidAt(c: Pick<MessageKeyCert, 'revokedAt'>, createdAtMs: number): boolean {
    if (c.revokedAt == null) return true;
    return Number.isFinite(createdAtMs) && createdAtMs < c.revokedAt;
}

/** Vérifie la signature ML-DSA-44 d'un message avec la clé certifiée. */
export function verifyMessageSignature(messageKey: string | object, signatureB64: string, signed: Uint8Array): boolean {
    let sig: Uint8Array;
    try { sig = fromB64(signatureB64); } catch { return false; }
    return pqVerify(messageKey, sig, signed, MESSAGE_DOMAIN, 'ML-DSA-44');
}

// ── Salon : m4 ────────────────────────────────────────────────────────────────

export interface ParsedM4 { iv: string; clientMsgId: string; mkid: string; signature: string; rev: number }

export const isM4Iv = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(M4_PREFIX);

export function formatM4(p: ParsedM4): string {
    return M4_PREFIX + [ivField(p.iv), clientMsgId(p.clientMsgId), mkidField(p.mkid), sigField(p.signature), String(uint('rev', p.rev))].join('.');
}

export function parseM4(v: string): ParsedM4 {
    if (!isM4Iv(v)) throw new MsgV5Error('Format m4 attendu');
    const parts = v.slice(M4_PREFIX.length).split('.');
    if (parts.length !== 5) throw new MsgV5Error('Format m4 invalide');
    const [iv, cid, mkid, sig, rev] = parts as [string, string, string, string, string];
    return { iv: ivField(iv), clientMsgId: clientMsgId(cid), mkid: mkidField(mkid), signature: sigField(sig), rev: parseUint('rev', rev) };
}

export const m4Aad = (threadId: string, senderId: string, cid: string, mkid: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v4|${field('threadId', threadId)}|${field('senderId', senderId)}|${clientMsgId(cid)}|${mkidField(mkid)}|rev:${uint('rev', rev)}`);

export const m4Signed = (threadId: string, senderId: string, cid: string, mkid: string, ivB64: string, ctB64: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v4|thread|${field('threadId', threadId)}|${field('senderId', senderId)}|${clientMsgId(cid)}|${mkidField(mkid)}|${ivField(ivB64)}|${field('ciphertext', ctB64)}|rev:${uint('rev', rev)}`);

// ── Message privé : d4 ────────────────────────────────────────────────────────

export interface ParsedD4 extends ParsedM4 { k: number }

export const isD4Nonce = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(D4_PREFIX);

export function formatD4(p: ParsedD4): string {
    return D4_PREFIX + [ivField(p.iv), clientMsgId(p.clientMsgId), String(uint('k', p.k)), mkidField(p.mkid), sigField(p.signature), String(uint('rev', p.rev))].join('.');
}

export function parseD4(v: string): ParsedD4 {
    if (!isD4Nonce(v)) throw new MsgV5Error('Format d4 attendu');
    const parts = v.slice(D4_PREFIX.length).split('.');
    if (parts.length !== 6) throw new MsgV5Error('Format d4 invalide');
    const [iv, cid, k, mkid, sig, rev] = parts as [string, string, string, string, string, string];
    return {
        iv: ivField(iv), clientMsgId: clientMsgId(cid), k: parseUint('k', k), mkid: mkidField(mkid),
        signature: sigField(sig), rev: parseUint('rev', rev),
    };
}

export const d4Aad = (senderId: string, recipientId: string, cid: string, k: number, mkid: string, rev: number): Uint8Array =>
    enc.encode(`synco-dm-v4|${field('senderId', senderId)}|${field('recipientId', recipientId)}|${clientMsgId(cid)}|v${uint('k', k)}|${mkidField(mkid)}|rev:${uint('rev', rev)}`);

export const d4Signed = (senderId: string, recipientId: string, cid: string, k: number, mkid: string, ivB64: string, ctB64: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v4|dm|${field('senderId', senderId)}|${field('recipientId', recipientId)}|${clientMsgId(cid)}|v${uint('k', k)}|${mkidField(mkid)}|${ivField(ivB64)}|${field('ciphertext', ctB64)}|rev:${uint('rev', rev)}`);

// ── Messages rédigés par l'IA : m5 / d5 (D31) ────────────────────────────────
//
// Même construction que m4 / d4, avec l'auteur dans le format, l'AAD et les octets signés (préfixe
// `synco-msg-v5`, distinct de `synco-msg-v4` : un m4 ne se fait pas passer pour un m5 ni l'inverse).
// Signés par la clé de messages ML-DSA-44 de l'appareil (domaine synco-e5-message), comme m4 / d4.
// Un appareil n'écrit que l'auteur `ai` ; `rt1:` relève du runtime (P3).
//
//   m5 : "m5." ivB64 "." clientMsgId "." author "." mkid "." sigB64 "." rev
//   d5 : "d5." ivB64 "." clientMsgId "." k "." author "." mkid "." sigB64 "." rev

export const M5_PREFIX = 'm5.';
export const D5_PREFIX = 'd5.';
export type V5Author = 'ai';

function authorField(v: string): V5Author {
    if (v !== 'ai') throw new MsgV5Error('Auteur invalide');
    return v;
}

export interface ParsedM5 extends ParsedM4 { author: V5Author }
export interface ParsedD5 extends ParsedD4 { author: V5Author }

export const isM5Iv = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(M5_PREFIX);
export const isD5Nonce = (v: string | null | undefined): boolean => typeof v === 'string' && v.startsWith(D5_PREFIX);

export function formatM5(p: ParsedM5): string {
    return M5_PREFIX + [ivField(p.iv), clientMsgId(p.clientMsgId), authorField(p.author), mkidField(p.mkid), sigField(p.signature), String(uint('rev', p.rev))].join('.');
}

export function parseM5(v: string): ParsedM5 {
    if (!isM5Iv(v)) throw new MsgV5Error('Format m5 attendu');
    const parts = v.slice(M5_PREFIX.length).split('.');
    if (parts.length !== 6) throw new MsgV5Error('Format m5 invalide');
    const [iv, cid, author, mkid, sig, rev] = parts as [string, string, string, string, string, string];
    return { iv: ivField(iv), clientMsgId: clientMsgId(cid), author: authorField(author), mkid: mkidField(mkid), signature: sigField(sig), rev: parseUint('rev', rev) };
}

export const m5Aad = (threadId: string, senderId: string, cid: string, author: V5Author, mkid: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v5|${field('threadId', threadId)}|${field('senderId', senderId)}|${clientMsgId(cid)}|${authorField(author)}|${mkidField(mkid)}|rev:${uint('rev', rev)}`);

export const m5Signed = (threadId: string, senderId: string, cid: string, author: V5Author, mkid: string, ivB64: string, ctB64: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v5|thread|${field('threadId', threadId)}|${field('senderId', senderId)}|${clientMsgId(cid)}|${authorField(author)}|${mkidField(mkid)}|${ivField(ivB64)}|${field('ciphertext', ctB64)}|rev:${uint('rev', rev)}`);

export function formatD5(p: ParsedD5): string {
    return D5_PREFIX + [ivField(p.iv), clientMsgId(p.clientMsgId), String(uint('k', p.k)), authorField(p.author), mkidField(p.mkid), sigField(p.signature), String(uint('rev', p.rev))].join('.');
}

export function parseD5(v: string): ParsedD5 {
    if (!isD5Nonce(v)) throw new MsgV5Error('Format d5 attendu');
    const parts = v.slice(D5_PREFIX.length).split('.');
    if (parts.length !== 7) throw new MsgV5Error('Format d5 invalide');
    const [iv, cid, k, author, mkid, sig, rev] = parts as [string, string, string, string, string, string, string];
    return {
        iv: ivField(iv), clientMsgId: clientMsgId(cid), k: parseUint('k', k), author: authorField(author), mkid: mkidField(mkid),
        signature: sigField(sig), rev: parseUint('rev', rev),
    };
}

export const d5Aad = (senderId: string, recipientId: string, cid: string, k: number, author: V5Author, mkid: string, rev: number): Uint8Array =>
    enc.encode(`synco-dm-v5|${field('senderId', senderId)}|${field('recipientId', recipientId)}|${clientMsgId(cid)}|v${uint('k', k)}|${authorField(author)}|${mkidField(mkid)}|rev:${uint('rev', rev)}`);

export const d5Signed = (senderId: string, recipientId: string, cid: string, k: number, author: V5Author, mkid: string, ivB64: string, ctB64: string, rev: number): Uint8Array =>
    enc.encode(`synco-msg-v5|dm|${field('senderId', senderId)}|${field('recipientId', recipientId)}|${clientMsgId(cid)}|v${uint('k', k)}|${authorField(author)}|${mkidField(mkid)}|${ivField(ivB64)}|${field('ciphertext', ctB64)}|rev:${uint('rev', rev)}`);
