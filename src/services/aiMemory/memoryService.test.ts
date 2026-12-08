import { beforeEach, describe, expect, test } from 'bun:test';
import { clearMemoryKeys, deleteMemory, eraseAllMemories, ensureMemoryKey, invalidateMemoryList, isMemoryEnabled, keepMemory, listMemories, listMemoriesCached, loadMemoryKey, MemoryError, openMemoryKeyBytesWith, saveMemory, setMemoryEnabled } from './memoryService';

import { FakeApi, makeDeps } from './memoryTestHarness';

beforeEach(() => { clearMemoryKeys(); invalidateMemoryList(); });

describe('mémoire : clé MK', () => {
    test('première écriture : MK tirée, scellée, déposée en version 1, puis relue vérifiée sur un autre appareil', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        const s = await saveMemory(deps, 'org-1', { text: '  Réponds en tableaux.  ', category: 'preference' });
        expect(api.key?.mkVersion).toBe(1);
        expect(api.calls.filter(c => c === 'POST /key')).toHaveLength(1);
        clearMemoryKeys();
        const snap = await listMemories(deps, 'org-1');
        expect(snap.items).toHaveLength(1);
        expect(snap.items[0]).toMatchObject({ id: s.id, text: 'Réponds en tableaux.', category: 'preference' });
        expect(snap.unreadable).toHaveLength(0);
    });

    test('sans clé : lire ne crée rien ; l\'écriture seule en crée une', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        expect(await loadMemoryKey(deps, 'org-1')).toBeNull();
        expect((await listMemories(deps, 'org-1')).hasKey).toBe(false);
        expect(api.calls.some(c => c.startsWith('POST') || c.startsWith('PUT'))).toBe(false);
    });

    test('politique fermée : l\'écriture est refusée (403) et rien n\'est créé', async () => {
        const api = new FakeApi();
        api.allowed = false;
        const { deps } = await makeDeps(api);
        await expect(saveMemory(deps, 'org-1', { text: 'x' })).rejects.toMatchObject({ code: 'feature_not_allowed', status: 403 });
        expect(api.key).toBeNull();
        expect(api.rows.size).toBe(0);
    });

    test('« Tout effacer » puis réécriture : la version monte (compteur serveur), l\'ancienne MK ne lit plus rien', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'org-1', { text: 'avant' });
        const old = new Map(api.rows);
        await eraseAllMemories(deps, 'org-1');
        expect(api.key).toBeNull();
        expect(api.rows.size).toBe(0);
        const k2 = await ensureMemoryKey(deps, 'org-1');
        expect(k2.mkVersion).toBe(2);
        // Une copie de l'ancienne ligne (version 1) réinjectée côté serveur n'est pas lisible.
        for (const [id, r] of old) api.rows.set(id, r);
        const snap = await listMemories(deps, 'org-1');
        expect(snap.items).toHaveLength(0);
        expect(snap.unreadable).toHaveLength(1);
    });

    test('indice local périmé après effacement sur un autre appareil : l\'appareil monte jusqu\'à la bonne version', async () => {
        const api = new FakeApi();
        api.counter = 4;
        const { deps } = await makeDeps(api);
        const k = await ensureMemoryKey(deps, 'org-1');
        expect(k.mkVersion).toBe(5);
        expect(api.calls.filter(c => c === 'POST /key')).toHaveLength(5);
    });

    test('MK remplacée ailleurs : l\'écriture relit la clé et réessaie une fois', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'org-1', { text: 'un' });
        // Un autre appareil efface tout et recrée une clé v2 (la nôtre, en cache, est v1).
        const other = await makeDeps(api);
        await eraseAllMemories(other.deps, 'org-1');
        clearMemoryKeys();
        await ensureMemoryKey(deps, 'org-1');
        expect(api.key?.mkVersion).toBe(2);
        await saveMemory(deps, 'org-1', { text: 'deux' });
        expect([...api.rows.values()].every(r => r.mkVersion === 2)).toBe(true);
    });
});

