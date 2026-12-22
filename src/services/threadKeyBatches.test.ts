import { describe, expect, test } from 'bun:test';
import { deliverKeyBatches, splitKeyBatches, type SealedKey } from './threadKeyBatches';

const keys = (n: number, prefix = 'u'): SealedKey[] => Array.from({ length: n }, (_, i) => ({ userId: `${prefix}${i}`, encryptedKey: `k${i}` }));
const noWait = { sleep: async () => {} };

describe('splitKeyBatches', () => {
    test('500 clés ou moins : tout part avec la création', () => {
        const { first, rest } = splitKeyBatches(keys(500), 'u0');
        expect(first.length).toBe(500);
        expect(rest).toEqual([]);
    });

    test('1 201 clés : 500 avec la création, puis 500 et 201', () => {
        const { first, rest } = splitKeyBatches(keys(1201), 'u0');
        expect(first.length).toBe(500);
        expect(rest.map(b => b.length)).toEqual([500, 201]);
        expect(new Set([...first, ...rest.flat()].map(k => k.userId)).size).toBe(1201);
    });

    test('la copie du créateur part toujours avec la création, même placée en dernier', () => {
        const { first, rest } = splitKeyBatches(keys(800), 'u799');
        expect(first[0]!.userId).toBe('u799');
        expect(rest.flat().some(k => k.userId === 'u799')).toBe(false);
    });
});

describe('deliverKeyBatches', () => {
    test('tous les lots passent : personne n\'est laissé de côté', async () => {
        const sent: number[] = [];
        const left = await deliverKeyBatches([keys(500, 'a'), keys(3, 'b')], async (b) => { sent.push(b.length); return 201; }, noWait);
        expect(left).toEqual([]);
        expect(sent).toEqual([500, 3]);
    });

    test('un échec réseau puis une erreur serveur, réessayés jusqu\'au succès', async () => {
        const answers: Array<number | null | 'throw'> = ['throw', 503, 201];
        let calls = 0;
        const left = await deliverKeyBatches([keys(2)], async () => {
            const a = answers[calls++]!;
            if (a === 'throw') throw new TypeError('Failed to fetch');
            return a;
        }, noWait);
        expect(left).toEqual([]);
        expect(calls).toBe(3);
    });

    test('un lot qui échoue toujours est signalé, les suivants partent quand même', async () => {
        let calls = 0;
        const left = await deliverKeyBatches([keys(2, 'x'), keys(1, 'y')], async (b) => {
            calls++;
            return b[0]!.userId.startsWith('x') ? 500 : 201;
        }, noWait);
        expect(left).toEqual(['x0', 'x1']);
        expect(calls).toBe(4);
    });

    test('un refus (400, 403) n\'est pas réessayé', async () => {
        let calls = 0;
        const left = await deliverKeyBatches([keys(1)], async () => { calls++; return 403; }, noWait);
        expect(left).toEqual(['u0']);
        expect(calls).toBe(1);
    });

    test('attente croissante entre les essais', async () => {
        const waits: number[] = [];
        await deliverKeyBatches([keys(1)], async () => null, { sleep: async (ms) => { waits.push(ms); } });
        expect(waits).toEqual([1000, 2000]);
    });
});
