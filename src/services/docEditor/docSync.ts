/**
 * Parties pures de la collaboration sur un document Markdown (useDocSession.ts), testables sans socket.
 *
 * Messages (chiffrés par boardCrypto.ts, relayés par le salon `board:<fileId>` de synco_api) :
 *   op        mise à jour Yjs, en un message `{ u, l }` ou en morceaux `{ x, part, parts, data, l }` ;
 *             ou annonce d'enregistrement `{ saved }` ;
 *   snapshot  état complet adressé à un arrivant, en morceaux `{ x, part, parts, data, l, toSocket }` ;
 *   pointer   présence (curseur, sélection) au format awareness de y-protocols, `{ a }`.
 * `l` (lignée) est l'identifiant Yjs du document initial dont descend l'état (docSeed.ts) : deux états de
 * lignées différentes ne se fusionnent pas (le texte serait dupliqué).
 */

/** Données base64 par message (le relais accepte ~190 Kio chiffrés ; marge pour le JSON et le chiffrement). */
export const MAX_PART_CHARS = 96_000;
/** État complet le plus gros accepté : 400 morceaux, ~28 Mo de mise à jour Yjs. */
export const MAX_PARTS = 400;
const MAX_PENDING_TRANSFERS = 32;
const TRANSFER_TTL_MS = 60_000;

export interface Part { x: string; part: number; parts: number; data: string }

/** Découpe une chaîne en morceaux d'au plus `max` caractères (au moins un). */
export function splitParts(data: string, max = MAX_PART_CHARS): string[] {
    const parts = Math.max(1, Math.ceil(data.length / max));
    return Array.from({ length: parts }, (_, i) => data.slice(i * max, (i + 1) * max));
}

/** Réassemblage des morceaux par flux (expéditeur, instance, transfert), borné en nombre, taille et durée. */
export class PartAssembler {
    private readonly pending = new Map<string, { parts: (string | undefined)[]; received: number; startedAt: number }>();

    private readonly now: () => number;

    constructor(now: () => number = Date.now) {
        this.now = now;
    }

    /** Rend la chaîne complète au dernier morceau, sinon `null` (morceau invalide, doublon ou incomplet). */
    add(stream: string, p: unknown): string | null {
        if (!isPart(p)) return null;
        const t0 = this.now();
        for (const [k, t] of this.pending) if (t0 - t.startedAt > TRANSFER_TTL_MS) this.pending.delete(k);
        const key = `${stream}/${p.x}`;
        let t = this.pending.get(key);
        if (!t) {
            if (this.pending.size >= MAX_PENDING_TRANSFERS) return null;
            t = { parts: new Array(p.parts).fill(undefined), received: 0, startedAt: t0 };
            this.pending.set(key, t);
        }
        if (t.parts.length !== p.parts || t.parts[p.part] !== undefined) return null;
        t.parts[p.part] = p.data;
        t.received += 1;
        if (t.received < t.parts.length) return null;
        this.pending.delete(key);
        return t.parts.join('');
    }

    clear(): void { this.pending.clear(); }
}

function isPart(p: unknown): p is Part {
    if (typeof p !== 'object' || p === null) return false;
    const { x, part, parts, data } = p as Record<string, unknown>;
    return typeof x === 'string' && x.length > 0 && x.length <= 64
        && Number.isInteger(parts) && (parts as number) >= 1 && (parts as number) <= MAX_PARTS
        && Number.isInteger(part) && (part as number) >= 0 && (part as number) < (parts as number)
        && typeof data === 'string' && data.length <= MAX_PART_CHARS;
}

/** Lignée valide : identifiant de client Yjs (entier non signé de 32 bits). */
export const isLineage = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 0xffffffff;

// ── Présence (awareness) ─────────────────────────────────────────────────────
// Format y-protocols : varUint(n), puis n × [varUint(clientID), varUint(clock), varString(JSON de l'état)].

function readVarUint(buf: Uint8Array, pos: { i: number }): number {
    let num = 0;
    let mult = 1;
    for (let n = 0; n < 8; n++) {
        if (pos.i >= buf.length) throw new Error('eof');
        const b = buf[pos.i++]!;
        num += (b & 0x7f) * mult;
        if (b < 0x80) return num;
        mult *= 128;
    }
    throw new Error('varuint');
}

function writeVarUint(out: number[], num: number): void {
    while (num > 0x7f) {
        out.push(0x80 | (num % 128));
        num = Math.floor(num / 128);
    }
    out.push(num);
}

export interface AwarenessEntry { clientId: number; clock: number; state: Record<string, unknown> | null }

