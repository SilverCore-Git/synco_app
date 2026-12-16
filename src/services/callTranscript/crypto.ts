/**
 * Chiffrement de la transcription d'appel en direct (CALL_TRANSCRIPTION_FEATURE.md §4.4).
 *
 * - Clé `TrK_v = HKDF-SHA256(ThreadKey_v, sel 0x00³², info "synco-call-transcript-v1:<threadId>:<transcriptId>")` :
 *   distincte de la clé de messages et de la clé média (pas de réutilisation entre protocoles).
 * - Message : AES-256-GCM, IV aléatoire de 12 octets, format `gcm1:` + base64(IV ‖ chiffré ‖ tag).
 * - AAD : `synco-call-transcript-v1:<orgId>:<threadId>:<transcriptId>:<kind>:<seq>:<speakerUserId>:<keyVersion>`.
 * - Clair : JSON canonique `{ v: 1, text, lang, startMs, endMs }`, plafonné à 4 Kio.
 *
 * Rien en RSA/ECDH/ECDSA : uniquement AES-256-GCM et HKDF-SHA-256.
 */
import { jcs, type JsonObject } from '@/assets/utils/aiActionPlan';

export const TRANSCRIPT_DOMAIN = 'synco-call-transcript-v1';
export const MAX_TRANSCRIPT_PLAINTEXT_BYTES = 4096;
/** Au-delà, un segment chiffré est refusé par l'API (6 Kio de chiffré) : on borne aussi à l'envoi. */
export const MAX_TRANSCRIPT_WIRE_CHARS = 6144;

export type TranscriptKind = 'draft' | 'final';

export interface TranscriptContext {
    orgId: string;
    threadId: string;
    transcriptId: string;
}

export interface TranscriptMessageMeta extends TranscriptContext {
    kind: TranscriptKind;
    seq: number;
    speakerUserId: string;
    keyVersion: number;
}

export interface TranscriptPayload {
    v: 1;
    text: string;
    lang: string;
    startMs: number;
    endMs: number;
    /** Marqueur de trou (rotation de clé, coupure) : pas de texte, `endMs` ferme l'intervalle perdu. */
    gap?: true;
    /** Moteur et modèle de l'orateur (ex. « Whisper base, WASM »), pour le fichier d'informations ; absent des brouillons. */
    engine?: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export class TranscriptCryptoError extends Error {
    readonly code: 'too_large' | 'bad_format' | 'bad_payload';
    constructor(code: 'too_large' | 'bad_format' | 'bad_payload') {
        super(code);
        this.name = 'TranscriptCryptoError';
        this.code = code;
    }
}

/** Info HKDF de la clé de transcription. */
export const transcriptKeyInfo = (threadId: string, transcriptId: string): string => `${TRANSCRIPT_DOMAIN}:${threadId}:${transcriptId}`;

/** AAD d'un message (le même texte à l'émission et à la réception ; toute différence fait échouer le déchiffrement). */
export function transcriptAad(m: TranscriptMessageMeta): string {
    return `${TRANSCRIPT_DOMAIN}:${m.orgId}:${m.threadId}:${m.transcriptId}:${m.kind}:${m.seq}:${m.speakerUserId}:${m.keyVersion}`;
}

const toBytes = (raw: ArrayBuffer | Uint8Array): Uint8Array => (raw instanceof Uint8Array ? raw : new Uint8Array(raw));

/** Octets de TrK (32 octets) : sert aux vecteurs de test ; l'app n'utilise que `deriveTranscriptKey`. */
export async function deriveTranscriptKeyBytes(threadKeyRaw: ArrayBuffer | Uint8Array, threadId: string, transcriptId: string): Promise<Uint8Array> {
    const ikm = await crypto.subtle.importKey('raw', toBytes(threadKeyRaw) as BufferSource, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(transcriptKeyInfo(threadId, transcriptId)) },
        ikm,
        256,
    );
    return new Uint8Array(bits);
}

/** TrK en clé AES-256-GCM non extractable. */
export async function deriveTranscriptKey(threadKeyRaw: ArrayBuffer | Uint8Array, threadId: string, transcriptId: string): Promise<CryptoKey> {
    const bytes = await deriveTranscriptKeyBytes(threadKeyRaw, threadId, transcriptId);
    try {
        return await crypto.subtle.importKey('raw', bytes as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    } finally {
        bytes.fill(0);
    }
}

function toBase64(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
    try {
        return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    } catch {
        throw new TranscriptCryptoError('bad_format');
    }
}

/** Texte clair canonique d'un message (≤ 4 Kio). */
export function payloadPlaintext(p: TranscriptPayload): string {
    const obj: JsonObject = { v: 1, text: p.text, lang: p.lang, startMs: p.startMs, endMs: p.endMs };
    if (p.gap) obj.gap = true;
    if (p.engine) obj.engine = p.engine.slice(0, 60);
    const out = jcs(obj);
    if (enc.encode(out).length > MAX_TRANSCRIPT_PLAINTEXT_BYTES) throw new TranscriptCryptoError('too_large');
    return out;
}

/** Chiffre un message. `iv` n'est fourni que par les vecteurs de test. */
export async function encryptTranscriptMessage(key: CryptoKey, meta: TranscriptMessageMeta, payload: TranscriptPayload, iv?: Uint8Array): Promise<string> {
    const plain = enc.encode(payloadPlaintext(payload));
    const nonce = iv ?? crypto.getRandomValues(new Uint8Array(12));
    if (nonce.length !== 12) throw new TranscriptCryptoError('bad_format');
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce as BufferSource, additionalData: enc.encode(transcriptAad(meta)), tagLength: 128 },
        key,
        plain,
    ));
    const out = new Uint8Array(12 + ct.length);
    out.set(nonce, 0);
    out.set(ct, 12);
    return `gcm1:${toBase64(out)}`;
}

/** Déchiffre un message ; lève si l'AAD (donc le contexte, l'orateur, la séquence, la version) ne correspond pas. */
export async function decryptTranscriptMessage(key: CryptoKey, meta: TranscriptMessageMeta, wire: string): Promise<TranscriptPayload> {
    if (typeof wire !== 'string' || !wire.startsWith('gcm1:') || wire.length > MAX_TRANSCRIPT_WIRE_CHARS * 2) throw new TranscriptCryptoError('bad_format');
    const raw = fromBase64(wire.slice(5));
    if (raw.length < 12 + 16) throw new TranscriptCryptoError('bad_format');
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: raw.slice(0, 12) as BufferSource, additionalData: enc.encode(transcriptAad(meta)), tagLength: 128 },
        key,
        raw.slice(12) as BufferSource,
    );
    return parsePayload(dec.decode(plain));
}

function parsePayload(text: string): TranscriptPayload {
    let v: unknown;
    try { v = JSON.parse(text); } catch { throw new TranscriptCryptoError('bad_payload'); }
    if (typeof v !== 'object' || v === null) throw new TranscriptCryptoError('bad_payload');
    const o = v as Record<string, unknown>;
    if (o.v !== 1 || typeof o.text !== 'string' || typeof o.lang !== 'string'
        || !Number.isSafeInteger(o.startMs) || !Number.isSafeInteger(o.endMs)) throw new TranscriptCryptoError('bad_payload');
    const out: TranscriptPayload = { v: 1, text: o.text, lang: o.lang, startMs: o.startMs as number, endMs: o.endMs as number };
    if (o.gap === true) out.gap = true;
    if (typeof o.engine === 'string') out.engine = o.engine.slice(0, 60);
    return out;
}