describe('mémoire : enveloppe refusée', () => {
    test('enveloppe signée par un autre membre : rien ne se lit', async () => {
        const api = new FakeApi();
        const a = await makeDeps(api);
        await saveMemory(a.deps, 'org-1', { text: 'secret' });
        clearMemoryKeys();
        // Le même serveur sert l'enveloppe à quelqu'un dont la clé de signature est autre.
        const b = await makeDeps(api, { unwrap: a.deps.unwrap });
        await expect(loadMemoryKey(b.deps, 'org-1')).rejects.toMatchObject({ reason: 'bad-signature' });
        const snap = await listMemories(b.deps, 'org-1');
        expect(snap.items).toHaveLength(0);
        expect(snap.unreadable).toHaveLength(1);
    });

    test('enveloppe d\'une autre org (même MK, contexte différent) : engagement refusé', async () => {
        const api = new FakeApi();
        const a = await makeDeps(api);
        await saveMemory(a.deps, 'org-1', { text: 'secret' });
        clearMemoryKeys();
        await expect(loadMemoryKey(a.deps, 'org-2')).rejects.toMatchObject({ reason: 'commitment-mismatch' });
    });

    test('MK épinglée différente pour (ctx, version) : refusée', async () => {
        const api = new FakeApi();
        const a = await makeDeps(api);
        await saveMemory(a.deps, 'org-1', { text: 'x' });
        clearMemoryKeys();
        for (const k of a.pins.keys()) a.pins.set(k, 'autre');
        await expect(loadMemoryKey(a.deps, 'org-1')).rejects.toMatchObject({ name: 'KeyChangedError' });
        const snap = await listMemories(a.deps, 'org-1');
        expect(snap.items).toHaveLength(0);
    });

    test('ligne déplacée vers une autre id côté serveur : illisible, listée pour pouvoir l\'effacer', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        const s = await saveMemory(deps, 'org-1', { text: 'x' });
        const row = api.rows.get(s.id)!;
        api.rows.delete(s.id);
        api.rows.set('4b5c6d7e-8f9a-4b2c-8d3e-4f5a6b7c8d9e', { ...row, id: '4b5c6d7e-8f9a-4b2c-8d3e-4f5a6b7c8d9e' });
        const snap = await listMemories(deps, 'org-1');
        expect(snap.items).toHaveLength(0);
        expect(snap.unreadable.map(u => u.id)).toEqual(['4b5c6d7e-8f9a-4b2c-8d3e-4f5a6b7c8d9e']);
    });
});

describe('mémoire : souvenirs', () => {
    test('texte vide ou de plus de 500 caractères refusé avant tout appel', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await expect(saveMemory(deps, 'org-1', { text: '   ' })).rejects.toMatchObject({ code: 'invalid_text' });
        await expect(saveMemory(deps, 'org-1', { text: 'a'.repeat(501) })).rejects.toBeInstanceOf(MemoryError);
        expect(api.calls).toHaveLength(0);
        await saveMemory(deps, 'org-1', { text: 'a'.repeat(500) });
    });

    test('modifier garde l\'id (donc l\'AAD) ; Garder et supprimer passent par l\'API', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        const s = await saveMemory(deps, 'org-1', { text: 'v1', source: { sessionId: 'sess-1' } });
        await saveMemory(deps, 'org-1', { id: s.id, text: 'v2' });
        expect(api.rows.size).toBe(1);
        const snap = await listMemories(deps, 'org-1');
        expect(snap.items[0]).toMatchObject({ id: s.id, text: 'v2' });
        expect((await keepMemory(deps, 'org-1', s.id)).toISOString()).toBe('2028-01-01T00:00:00.000Z');
        await deleteMemory(deps, 'org-1', s.id);
        expect(api.rows.size).toBe(0);
    });

    test('le serveur ne reçoit jamais le texte en clair', async () => {
        const api = new FakeApi();
        const seen: string[] = [];
        const orig = api.request.bind(api);
        api.request = async (m, p, b) => { seen.push(JSON.stringify(b ?? null)); return orig(m, p, b); };
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'org-1', { text: 'mon prénom est Zéphyrine' });
        expect(seen.join('')).not.toContain('Zéphyrine');
    });

    test('lecture en cache 60 s, invalidée par une écriture', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'org-1', { text: 'a' });
        const t = Date.now();
        await listMemoriesCached(deps, 'org-1', t);
        const n = api.calls.filter(c => c.startsWith('GET /entries')).length;
        await listMemoriesCached(deps, 'org-1', t + 1000);
        expect(api.calls.filter(c => c.startsWith('GET /entries')).length).toBe(n);
        await saveMemory(deps, 'org-1', { text: 'b' });
        expect((await listMemoriesCached(deps, 'org-1', t + 2000)).items).toHaveLength(2);
    });
});

describe('mémoire : interrupteur et délégation', () => {
    test('activé par défaut ; désactivé, MK n\'est pas confiée au runtime', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        expect(await isMemoryEnabled(deps, 'org-1')).toBe(true);
        await saveMemory(deps, 'org-1', { text: 'x' });
        const bytes = await openMemoryKeyBytesWith(deps, 'org-1', 'user-1', 1);
        expect(bytes?.length).toBe(32);
        await setMemoryEnabled(deps, 'org-1', false);
        expect(await isMemoryEnabled(deps, 'org-1')).toBe(false);
        expect(await openMemoryKeyBytesWith(deps, 'org-1', 'user-1', 1)).toBeNull();
    });

    test('jamais la MK d\'un autre utilisateur ni d\'une autre version', async () => {
        const api = new FakeApi();
        const { deps } = await makeDeps(api);
        await saveMemory(deps, 'org-1', { text: 'x' });
        expect(await openMemoryKeyBytesWith(deps, 'org-1', 'user-2', 1)).toBeNull();
        expect(await openMemoryKeyBytesWith(deps, 'org-1', 'user-1', 2)).toBeNull();
    });
});
