import { describe, expect, test } from 'bun:test';
import { buildConversationExport, conversationExportFileName, toJsonSafe } from './exportConversation';

describe('export JSON d\'une conversation (mode développeur)', () => {
    const now = new Date('2026-12-22T14:05:09.000Z');

    test('garde les appels d\'outils avec leurs arguments et résultats', () => {
        const messages = [
            { role: 'user', content: 'Crée une tâche dans la liste Félix' },
            {
                role: 'assistant', content: '', viaAgentLoop: true, parts: [{
                    type: 'tool',
                    tool: { toolCallId: 'c1', name: 'create_task', status: 'error', args: { title: 'x', spaceId: 'Synco', listId: 'l1' }, result: { ok: false, status: 404 } },
                }],
            },
        ];
        const out = buildConversationExport({ orgId: 'o1', sessionId: 's1', title: 'Tâches', regime: 'runtime', runtime: { status: 'idle', error: null }, messages, now });
        expect(out).toMatchObject({ format: 'synco-ai-conversation', version: 1, exportedAt: '2026-12-22T14:05:09.000Z', orgId: 'o1', sessionId: 's1', regime: 'runtime' });
        expect(out.messages).toEqual(messages);
        expect(JSON.parse(JSON.stringify(out)).messages[1].parts[0].tool.args.listId).toBe('l1');
    });

    test('une référence circulaire, une fonction ou un BigInt ne font pas échouer l\'export', () => {
        const a: Record<string, unknown> = { n: 1n, fn: () => 1, set: new Set(['x']) };
        a.self = a;
        expect(toJsonSafe([a])).toEqual([{ n: '1', set: ['x'], self: '[Circular]' }]);
    });

    test('nom de fichier sans accent ni caractère spécial, horodaté', () => {
        expect(conversationExportFileName('Liste « Félix » / Synco', now)).toBe('synco-ai-liste-felix-synco-2026-12-22-140509.json');
        expect(conversationExportFileName(null, now)).toBe('synco-ai-conversation-2026-12-22-140509.json');
    });
});
