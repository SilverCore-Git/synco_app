import { describe, expect, test } from 'bun:test';
import { countAttachments } from './attachmentCounts';

const user = (attachments?: unknown) => ({ role: 'user', attachments: attachments as never });
const ref = (kind: string, id: string) => ({ kind: kind as never, id });

describe('pièces jointes du transcript (D3)', () => {
    test('rien de joint : 0 et 0', () => {
        expect(countAttachments([user(), { role: 'assistant' }])).toEqual({ resources: 0, dmExcerpts: 0 });
    });

    test('références lisibles et extrait comptés ; un MP ou un type inconnu est écarté', () => {
        const m = user({ v: 1, contextRefs: [ref('thread', 't1'), ref('dm', 'd1'), ref('file', 'f1'), ref('inconnu', 'x')], dmExcerpt: { dmId: 'd1' } });
        expect(countAttachments([m])).toEqual({ resources: 2, dmExcerpts: 1 });
    });

    test('plafonds : 5 par message, 20 pour la conversation, extrait compris', () => {
        const refs = Array.from({ length: 8 }, (_, i) => ref('thread', `t${i}`));
        expect(countAttachments([user({ v: 1, contextRefs: refs })]).resources).toBe(5);
        const four = Array.from({ length: 5 }, () => user({ v: 1, contextRefs: refs }));
        expect(countAttachments(four)).toEqual({ resources: 20, dmExcerpts: 0 });
        expect(countAttachments([...four, user({ v: 1, dmExcerpt: {} })]).dmExcerpts).toBe(0);
    });
});
