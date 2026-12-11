/**
 * Routes utilisateur de la mémoire (synco_api `src/routes/aiMemory.ts`, runtime docs/plan/07 §12), par le port `ApiPort` :
 * testable sans réseau. Aucun contenu de souvenir n'est journalisé ici ; l'UI ne lit que `code`.
 */
import type { ApiPort } from '@/services/aiRuntime/ports';
import type { MemoryEnvelope } from './memoryCrypto';

export class MemoryApiError extends Error {
    readonly code: string;
    readonly status: number;
    /** Version attendue au prochain `POST /key` (`409 memory_key_stale`, PC158). */
    readonly nextMkVersion?: number;
    constructor(code: string, status: number, nextMkVersion?: number) {
        super(code);
        this.name = 'MemoryApiError';
        this.code = code;
        this.status = status;
        if (nextMkVersion !== undefined) this.nextMkVersion = nextMkVersion;
    }
}

export interface RemoteEntry {
    id: string;
    mkVersion: number;
    content: string;
    length: number;
    createdAt: string;
    updatedAt: string;
    expiresAt: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const base = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/ai/memory`;
const versionIn = (body: unknown): number | undefined =>
    isObj(body) && typeof body.nextMkVersion === 'number' && Number.isSafeInteger(body.nextMkVersion) && body.nextMkVersion >= 1 ? body.nextMkVersion : undefined;
const fail = (status: number, body: unknown): never => {
    throw new MemoryApiError(isObj(body) && typeof body.error === 'string' ? body.error : 'request_failed', status, versionIn(body));
};

function readEnvelope(v: unknown): MemoryEnvelope {
    if (!isObj(v) || typeof v.mkVersion !== 'number' || !Number.isSafeInteger(v.mkVersion) || v.mkVersion < 1
        || typeof v.encryptedKey !== 'string' || typeof v.commitment !== 'string' || typeof v.signature !== 'string') {
        throw new MemoryApiError('bad_response', 502);
    }
    return { mkVersion: v.mkVersion, encryptedKey: v.encryptedKey, commitment: v.commitment, signature: v.signature };
}

function readEntry(v: unknown): RemoteEntry {
    if (!isObj(v) || typeof v.id !== 'string' || typeof v.mkVersion !== 'number' || typeof v.content !== 'string' || typeof v.length !== 'number'
        || typeof v.createdAt !== 'string' || typeof v.updatedAt !== 'string' || typeof v.expiresAt !== 'string') {
        throw new MemoryApiError('bad_response', 502);
    }
    return { id: v.id, mkVersion: v.mkVersion, content: v.content, length: v.length, createdAt: v.createdAt, updatedAt: v.updatedAt, expiresAt: v.expiresAt };
}

/**
 * Clé servie, ou aucune (404 : jamais de mémoire, « Tout effacer », départ de l'org) avec la version que l'API attend au
 * prochain dépôt (`nextMkVersion`, PC158 ; `null` d'une API qui ne la donne pas).
 */
export type KeyLookup = { env: MemoryEnvelope } | { env: null; nextMkVersion: number | null };

export async function apiGetKey(api: ApiPort, orgId: string): Promise<KeyLookup> {
    const r = await api.request('GET', `${base(orgId)}/key`);
    if (r.status === 404) return { env: null, nextMkVersion: versionIn(r.body) ?? null };
    if (r.status !== 200) fail(r.status, r.body);
    return { env: readEnvelope(r.body) };
}

/** Interrupteur « Utiliser ma mémoire » du COMPTE (PC160), stocké par l'API. */
export async function apiGetMemorySettings(api: ApiPort, orgId: string): Promise<{ enabled: boolean }> {
    const r = await api.request('GET', `${base(orgId)}/settings`);
    if (r.status !== 200 || !isObj(r.body) || typeof r.body.enabled !== 'boolean') return fail(r.status, r.body);
    return { enabled: r.body.enabled };
}

/** Éteint : l'API retire aussitôt l'entrée `memory` des délégations actives et refuse la lecture au runtime. */
export async function apiPutMemorySettings(api: ApiPort, orgId: string, enabled: boolean): Promise<{ enabled: boolean }> {
    const r = await api.request('PUT', `${base(orgId)}/settings`, { enabled });
    if (r.status !== 200 || !isObj(r.body) || typeof r.body.enabled !== 'boolean') return fail(r.status, r.body);
    return { enabled: r.body.enabled };
}

export async function apiPostKey(api: ApiPort, orgId: string, env: MemoryEnvelope): Promise<void> {
    const r = await api.request('POST', `${base(orgId)}/key`, env);
    if (r.status !== 201) fail(r.status, r.body);
}

/** Toutes les pages (100 au plus par page, 100 souvenirs au plus : deux pages tout au plus ; borne de sûreté à 5). */
export async function apiListEntries(api: ApiPort, orgId: string): Promise<RemoteEntry[]> {
    const out: RemoteEntry[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 5; page++) {
        const r = await api.request('GET', `${base(orgId)}/entries${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
        if (r.status !== 200 || !isObj(r.body) || !Array.isArray(r.body.entries)) return fail(r.status, r.body);
        out.push(...r.body.entries.map(readEntry));
        cursor = typeof r.body.next === 'string' ? r.body.next : null;
        if (!cursor) break;
    }
    return out;
}

export async function apiPutEntry(api: ApiPort, orgId: string, id: string, body: { mkVersion: number; content: string; length: number }): Promise<string> {
    const r = await api.request('PUT', `${base(orgId)}/entries/${encodeURIComponent(id)}`, body);
    if ((r.status !== 200 && r.status !== 201) || !isObj(r.body) || typeof r.body.expiresAt !== 'string') return fail(r.status, r.body);
    return r.body.expiresAt;
}

export async function apiKeepEntry(api: ApiPort, orgId: string, id: string): Promise<string> {
    const r = await api.request('POST', `${base(orgId)}/entries/${encodeURIComponent(id)}/keep`);
    if (r.status !== 200 || !isObj(r.body) || typeof r.body.expiresAt !== 'string') return fail(r.status, r.body);
    return r.body.expiresAt;
}

export async function apiDeleteEntry(api: ApiPort, orgId: string, id: string): Promise<void> {
    const r = await api.request('DELETE', `${base(orgId)}/entries/${encodeURIComponent(id)}`);
    if (r.status !== 204) fail(r.status, r.body);
}

/** « Tout effacer » : lignes, clé et entrées de délégation. */
export async function apiDeleteAll(api: ApiPort, orgId: string): Promise<void> {
    const r = await api.request('DELETE', `${base(orgId)}`);
    if (r.status !== 204) fail(r.status, r.body);
}
