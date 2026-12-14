import { describe, expect, test } from 'bun:test';
import type { ApiPort } from '@/services/aiRuntime/ports';
import { accountErrorMessage, fetchWebSearchStatus, readOrgWebSearch, testWebSearchKey, webSearchPayload } from './orgWebSearch';

const api = (status: number, calls: unknown[] = [], resBody: unknown = {}): ApiPort => ({
    request: async (method, path, body) => {
        calls.push({ method, path, body });
        return { status, body: resBody };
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

    test('état du compte : lecture stricte, actualisation, refus levé', async () => {
        const calls: unknown[] = [];
        const body = {
            provider: 'brave', checkedAt: '2026-12-14T10:00:00.000Z',
            account: { kind: 'monthly_quota', limit: 2000, remaining: 1812, resetsAt: '2026-12-15T10:00:00.000Z', observedAt: '2026-12-14T09:58:00.000Z' },
            synco: { searches: 12, searchLimit: 600, fetches: 3, fetchLimit: 2000, resetsAt: null },
        };
        const st = await fetchWebSearchStatus(api(200, calls, body), 'o1', true);
        expect(st).toEqual(body as never);
        expect(calls).toEqual([{ method: 'GET', path: '/api/orgs/o1/ai/web/provider-status?refresh=1', body: undefined }]);
        const odd = await fetchWebSearchStatus(api(200, [], { provider: 'searxng', account: { kind: 'credits', balance: 'x' }, error: 'boom', synco: {} }), 'o1');
        expect(odd).toEqual({ provider: null, account: null, synco: { searches: 0, searchLimit: 0, fetches: 0, fetchLimit: 0, resetsAt: null } });
        await expect(fetchWebSearchStatus(api(403), 'o1')).rejects.toThrow();
    });

    test('messages des états absents : nom du service, jamais un code', () => {
        expect(accountErrorMessage('unsupported', 'mojeek')).toContain('Mojeek');
        expect(accountErrorMessage('scope_not_granted', 'staan')).toContain('console Staan');
        expect(accountErrorMessage('not_observed', 'brave')).toContain('Brave Search');
    });
});
