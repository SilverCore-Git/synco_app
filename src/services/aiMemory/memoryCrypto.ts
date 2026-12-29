/**
 * Cryptographie de la mémoire de l'agent (synco_ai_runtime/docs/plan/15 §4.4, vecteurs `memory-envelope.json`).
 * Fonctions pures : aucune lecture d'état global, aucune requête. Tout ce qui est secret passe en paramètre.
 *
 * ENVELOPPE de `MK` (AES-256, une par (userId, orgId), version `mkVersion` >= 1) :
 * - contexte FC4 `aimem:<orgId>:<userId>` ; engagement `b64(SHA-256("synco-key-commit-v1|" ctx "|" version "|" ‖ MK))` ;
 * - octets signés `synco-key-envelope-v1|<ctx>|<version>|<engagement>` (clé d'identité de l'utilisateur : ECDSA P-256 P1363, ou ML-DSA-87 en v5) ;
 * - `MK` scellée pour la clé publique d'identité de l'utilisateur lui-même (RSA-OAEP-SHA256, ou `pq1` en v5).
 * - À l'ouverture : l'engagement est RECALCULÉ sur le contexte ATTENDU (org courante, utilisateur courant, version servie)
 *   et la signature doit être valide pour la clé de signature de SOI (`trusted` : ni historique d'un autre, ni TOFU).
 *   Pas d'ancien format : aucune enveloppe absente ou partielle n'est tolérée.
 *
 * SOUVENIR : champ `gcm1` (03 §6.3) sous `MK`, `gcm1:` + b64(iv(12) ‖ AES-256-GCM(MK, iv, JCS(clair), aad) ‖ tag(16)),
 * AAD (UTF-8) = `aimem:<orgId>:<userId>:<entryId>:memory` ; clair = JCS `{ v: 1, text, category?, source? }`.
 * L'`entryId` (UUID v4 tiré par l'appareil) entre dans l'AAD : un souvenir déplacé (autre ligne, autre utilisateur,
 * autre org, autre champ) ou chiffré sous une autre `MK` ne se déchiffre pas.
 */
import { jcs, type JsonObject } from '@/assets/utils/aiActionPlan';
import { signKeyEnvelope, envelopeSignedBy } from '@/assets/utils/keyEnvelope';
import { keyCommitment, type KeyContext } from '@/assets/utils/keyPinning';
import { wrapAiSessionKeyForMember } from '@/assets/utils/crypto';
import type { IdentitySigner } from '@/assets/utils/identitySigner';

export const MEMORY_TEXT_MAX = 500;
export const MEMORY_MAX_ENTRIES = 100;
export const MEMORY_CATEGORIES = ['preference', 'context', 'fact'] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export interface MemoryPlain {
    text: string;
    category?: MemoryCategory;
    /** Conversation d'origine (`propose_memory`). */
    source?: { sessionId: string };
}

/** `stale-key` : enveloppe d'une version inférieure au plancher de l'appareil (rejeu d'une `MK` effacée). */
export type MemoryCryptoReason = 'commitment-mismatch' | 'bad-signature' | 'bad-key' | 'decrypt-failed' | 'format' | 'stale-key';

export class MemoryCryptoError extends Error {
    readonly reason: MemoryCryptoReason;
    constructor(reason: MemoryCryptoReason) {
        super('La mémoire de l\'agent n\'a pas pu être vérifiée ou lue.');
        this.name = 'MemoryCryptoError';
        this.reason = reason;
    }
}

const enc = new TextEncoder();
const b64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const memoryContext = (orgId: string, userId: string): KeyContext => `aimem:${orgId}:${userId}`;
export const memoryAad = (orgId: string, userId: string, entryId: string): string => `${memoryContext(orgId, userId)}:${entryId}:memory`;

export const newMemoryKeyBytes = (): Uint8Array => crypto.getRandomValues(new Uint8Array(32));

export const importMemoryKey = (raw: ArrayBuffer | Uint8Array): Promise<CryptoKey> => {
    if (raw.byteLength !== 32) throw new MemoryCryptoError('bad-key');
    return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};

export interface MemoryEnvelope {
    mkVersion: number;
    encryptedKey: string;
    commitment: string;
    signature: string;
}

/**
 * Copie de `raw` passée à `use`, mise à zéro dès que `use` a fini (succès ou échec) : aucune copie de `MK` ne traîne
 * dans le tas après usage. L'appelant reste chargé de mettre `raw` lui-même à zéro.
 */
export async function withKeyCopy<T>(raw: Uint8Array, use: (copy: ArrayBuffer) => Promise<T>): Promise<T> {
    const copy = raw.slice();
    try {
        return await use(copy.buffer);
    } finally {
        copy.fill(0);
    }
}

/** Opérations du scellé, injectables pour les tests (vérification de la mise à zéro des copies). */
export interface SealOps {
    sign: typeof signKeyEnvelope;
    wrap: typeof wrapAiSessionKeyForMember;
}
const defaultSealOps: SealOps = { sign: signKeyEnvelope, wrap: wrapAiSessionKeyForMember };

