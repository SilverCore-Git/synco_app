/**
 * Parties pures de la collaboration sur un PDF (usePdfSession.ts), testables sans socket ni moteur.
 *
 * Messages (chiffrés par boardCrypto.ts, relayés par le salon `board:<fileId>` de synco_api, comme le .md) :
 *   op        enregistrements EmbedPDF d'une modification (`SyncChange`), en un message `{ c, b }` ou en
 *             morceaux `{ x, part, parts, data, b }` ; ou annonce d'enregistrement `{ saved }` ;
 *   snapshot  état adressé à un arrivant, en morceaux `{ x, part, parts, data, b, toSocket }` : le PDF de
 *             départ de la session (base) et l'état complet des annotations par-dessus ;
 *   pointer   curseur `{ cur: { pg, x, y } | null }` (page, position relative 0–1 dans la page).
 * `b` est l'empreinte SHA-256 du PDF de départ : les enregistrements EmbedPDF ne valent que sur ces octets
 * exacts, deux participants de bases différentes ne s'échangent rien (le second recharge).
 */
import { fromBase64, toBase64 } from '@/services/whiteboard/boardCrypto';

// ── Encodage des enregistrements ─────────────────────────────────────────────
// Les octets à côté des enregistrements (dessin d'un tampon, image) sont des Uint8Array : base64 en JSON.

type Resources = Readonly<Record<string, Uint8Array>>;
interface WithResources { readonly resources: Resources }

export function encodeSync<T extends WithResources>(value: T): string {
    const resources: Record<string, string> = {};
    for (const [id, bytes] of Object.entries(value.resources)) resources[id] = toBase64(bytes);
    return JSON.stringify({ ...value, resources });
}

/** `null` si ce n'est pas un objet `{ format, records[], resources{} }` lisible. */
export function decodeSync<T extends WithResources>(text: string): T | null {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return null; }
    if (!isRecord(raw) || !Array.isArray(raw.records) || !isRecord(raw.resources) || !isRecord(raw.base)) return null;
    const resources: Record<string, Uint8Array> = {};
    for (const [id, data] of Object.entries(raw.resources)) {
        if (typeof data !== 'string') return null;
        try { resources[id] = fromBase64(data); } catch { return null; }
    }
    return { ...raw, resources } as unknown as T;
}

/** Empreinte hexadécimale SHA-256 d'un PDF : identifie la base d'une session. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
    return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const isBaseId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

// ── État pour un arrivant ────────────────────────────────────────────────────

/** Ce que reçoit un arrivant : le PDF de départ (base64) et l'état des annotations (encodeSync). */
export interface PdfSnapshotPayload { pdf: string; state: string }

export function encodeSnapshot(pdf: Uint8Array, state: string): string {
    return JSON.stringify({ pdf: toBase64(pdf), state } satisfies PdfSnapshotPayload);
}

export function decodeSnapshot(text: string): { pdf: Uint8Array; state: string } | null {
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return null; }
    if (!isRecord(raw) || typeof raw.pdf !== 'string' || typeof raw.state !== 'string') return null;
    try { return { pdf: fromBase64(raw.pdf), state: raw.state }; } catch { return null; }
}

// ── Droits ───────────────────────────────────────────────────────────────────

/**
 * Droits d'un écrivain présent quand on applique ses enregistrements : comme pour le .md, quiconque peut
 * modifier le fichier modifie toutes ses annotations. Le relais dit qui écrit (`canWrite` du pair) ;
 * l'identité vient de l'enveloppe chiffrée, jamais des enregistrements.
 */
export const PEER_WRITE_SCOPE: readonly string[] = ['doc.annotate.read', 'doc.annotate.modify', 'annotations:*:all'];

/** Préfixe des noms d'annotations créés par un auteur (le même à l'ouverture et à la réception). */
export const namePrefixOf = (userId: string): string => `${userId}:`;

// ── Curseurs ─────────────────────────────────────────────────────────────────

export interface PdfCursor { pg: number; x: number; y: number }

/** Curseur reçu, borné ; `null` pour « hors des pages », `undefined` si le message est invalide. */
export function readCursor(v: unknown): PdfCursor | null | undefined {
    if (v === null) return null;
    if (!isRecord(v)) return undefined;
    const { pg, x, y } = v;
    if (!Number.isInteger(pg) || (pg as number) < 0 || (pg as number) > 100_000) return undefined;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    return { pg: pg as number, x: clamp01(x), y: clamp01(y) };
}

/** Position arrondie (1/10 000 de page) : messages courts, rien de plus précis que l'écran. */
export const roundCursor = (c: PdfCursor): PdfCursor => ({ pg: c.pg, x: Math.round(c.x * 1e4) / 1e4, y: Math.round(c.y * 1e4) / 1e4 });

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
