import { describe, expect, test } from 'bun:test';
import { AI_FETCH_MAX_RETRIES, aiFetch, retryAfterSeconds } from './aiFetch';

const res = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers });

describe('aiFetch : un 429 de Synco AI attend puis réessaie', () => {
    test('délai lu dans Retry-After (secondes ou date) puis RateLimit-Reset, 5 s sinon', () => {
        expect(retryAfterSeconds(new Headers({ 'Retry-After': '3' }))).toBe(3);
        expect(retryAfterSeconds(new Headers({ 'Retry-After': new Date(10_000).toUTCString() }), 0)).toBe(10);
        expect(retryAfterSeconds(new Headers({ 'RateLimit-Reset': '0' }))).toBe(1);
        expect(retryAfterSeconds(new Headers())).toBe(5);
    });

    test('réessaie après le délai, jamais le décompte global', async () => {
        const seen: unknown[] = [];
        const queue = [res(429, { 'Retry-After': '0' }), res(200)];
        const r = await aiFetch('/api/orgs/o/ai/proxy', { method: 'POST' }, { fetch: async (_u, init) => { seen.push(init); return queue.shift()!; } });
        expect(r.status).toBe(200);
        expect(seen).toHaveLength(2);
        expect(seen.every(i => (i as { localRateLimit?: boolean }).localRateLimit === true)).toBe(true);
    });

    test('abandonne après le nombre d\'essais, ou si l\'attente demandée est trop longue', async () => {
        let n = 0;
        const always = await aiFetch('/x', {}, { fetch: async () => { n++; return res(429, { 'Retry-After': '0' }); } });
        expect(always.status).toBe(429);
        expect(n).toBe(AI_FETCH_MAX_RETRIES + 1);
        n = 0;
        const long = await aiFetch('/x', {}, { fetch: async () => { n++; return res(429, { 'Retry-After': '600' }); } });
        expect(long.status).toBe(429);
        expect(n).toBe(1);
    });

    test('l\'attente s\'interrompt quand l\'utilisateur arrête', async () => {
        const ctrl = new AbortController();
        const p = aiFetch('/x', { signal: ctrl.signal }, { fetch: async () => res(429, { 'Retry-After': '30' }) });
        ctrl.abort();
        await expect(p).rejects.toThrow();
    });
});
