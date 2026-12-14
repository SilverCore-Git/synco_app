import { describe, expect, test } from 'bun:test';
import type { ApiPort } from '@/services/aiRuntime/ports';
import { readOrgWebSearch, testWebSearchKey, webSearchPayload } from './orgWebSearch';

const api = (status: number, calls: unknown[] = []): ApiPort => ({
    request: async (method, path, body) => {
        calls.push({ method, path, body });
        return { status, body: {} };
    },
}) as ApiPort;

describe('service de recherche web de l\'org', () => {
    test('lecture tolérante : service connu seulement, SearXNG compris comme absent', () => {
        expect(readOrgWebSearch({ webSearch: { provider: 'brave', hasApiKey: true } })).toEqual({ provider: 'brave', hasApiKey: true });
        expect(readOrgWebSearch({ webSearch: { provider: 'searxng' } })).toBeNull();
        expect(readOrgWebSearch({})).toBeNull();
        expect(readOrgWebSearch(undefined)).toBeNull();
    });

    test('envoi : null pour le service de Synco, clé seulement si collée', () => {
        expect(webSearchPayload(null, 'k')).toBeNull();
        expect(webSearchPayload('linkup', '  ')).toEqual({ provider: 'linkup' });
        expect(webSearchPayload('linkup', ' lk ')).toEqual({ provider: 'linkup', apiKey: 'lk' });
    });

    test('test de clé : route de l\'org, clé collée ou enregistrée, codes traduits', async () => {
        const calls: unknown[] = [];
        expect(await testWebSearchKey(api(200, calls), 'o1', 'brave', ' bk ')).toEqual({ ok: true, code: 'ok' });
        expect(await testWebSearchKey(api(200, calls), 'o1', 'brave')).toEqual({ ok: true, code: 'ok' });
        expect(calls).toEqual([
            { method: 'POST', path: '/api/orgs/o1/ai/web/test-provider', body: { provider: 'brave', apiKey: 'bk' } },
            { method: 'POST', path: '/api/orgs/o1/ai/web/test-provider', body: { provider: 'brave' } },
        ]);
        expect((await testWebSearchKey(api(429), 'o1', 'brave', 'k')).code).toBe('rate_limited');
        expect((await testWebSearchKey(api(504), 'o1', 'brave', 'k')).code).toBe('unreachable');
        expect((await testWebSearchKey(api(400), 'o1', 'brave', 'k')).code).toBe('invalid_key');
        expect((await testWebSearchKey(api(502), 'o1', 'brave', 'k')).code).toBe('provider_error');
    });
});
