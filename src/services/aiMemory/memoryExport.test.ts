import { beforeEach, describe, expect, test } from 'bun:test';
import { FakeApi, makeDeps } from './memoryTestHarness';
import { exportMemories, memoryUsage } from './memoryExport';
import { clearMemoryKeys, invalidateMemoryList, saveMemory } from './memoryService';

beforeEach(() => { clearMemoryKeys(); invalidateMemoryList(); });

describe('Mes données : mémoire', () => {
    test('l\'usage se lit sans clé ni déchiffrement ; l\'export est déchiffré par l\'appareil', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'o1', { text: 'Réponds en tableaux', category: 'preference', source: { sessionId: 's1' } });
        await saveMemory(deps, 'o1', { text: 'Mon équipe est #ops' });
        clearMemoryKeys();
        const before = api.calls.length;
        const usage = await memoryUsage(deps, [{ id: 'o1', name: 'Acme' }]);
        expect(usage[0]).toMatchObject({ orgName: 'Acme', count: 2, failed: false });
        expect(usage[0]!.bytes).toBeGreaterThan(0);
        expect(usage[0]!.nextExpiry).toBeInstanceOf(Date);
        expect(api.calls.slice(before).every(c => c.startsWith('GET /entries'))).toBe(true);

        const file = await exportMemories(deps, usage, new Date('2026-12-08T10:00:00Z'));
        expect(file.exportedAt).toBe('2026-12-08T10:00:00.000Z');
        expect(file.organizations).toHaveLength(1);
        expect(file.organizations[0]!.memories.map(m => m.text).sort()).toEqual(['Mon équipe est #ops', 'Réponds en tableaux']);
        expect(file.organizations[0]!.memories.find(m => m.category)).toMatchObject({ category: 'preference', sourceConversation: 's1' });
        expect(JSON.stringify(file)).not.toContain('gcm1:');
    });

    test('une org sans souvenir n\'est pas exportée ; une org en échec est signalée, pas inventée', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        const failing = { ...deps, api: { request: async () => ({ status: 500, body: null }) } };
        const usage = await memoryUsage(failing, [{ id: 'o9', name: 'Panne' }]);
        expect(usage[0]).toMatchObject({ failed: true, count: 0 });
        expect((await exportMemories(deps, usage)).organizations).toEqual([]);
    });
});
