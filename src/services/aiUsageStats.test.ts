import { describe, expect, test } from 'bun:test';
import { filterUsage, groupUsage, recordRuntimeTool, recordRuntimeUsage, resetUsageStats, subtaskUsage, summarizeUsage, tierUsage, tokenEvents, toolUsage, topConversations, usageEvents, type UsageEvent } from './aiUsageStats';

describe('usage runtime (PC79)', () => {
    test('enregistre sessionId et régime, une seule fois par message (trame rejouée)', () => {
        resetUsageStats();
        expect(recordRuntimeUsage('s1', { messageId: 'm1', promptTokens: 10, completionTokens: 5, totalTokens: 15 })).toBe(true);
        expect(recordRuntimeUsage('s1', { messageId: 'm1', totalTokens: 15 })).toBe(false);
        expect(recordRuntimeUsage('s2', { messageId: 'm1', totalTokens: 7 })).toBe(true);
        expect(usageEvents.value.map(e => [e.sessionId, e.regime, e.totalTokens])).toEqual([['s1', 'runtime', 15], ['s2', 'runtime', 7]]);
    });
    test('une trame sans tokens est ignorée', () => {
        resetUsageStats();
        expect(recordRuntimeUsage('s1', { messageId: 'm2' })).toBe(false);
    });
});

const ev = (o: Partial<UsageEvent>): UsageEvent => ({ t: 1_000_000, provider: 'x', model: 'm', promptTokens: 0, completionTokens: 0, reasoningTokens: 0, totalTokens: 0, ...o });

describe('agrégats des statistiques (tokens seulement)', () => {
    const old = ev({ totalTokens: 100, model: 'ancien' }); // ancien format : ni sessionId, ni regime, ni tool
    const rt = ev({ totalTokens: 50, regime: 'runtime', sessionId: 's1', messageId: 'm1' });
    const tool = ev({ regime: 'runtime', sessionId: 's1', tool: 'create_task', messageId: 'c1' });

    test('ancien format : compté comme appareil, sans conversation', () => {
        expect(filterUsage([old, rt], { days: 0, source: 'device' })).toEqual([old]);
        expect(filterUsage([old, rt], { days: 0, source: 'runtime' })).toEqual([rt]);
        const s = summarizeUsage([old]);
        expect(s).toEqual({ tokens: 100, requests: 1, conversations: { runtime: 0, device: 0, total: 0 }, toolCalls: 0 });
    });
    test('la période écarte les évènements trop vieux', () => {
        expect(filterUsage([old], { days: 7, source: 'all', now: 1_000_000 + 8 * 86400000 })).toEqual([]);
        expect(filterUsage([old], { days: 7, source: 'all', now: 1_000_000 + 86400000 })).toEqual([old]);
    });
    test('les appels d\'outils ne gonflent ni les requêtes ni les tokens', () => {
        const s = summarizeUsage([old, rt, tool]);
        expect(s.requests).toBe(2);
        expect(s.tokens).toBe(150);
        expect(s.toolCalls).toBe(1);
        expect(s.conversations.runtime).toBe(1);
        expect(groupUsage(tokenEvents([old, rt, tool]), e => e.model).reduce((n, g) => n + g.requests, 0)).toBe(2);
    });
    test('par conversation et par outil', () => {
        expect(topConversations([rt, tool, ev({ totalTokens: 900, regime: 'runtime', sessionId: 's2' })], 1)).toEqual([{ sessionId: 's2', tokens: 900, tools: 0, source: 'runtime' }]);
        expect(topConversations([rt, tool])[0]).toEqual({ sessionId: 's1', tokens: 50, tools: 1, source: 'runtime' });
        expect(toolUsage([tool, ev({ tool: 'create_task', sessionId: 's2' }), ev({ tool: 'list' })])).toEqual([{ tool: 'create_task', calls: 2 }, { tool: 'list', calls: 1 }]);
    });
    test('enregistrement d\'un appel d\'outil : une fois par appel, jamais de montant', () => {
        resetUsageStats();
        expect(recordRuntimeTool('s1', 'c1', 'create_task')).toBe(true);
        expect(recordRuntimeTool('s1', 'c1', 'create_task')).toBe(false);
        expect(recordRuntimeTool('s1', '', 'x')).toBe(false);
        expect(usageEvents.value.length).toBe(1);
        expect(Object.keys(usageEvents.value[0]!).some(k => /cost|price|eur|amount/i.test(k))).toBe(false);
        resetUsageStats();
    });
});

describe('sous-tâches : modèle, palier, enfant (15 §2.7)', () => {
    test('modèle et palier de la trame ; ancien runtime : modèle « runtime », palier main', () => {
        resetUsageStats();
        recordRuntimeUsage('s1', { messageId: 'm1', totalTokens: 10 });
        recordRuntimeUsage('s1', { messageId: 'm2', totalTokens: 20, model: 'gpt-mini', tier: 'light' });
        expect(usageEvents.value.map(e => [e.model, e.tier])).toEqual([['runtime', 'main'], ['gpt-mini', 'light']]);
    });

    test('plusieurs mesures du même enfant sur le même message comptées, une trame rejouée une seule fois', () => {
        resetUsageStats();
        const f = { messageId: 'm1', childId: 'c1', tier: 'light' as const, model: 'gpt-mini', epoch: 2 };
        expect(recordRuntimeUsage('s1', { ...f, seq: 3, totalTokens: 40 })).toBe(true);
        expect(recordRuntimeUsage('s1', { ...f, seq: 4, totalTokens: 2 })).toBe(true);
        expect(recordRuntimeUsage('s1', { ...f, seq: 4, totalTokens: 2 })).toBe(false);
        expect(recordRuntimeUsage('s1', { messageId: 'm1', totalTokens: 100 })).toBe(true);
    });

    test('ventilation par palier et par modèle, enfants distincts', () => {
        resetUsageStats();
        recordRuntimeUsage('s1', { messageId: 'm1', totalTokens: 100, model: 'gpt', tier: 'main' });
        recordRuntimeUsage('s1', { messageId: 'm1', childId: 'c1', epoch: 1, seq: 1, totalTokens: 40, model: 'gpt-mini', tier: 'light' });
        recordRuntimeUsage('s1', { messageId: 'm1', childId: 'c1', epoch: 1, seq: 2, totalTokens: 2, model: 'gpt-mini', tier: 'light' });
        recordRuntimeUsage('s1', { messageId: 'm1', childId: 'c2', epoch: 1, seq: 3, totalTokens: 30, model: 'gpt-big', tier: 'strong' });
        const sub = subtaskUsage(usageEvents.value);
        expect(sub).toMatchObject({ tokens: 72, requests: 3, children: 2 });
        expect(sub.byTier.map(g => [g.key, g.totalTokens])).toEqual([['Léger', 42], ['Avancé', 30]]);
        expect(tierUsage(usageEvents.value).map(g => [g.key, g.totalTokens])).toEqual([['Principal', 100], ['Léger', 42], ['Avancé', 30]]);
    });
});
