import { describe, expect, test } from 'bun:test';
import { localSearchDB } from './LocalSearchVectorDB';

const vec = (x: number) => Array.from({ length: 384 }, (_, i) => (i === 0 ? x : 0));

describe('LocalSearchVectorDB.removeDocument', () => {
    test('un message supprimé n\'est plus trouvé par la recherche locale', async () => {
        await localSearchDB.insertDocument({ id: 'r7-m1', workspaceId: 'r7-w', type: 'MESSAGE', textContent: 'licorne dorée', vector: vec(1) });
        expect((await localSearchDB.searchByVector(vec(1), 'licorne', 'r7-w')).map((h) => h.id)).toContain('r7-m1');
        await localSearchDB.removeDocument('r7-m1');
        expect((await localSearchDB.searchByVector(vec(1), 'licorne', 'r7-w')).map((h) => h.id)).not.toContain('r7-m1');
    });
    test('retirer un document absent ne lève rien', async () => {
        await localSearchDB.removeDocument('inexistant');
    });
});
