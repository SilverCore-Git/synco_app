import { describe, expect, test } from 'bun:test';
import { MESSAGE_SNIPPET_MAX, isMessagesDelegated, limitOf, mergeMessageHits, toMessageHit, wantsMessages } from './searchEverythingMerge';

const server = (n: number) => ({
    hits: Array.from({ length: n }, (_, i) => ({ ref: `task:t${i}`, module: 'tasks', title: `T${i}` })),
    truncated: false, skipped: [], messages: { delegated: true as const, tool: 'search_messages', note: 'x' },
});
const msg = (i: number, extra: Record<string, unknown> = {}) => ({ id: `m${i}`, type: 'MESSAGE', textContent: `texte ${i}`, metadata: { senderName: 'Alice', threadId: 't1', createdAt: '2026-11-01T10:00:00.000Z' }, ...extra });

describe('messages dans search_everything', () => {
    test('modules demandés, plafond, délégation détectée', () => {
        expect(wantsMessages({ query: 'x' })).toBe(true);
        expect(wantsMessages({ query: 'x', modules: [] })).toBe(true);
        expect(wantsMessages({ query: 'x', modules: ['files', 'messages'] })).toBe(true);
        expect(wantsMessages({ query: 'x', modules: ['files'] })).toBe(false);
        expect([limitOf({}), limitOf({ limit: 5 }), limitOf({ limit: 99 }), limitOf({ limit: 0 }), limitOf({ limit: 1.5 })]).toEqual([20, 5, 30, 20, 20]);
        expect(isMessagesDelegated(server(1))).toBe(true);
        expect(isMessagesDelegated({ hits: [], error: 'x' })).toBe(false);
        expect(isMessagesDelegated(null)).toBe(false);
    });

    test('un hit de message : format des résultats, extrait borné, jamais un autre type', () => {
        expect(toMessageHit(msg(1) as never)).toEqual({ ref: 'message:m1', module: 'messages', title: 'Message de Alice', snippet: 'texte 1', updatedAt: '2026-11-01T10:00:00.000Z', threadId: 't1' });
        const long = toMessageHit(msg(2, { textContent: 'é'.repeat(MESSAGE_SNIPPET_MAX + 50) }) as never)!;
        expect([...long.snippet]).toHaveLength(MESSAGE_SNIPPET_MAX);
        expect(long.snippet.endsWith('…')).toBe(true);
        expect(toMessageHit(msg(3, { type: 'FILE' }) as never)).toBeNull();
        expect(toMessageHit({ type: 'MESSAGE', textContent: 'sans id' })).toBeNull();
        expect(toMessageHit({ id: 'x', type: 'MESSAGE', textContent: 'a', metadata: { createdAt: 'pas une date' } })).toEqual({ ref: 'message:x', module: 'messages', title: 'Message', snippet: 'a' });
        // L'embedding et le reste de l'enregistrement local ne fuient pas dans le résultat.
        expect(JSON.stringify(toMessageHit({ ...msg(4), vector: [0.1, 0.2] } as never))).not.toContain('vector');
    });

    test('fusion : serveur d’abord, plafonné, truncated, la délégation devient « fusionné »', () => {
        const merged = mergeMessageHits(server(2), [msg(1), msg(2), msg(3, { type: 'TODO' })] as never, 20);
        expect(merged.hits.map(h => (h as { ref: string }).ref)).toEqual(['task:t0', 'task:t1', 'message:m1', 'message:m2']);
        expect(merged.truncated).toBe(false);
        expect(merged.messages).toMatchObject({ merged: true, count: 2 });
        expect('delegated' in (merged.messages as object)).toBe(false);
        const capped = mergeMessageHits(server(3), [msg(1), msg(2)] as never, 4);
        expect(capped.hits).toHaveLength(4);
        expect(capped.truncated).toBe(true);
        expect(mergeMessageHits({ ...server(1), truncated: true }, [], 20).truncated).toBe(true);
        expect(mergeMessageHits(server(1), [], 20).messages).toMatchObject({ merged: true, count: 0 });
    });
});
