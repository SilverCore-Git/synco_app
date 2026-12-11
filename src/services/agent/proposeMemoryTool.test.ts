import { describe, expect, test } from 'bun:test';
import { isValidProposal, proposeMemoryResult, withMemoryOffer } from './proposeMemoryTool';
import { buildClientAgentSystemPrompt, type AgentToolSpec } from './clientAgentPrompt';
import { countAttachments } from './attachmentCounts';

describe('propose_memory : une proposition, jamais une écriture (PC134)', () => {
    test('arguments valides : { status: "proposed" }', () => {
        expect(proposeMemoryResult({ text: 'Mon équipe est #ops' })).toEqual({ status: 'proposed' });
        expect(proposeMemoryResult({ text: 'Préfère le vendredi', category: 'preference' })).toEqual({ status: 'proposed' });
        expect(isValidProposal({ text: 'x'.repeat(500) })).toBe(true);
    });

    test('arguments invalides : refus lisible, même règle que le worker', () => {
        for (const bad of [null, 'texte', [], {}, { text: '' }, { text: 3 }, { text: 'x'.repeat(501) }, { text: 'a', category: 'secret' }, { text: 'a', expiresAt: 1 }]) {
            expect(proposeMemoryResult(bad)).toEqual({ error: 'invalid_arguments' });
        }
    });
});

const tool = (name: string): AgentToolSpec => ({ name, description: `outil ${name}`, category: 'client', mutating: false, interactive: false, parameters: { type: 'object', properties: {} } });

describe('propose_memory : offert seulement si la mémoire est utilisable (PC160)', () => {
    const tools = [tool('read_tasks'), tool('propose_memory')];

    test('le filtre retire l\'outil sauf offre — échoue sans lui', () => {
        expect(withMemoryOffer(tools, false).map(t => t.name)).toEqual(['read_tasks']);
        expect(withMemoryOffer(tools, true).map(t => t.name)).toEqual(['read_tasks', 'propose_memory']);
    });

    test('le bloc `memory` du prompt suit l\'offre de l\'outil, même sans souvenir', () => {
        const off = buildClientAgentSystemPrompt(withMemoryOffer(tools, false), 'medium', null);
        expect(off).not.toContain('propose_memory');
        expect(off).not.toContain('[MEMOIRE]');
        const on = buildClientAgentSystemPrompt(withMemoryOffer(tools, true), 'medium', null);
        expect(on).toContain('- propose_memory(');
        expect(on).toContain('[MEMOIRE]');
    });
});

describe('blocs resources et dm_excerpt d\'après les pièces jointes réelles (D3)', () => {
    test('comptes nuls : aucun bloc ; comptes réels : les deux blocs — échoue avec les zéros en dur', () => {
        const none = buildClientAgentSystemPrompt([], 'medium', null, countAttachments([{ role: 'user' }]));
        expect(none).not.toContain('[RESSOURCES JOINTES]');
        expect(none).not.toContain('[EXTRAIT DE MESSAGES PRIVES]');
        const counts = countAttachments([{ role: 'user', attachments: { v: 1, contextRefs: [{ kind: 'thread', id: 't1' }], dmExcerpt: { dmId: 'd1', peerId: 'u2', range: {}, messages: [] } } }]);
        expect(counts).toEqual({ resources: 1, dmExcerpts: 1 });
        const some = buildClientAgentSystemPrompt([], 'medium', null, counts);
        expect(some).toContain('[RESSOURCES JOINTES]');
        expect(some).toContain('[EXTRAIT DE MESSAGES PRIVES]');
    });
});
