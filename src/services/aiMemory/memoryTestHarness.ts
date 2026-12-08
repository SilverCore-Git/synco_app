import type { HttpMethod, HttpResult } from '@/services/aiRuntime/ports';
import type { MemoryDeps } from './memoryService';

/** Banc de test de la mémoire (pas un test) : faux serveur aux règles de synco_api et appareil factice avec vraies clés. */
export interface Row { id: string; mkVersion: number; content: string; length: number; createdAt: string; updatedAt: string; expiresAt: string }

/** Faux serveur de la mémoire : mêmes règles que synco_api (version = compteur + 1, 409, politique). */
export class FakeApi {
    key: { mkVersion: number; encryptedKey: string; commitment: string; signature: string } | null = null;
    counter = 0;
    rows = new Map<string, Row>();
    allowed = true;
    /** Interrupteur du compte (PC160), côté API. */
    enabled = true;
    calls: string[] = [];
    served: ((env: NonNullable<FakeApi['key']>) => NonNullable<FakeApi['key']>) | null = null;
    async request(method: HttpMethod, path: string, body?: unknown): Promise<HttpResult> {
        const p = path.replace(/^\/api\/orgs\/[^/]+\/ai\/memory/, '') || '/';
        this.calls.push(`${method} ${p}`);
        const b = body as Record<string, unknown>;
        if (method === 'GET' && p === '/key') {
            if (this.key) return { status: 200, body: this.served ? this.served(this.key) : this.key };
            return { status: 404, body: { error: 'not_found', nextMkVersion: this.counter + 1 } };
        }
        if (method === 'GET' && p === '/settings') return { status: 200, body: { enabled: this.enabled } };
        if (method === 'PUT' && p === '/settings') { this.enabled = b.enabled === true; return { status: 200, body: { enabled: this.enabled } }; }
        if (method === 'POST' && p === '/key') {
            if (!this.allowed) return { status: 403, body: { error: 'feature_not_allowed' } };
            if (this.key) return { status: 409, body: { error: 'memory_key_exists' } };
            if (b.mkVersion !== this.counter + 1) return { status: 409, body: { error: 'memory_key_stale', nextMkVersion: this.counter + 1 } };
            this.key = b as never;
            this.counter = b.mkVersion as number;
            return { status: 201, body: { mkVersion: b.mkVersion } };
        }
        if (method === 'GET' && p.startsWith('/entries')) return { status: 200, body: { entries: [...this.rows.values()], next: null } };
        const m = /^\/entries\/([^/]+)(\/keep)?$/.exec(p);
        if (m && method === 'PUT') {
            if (!this.allowed) return { status: 403, body: { error: 'feature_not_allowed' } };
            if (!this.key || this.key.mkVersion !== b.mkVersion) return { status: 409, body: { error: 'memory_key_stale' } };
            const prev = this.rows.get(m[1]!);
            const now = new Date().toISOString();
            this.rows.set(m[1]!, { id: m[1]!, mkVersion: b.mkVersion as number, content: b.content as string, length: b.length as number, createdAt: prev?.createdAt ?? now, updatedAt: now, expiresAt: '2027-12-01T00:00:00.000Z' });
            return { status: prev ? 200 : 201, body: { expiresAt: '2027-12-01T00:00:00.000Z' } };
        }
        if (m && m[2] && method === 'POST') return this.rows.has(m[1]!) ? { status: 200, body: { expiresAt: '2028-01-01T00:00:00.000Z' } } : { status: 404, body: { error: 'not_found' } };
        if (m && method === 'DELETE') { this.rows.delete(m[1]!); return { status: 204, body: null }; }
        if (method === 'DELETE' && p === '/') { this.rows.clear(); this.key = null; return { status: 204, body: null }; }
        return { status: 500, body: null };
    }
}

export async function makeDeps(api: FakeApi, over: Partial<MemoryDeps> = {}) {
    const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pubSign = JSON.stringify(await crypto.subtle.exportKey('jwk', ec.publicKey));
    const store = new Map<string, unknown>();
    const pins = new Map<string, string>();
    const deps: MemoryDeps = {
        api,
        store: { get: async k => store.get(k), set: async (k, v) => void store.set(k, v) },
        userId: () => 'user-1',
        ownRsaPublicKey: async () => JSON.stringify(await crypto.subtle.exportKey('jwk', rsa.publicKey)),
        signKey: () => ec.privateKey,
        publicSignKey: () => pubSign,
        signTrust: { verify: async (_u, served, verify) => (served && (await verify(served)) ? 'trusted' : 'none') },
        unwrap: async s => crypto.subtle.decrypt({ name: 'RSA-OAEP' }, rsa.privateKey, Uint8Array.from(atob(s), c => c.charCodeAt(0))),
        pin: async (raw, ctx, version) => {
            const c = btoa(String.fromCharCode(...new Uint8Array(raw)));
            const slot = `${ctx}:${version}`;
            if (pins.has(slot) && pins.get(slot) !== c) throw Object.assign(new Error('changed'), { name: 'KeyChangedError' });
            pins.set(slot, c);
        },
        forgetPins: async ctx => { for (const k of [...pins.keys()]) if (k.startsWith(`${ctx}:`)) pins.delete(k); },
        ...over,
    };
    return { deps, store, pins };
}