/** Scelle `MK` pour soi et signe l'enveloppe (contexte lié à l'org et à l'utilisateur). Copies de `MK` mises à zéro. */
export async function sealMemoryKey(input: {
    raw: Uint8Array;
    orgId: string;
    userId: string;
    mkVersion: number;
    ownPublicKey: string | object;
    signKey: CryptoKey | IdentitySigner;
}, ops: SealOps = defaultSealOps): Promise<MemoryEnvelope> {
    const { raw, orgId, userId, mkVersion } = input;
    if (raw.length !== 32 || !Number.isSafeInteger(mkVersion) || mkVersion < 1) throw new MemoryCryptoError('bad-key');
    const { commitment, signature } = await withKeyCopy(raw, copy => ops.sign(copy, memoryContext(orgId, userId), mkVersion, input.signKey));
    const encryptedKey = await withKeyCopy(raw, copy => ops.wrap(copy, input.ownPublicKey, { ctx: memoryContext(orgId, userId), version: mkVersion }));
    return { mkVersion, encryptedKey, commitment, signature };
}

/** Engagement recalculé sur `ctx` (celui que l'APPAREIL attend) : org, utilisateur, version ou `MK` différents = `commitment-mismatch`. */
export async function assertMemoryCommitment(
    raw: ArrayBuffer | Uint8Array,
    env: { ctx: KeyContext; version: number; commitment: string },
): Promise<void> {
    const commitment = raw instanceof Uint8Array
        ? await withKeyCopy(raw, copy => keyCommitment(copy, env.ctx, env.version))
        : await keyCommitment(raw, env.ctx, env.version);
    if (commitment !== env.commitment) throw new MemoryCryptoError('commitment-mismatch');
}

/** Contrôle complet d'une enveloppe : engagement d'abord (ordre des vecteurs), puis signature par `signKeyJwk`. */
export async function verifyMemoryEnvelope(
    raw: ArrayBuffer | Uint8Array,
    env: { ctx: KeyContext; version: number; commitment: string; signature: string },
    signKeyJwk: string | object,
): Promise<void> {
    await assertMemoryCommitment(raw, env);
    let ok = false;
    try {
        ok = await envelopeSignedBy(env, signKeyJwk);
    } catch {
        ok = false;
    }
    if (!ok) throw new MemoryCryptoError('bad-signature');
}

// --- souvenirs ---------------------------------------------------------------------------------------------------

/** JCS du clair `{ v: 1, text, category?, source? }` : seuls ces champs sortent, quelle que soit l'entrée. */
export function canonicalMemoryPlain(plain: MemoryPlain): string {
    const o: JsonObject = { v: 1, text: plain.text };
    if (plain.category) o.category = plain.category;
    if (plain.source) o.source = { sessionId: plain.source.sessionId };
    return jcs(o);
}

/** Texte accepté : 1 à 500 caractères après rognage ; renvoie le texte rogné ou `null`. */
export function cleanMemoryText(text: unknown): string | null {
    if (typeof text !== 'string') return null;
    const t = text.trim();
    return t.length >= 1 && [...t].length <= MEMORY_TEXT_MAX ? t : null;
}

const isCategory = (v: unknown): v is MemoryCategory => typeof v === 'string' && (MEMORY_CATEGORIES as readonly string[]).includes(v);

/** Lecture stricte du clair déchiffré : forme inconnue ou texte hors borne = refus (`format`). */
export function parseMemoryPlain(json: string): MemoryPlain {
    let v: unknown;
    try {
        v = JSON.parse(json);
    } catch {
        throw new MemoryCryptoError('format');
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new MemoryCryptoError('format');
    const o = v as Record<string, unknown>;
    const text = cleanMemoryText(o.text);
    if (o.v !== 1 || text === null) throw new MemoryCryptoError('format');
    if (o.category !== undefined && !isCategory(o.category)) throw new MemoryCryptoError('format');
    const out: MemoryPlain = { text };
    if (o.category !== undefined) out.category = o.category as MemoryCategory;
    if (o.source !== undefined) {
        const s = o.source as Record<string, unknown> | null;
        if (!s || typeof s !== 'object' || typeof s.sessionId !== 'string' || s.sessionId.length === 0 || s.sessionId.length > 200) throw new MemoryCryptoError('format');
        out.source = { sessionId: s.sessionId };
    }
    return out;
}

/** `iv` n'est fourni que par les tests (vecteurs) : en usage, un IV aléatoire neuf à chaque chiffrement. */
export async function encryptMemoryEntry(
    mk: CryptoKey,
    ids: { orgId: string; userId: string; entryId: string },
    plain: MemoryPlain,
    iv: Uint8Array = crypto.getRandomValues(new Uint8Array(12)),
): Promise<{ content: string; length: number }> {
    const clear = enc.encode(canonicalMemoryPlain(plain));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource, additionalData: enc.encode(memoryAad(ids.orgId, ids.userId, ids.entryId)) as BufferSource, tagLength: 128 },
        mk,
        clear as BufferSource,
    ));
    const all = new Uint8Array(iv.length + ct.length);
    all.set(iv, 0);
    all.set(ct, iv.length);
    return { content: `gcm1:${b64(all)}`, length: clear.length };
}

export async function decryptMemoryEntry(
    mk: CryptoKey,
    ids: { orgId: string; userId: string; entryId: string },
    value: string,
): Promise<MemoryPlain> {
    if (!value.startsWith('gcm1:')) throw new MemoryCryptoError('format');
    let clear: string;
    try {
        const raw = unb64(value.slice(5));
        if (raw.length < 12 + 16) throw new Error('court');
        const pt = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: raw.slice(0, 12) as BufferSource, additionalData: enc.encode(memoryAad(ids.orgId, ids.userId, ids.entryId)) as BufferSource, tagLength: 128 },
            mk,
            raw.slice(12) as BufferSource,
        );
        clear = new TextDecoder('utf-8', { fatal: true }).decode(pt);
    } catch {
        throw new MemoryCryptoError('decrypt-failed');
    }
    return parseMemoryPlain(clear);
}
