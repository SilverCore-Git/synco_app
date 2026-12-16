import { describe, expect, test } from 'bun:test';
import type { ApiPort } from '@/services/aiRuntime/ports';
import { fetchProviderAccount, isAccountProvider, monthLabel, rateLimitLabel } from './aiProviderAccount';

const api = (status: number, body: unknown, calls: unknown[] = []): ApiPort => ({
    request: async (method, path) => {
        calls.push({ method, path });
        return { status, body };
    },
}) as ApiPort;

describe('compte des fournisseurs IA', () => {
    test('fournisseurs appelés par le serveur seulement', () => {
        expect(['openai', 'mistral', 'gemini', 'anthropic'].every(isAccountProvider)).toBe(true);
        expect(['local', 'custom', 'gateway'].some(isAccountProvider)).toBe(false);
    });

    test('lecture stricte : mois, limites valides seulement', async () => {
        const calls: unknown[] = [];
        const r = await fetchProviderAccount(api(200, {
            usage: [{ month: '2026-12', requests: 3, inputTokens: 1500, outputTokens: 300, reasoningTokens: 50 }, { month: 'x' }],
            rateLimits: { observedAt: '2026-12-15T10:00:00.000Z', limits: [
                { unit: 'requests', window: 'minute', limit: 50, remaining: 49, resetsAt: '2026-12-15T10:01:00.000Z' },
                { unit: 'dollars', window: 'minute', limit: 1, remaining: 1 },
                { unit: 'tokens', window: 'month', limit: 10, remaining: -1 },
            ] },
            rateLimitsUnsupported: false,
        }, calls), 'o1', 'anthropic');
        expect(r).toEqual({
            usage: [{ month: '2026-12', requests: 3, inputTokens: 1500, outputTokens: 300, reasoningTokens: 50 }],
            rateLimits: { observedAt: '2026-12-15T10:00:00.000Z', limits: [{ unit: 'requests', window: 'minute', limit: 50, remaining: 49, resetsAt: '2026-12-15T10:01:00.000Z' }] },
            rateLimitsUnsupported: false,
        });
        expect(calls).toEqual([{ method: 'GET', path: '/api/orgs/o1/ai/provider-account?provider=anthropic' }]);
    });

    test('Gemini sans limites ; refus levé', async () => {
        expect(await fetchProviderAccount(api(200, { usage: [], rateLimits: null, rateLimitsUnsupported: true }), 'o1', 'gemini'))
            .toEqual({ usage: [], rateLimits: null, rateLimitsUnsupported: true });
        await expect(fetchProviderAccount(api(403, { error: 'forbidden' }), 'o1', 'openai')).rejects.toThrow();
    });

    test('libellés', () => {
        expect(rateLimitLabel({ unit: 'input_tokens', window: 'minute' })).toBe("Jetons d'entrée par minute");
        expect(rateLimitLabel({ unit: 'tokens', window: 'month' })).toBe('Jetons par mois');
        expect(rateLimitLabel({ unit: 'requests', window: null })).toBe('Requêtes');
        expect(monthLabel('2026-12')).toBe('décembre 2026');
    });
});
