import { describe, expect, test } from 'bun:test';
import { PEER_LIMIT, filterPeers, toLines, type RawDm } from './dmSource';

const members = Array.from({ length: 1500 }, (_, i) => ({ id: `u${i}`, name: i === 7 ? 'Léa Martin' : `Membre ${i}`, pseudo: null }));

describe('sélecteur de personnes (orgs de 1 000 membres)', () => {
    test('au plus 8 résultats, 2 caractères minimum, sans soi-même, accents pliés', () => {
        expect(filterPeers(members, 'u0', 'm')).toEqual([]);
        expect(filterPeers(members, 'u0', 'membre')).toHaveLength(PEER_LIMIT);
        expect(filterPeers(members, 'u7', 'lea')).toEqual([]);
        expect(filterPeers(members, 'u0', 'LÉA')).toEqual([{ id: 'u7', name: 'Léa Martin' }]);
    });
});

describe('lecture du MP', () => {
    const raw = (i: number, sender = 'peer', files = false): RawDm => ({
        id: `d${i}`, senderId: sender, recipientId: 'me', createdAt: new Date(2026, 10, 18, 10, i).toISOString(), content: `c${i}`, nonce: 'n',
        isE2EE: true, encryptedAesKey: 'k', selfEncryptedAesKey: 'k', ...(files ? { files: [{}] } : {}),
    });
    const deps = (bad: string[] = []) => ({
        me: 'me', findReplayed: () => new Set<string>(),
        decrypt: async (m: RawDm) => ({ text: `texte ${m.id}`, ok: !bad.includes(m.id) }),
    });

    test('chronologique, les N derniers, soi = me, fichier signalé', async () => {
        const lines = await toLines([raw(3, 'me'), raw(1), raw(2, 'peer', true), raw(4)], deps(), 3);
        expect(lines.map(l => l.text)).toEqual(['texte d2', 'texte d3', 'texte d4']);
        expect(lines.map(l => l.from)).toEqual(['peer', 'me', 'peer']);
        expect(lines[0]).toHaveProperty('hasFile', true);
    });

    test("un message illisible ou d'authenticité invalide n'est jamais copié", async () => {
        const lines = await toLines([raw(1), raw(2), raw(3)], deps(['d2']), 10);
        expect(lines.map(l => l.text)).toEqual(['texte d1', 'texte d3']);
    });
});
