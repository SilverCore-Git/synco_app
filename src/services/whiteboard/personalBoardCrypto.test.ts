import { describe, expect, test } from 'bun:test';
import { importWhiteboardKey, newWhiteboardKeyBytes, openBoardField, sealBoardField } from './personalBoardCrypto';

const ids = { orgId: 'o1', userId: 'u1', boardId: '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d' };

describe('personalBoardCrypto', () => {
    test('aller-retour, y compris une scène de plusieurs Mo', async () => {
        const key = await importWhiteboardKey(newWhiteboardKeyBytes());
        const big = 'x'.repeat(3 * 1024 * 1024) + 'é✓';
        const wire = await sealBoardField(key, ids, 'scene', big);
        expect(wire.startsWith('gcm1:')).toBe(true);
        expect(await openBoardField(key, ids, 'scene', wire)).toBe(big);
    });

    test('AAD : un autre champ, tableau, org ou compte ne déchiffre pas', async () => {
        const key = await importWhiteboardKey(newWhiteboardKeyBytes());
        const wire = await sealBoardField(key, ids, 'title', 'Mon tableau');
        await expect(openBoardField(key, ids, 'scene', wire)).rejects.toThrow();
        await expect(openBoardField(key, { ...ids, boardId: 'autre' }, 'title', wire)).rejects.toThrow();
        await expect(openBoardField(key, { ...ids, orgId: 'o2' }, 'title', wire)).rejects.toThrow();
        await expect(openBoardField(key, { ...ids, userId: 'u2' }, 'title', wire)).rejects.toThrow();
        const other = await importWhiteboardKey(newWhiteboardKeyBytes());
        await expect(openBoardField(other, ids, 'title', wire)).rejects.toThrow();
    });

    test('clé de 32 octets seulement ; format inconnu refusé', async () => {
        expect(() => importWhiteboardKey(new Uint8Array(16))).toThrow();
        const key = await importWhiteboardKey(newWhiteboardKeyBytes());
        await expect(openBoardField(key, ids, 'title', 'clair')).rejects.toThrow();
    });
});