export function decodeAwareness(update: Uint8Array): AwarenessEntry[] {
    const pos = { i: 0 };
    const n = readVarUint(update, pos);
    if (n > 16) throw new Error('count');
    const out: AwarenessEntry[] = [];
    const dec = new TextDecoder('utf-8', { fatal: true });
    for (let k = 0; k < n; k++) {
        const clientId = readVarUint(update, pos);
        const clock = readVarUint(update, pos);
        const len = readVarUint(update, pos);
        if (pos.i + len > update.length) throw new Error('eof');
        const state = JSON.parse(dec.decode(update.subarray(pos.i, pos.i + len))) as unknown;
        pos.i += len;
        out.push({ clientId, clock, state: typeof state === 'object' && state !== null && !Array.isArray(state) ? state as Record<string, unknown> : null });
    }
    if (pos.i !== update.length) throw new Error('trailing');
    return out;
}

export function encodeAwareness(entries: AwarenessEntry[]): Uint8Array {
    const out: number[] = [];
    const enc = new TextEncoder();
    writeVarUint(out, entries.length);
    for (const e of entries) {
        writeVarUint(out, e.clientId);
        writeVarUint(out, e.clock);
        const json = enc.encode(JSON.stringify(e.state));
        writeVarUint(out, json.length);
        for (const b of json) out.push(b);
    }
    return Uint8Array.from(out);
}

const isPlainRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Position relative Yjs telle que sérialisée par y-tiptap (`Y.relativePositionToJSON`). */
function isRelativePosition(v: unknown): boolean {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
    const r = v as Record<string, unknown>;
    const isId = (id: unknown) => id === null || id === undefined
        || (typeof id === 'object' && Number.isInteger((id as Record<string, unknown>).client) && Number.isInteger((id as Record<string, unknown>).clock));
    return isId(r.type) && isId(r.item) && (r.tname === undefined || r.tname === null || typeof r.tname === 'string')
        && (r.assoc === undefined || Number.isInteger(r.assoc));
}

/**
 * Présence reçue d'un pair, avant de l'appliquer : seuls les identifiants Yjs que cette socket a été la première
 * à annoncer sont acceptés (un pair ne peut pas déplacer le curseur d'un autre), l'état est réduit au curseur, et
 * le nom et la couleur viennent de l'expéditeur authentifié par le serveur, jamais du message.
 * Rend la mise à jour à appliquer (ou `null`) et les identifiants nouvellement attribués à la socket.
 * `presence` (éditeurs ooxml) ajoute le champ `presence` que leur session attend : la charge du message passée
 * au validateur de l'éditeur (sélection d'un classeur…), puis l'identité de l'expéditeur, horodatée à la
 * réception, qui l'emporte toujours.
 */
export function sanitizeAwareness(
    update: Uint8Array,
    sender: { socketId: string; user: { name: string; color: string; id?: string } },
    claims: Map<number, string>,
    ownClientId: number,
    maxPerSocket = 4,
    presence?: (raw: Record<string, unknown>) => object,
): { update: Uint8Array | null; claimed: number[] } {
    let entries: AwarenessEntry[];
    try {
        entries = decodeAwareness(update);
    } catch {
        return { update: null, claimed: [] };
    }
    const mine = [...claims.values()].filter((s) => s === sender.socketId).length;
    let budget = maxPerSocket - mine;
    const claimed: number[] = [];
    const kept: AwarenessEntry[] = [];
    for (const e of entries) {
        if (e.clientId === ownClientId) continue;
        const owner = claims.get(e.clientId);
        if (owner && owner !== sender.socketId) continue;
        if (!owner) {
            if (budget <= 0) continue;
            budget -= 1;
            claims.set(e.clientId, sender.socketId);
            claimed.push(e.clientId);
        }
        if (e.state === null) {
            kept.push(e);
            continue;
        }
        const c = e.state.cursor as Record<string, unknown> | null | undefined;
        const cursor = c && isRelativePosition(c.anchor) && isRelativePosition(c.head) ? { anchor: c.anchor, head: c.head } : null;
        const state: Record<string, unknown> = { user: { ...sender.user }, cursor };
        if (presence) {
            const p = e.state.presence;
            let payload: object = {};
            try { payload = presence(isPlainRecord(p) ? p : {}); } catch { payload = {}; }
            state.presence = { ...payload, userName: sender.user.name, userColor: sender.user.color, lastUpdated: new Date().toISOString() };
        }
        kept.push({ ...e, state });
    }
    return { update: kept.length ? encodeAwareness(kept) : null, claimed };
}
