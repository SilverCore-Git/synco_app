import { beforeEach, describe, expect, test } from 'bun:test';
import { FakeApi, makeDeps } from './memoryTestHarness';
import { acceptProposal, dismissProposal, parseProposal, readDecision } from './memoryProposal';
import { clearMemoryKeys, invalidateMemoryList, listMemories } from './memoryService';

beforeEach(() => { clearMemoryKeys(); invalidateMemoryList(); });

describe('propose_memory : lecture de la proposition', () => {
    test('arguments objet ou JSON ; catégorie inconnue ignorée ; texte rogné à 500', () => {
        expect(parseProposal({ text: ' Réponds en tableaux ', category: 'preference' })).toEqual({ text: 'Réponds en tableaux', category: 'preference' });
        expect(parseProposal('{"text":"x","category":"autre"}')).toEqual({ text: 'x' });
        expect([...parseProposal({ text: 'a'.repeat(900) })!.text]).toHaveLength(500);
    });
    test('arguments inexploitables : null', () => {
        for (const a of [null, undefined, 3, '[]', 'pas du json', { text: 3 }, { text: '   ' }, {}]) expect(parseProposal(a)).toBeNull();
    });
});

describe('propose_memory : rien n\'est écrit sans le clic', () => {
    test('lire la proposition, la décision ou l\'ignorer n\'écrit aucun souvenir ni aucune clé', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        parseProposal({ text: 'Mon équipe est #ops' });
        expect(await readDecision(deps, 'o1', 's1', 'call_1')).toBeNull();
        await dismissProposal(deps, 'o1', 's1', 'call_1');
        expect(api.calls.filter(c => c.startsWith('PUT') || c.startsWith('POST'))).toEqual([]);
        expect(api.rows.size).toBe(0);
        expect(api.key).toBeNull();
        expect((await readDecision(deps, 'o1', 's1', 'call_1'))?.state).toBe('dismissed');
    });

    test('« Retenir » écrit le texte EXACT validé, avec la conversation d\'origine dans le chiffré, et mémorise la décision', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        const saved = await acceptProposal(deps, 'o1', 's1', 'call_2', { text: 'Texte modifié par l\'utilisateur', category: 'context' });
        const snap = await listMemories(deps, 'o1');
        expect(snap.items).toHaveLength(1);
        expect(snap.items[0]).toMatchObject({ id: saved.id, text: 'Texte modifié par l\'utilisateur', category: 'context', source: { sessionId: 's1' } });
        expect(await readDecision(deps, 'o1', 's1', 'call_2')).toEqual({ v: 1, state: 'saved', entryId: saved.id });
        // Une autre conversation ou un autre appel n'hérite pas de la décision.
        expect(await readDecision(deps, 'o1', 's2', 'call_2')).toBeNull();
        expect(await readDecision(deps, 'o1', 's1', 'call_3')).toBeNull();
    });

    test('politique fermée : le clic est refusé par l\'API, rien n\'est écrit, aucune décision « saved »', async () => {
        const api = new FakeApi();
        api.allowed = false;
        const { deps } = await makeDeps(api);
        await expect(acceptProposal(deps, 'o1', 's1', 'call_4', { text: 'x' })).rejects.toMatchObject({ code: 'feature_not_allowed' });
        expect(api.rows.size).toBe(0);
        expect(await readDecision(deps, 'o1', 's1', 'call_4')).toBeNull();
    });
});
