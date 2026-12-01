import { describe, expect, mock, test } from 'bun:test';
import { openedOrg } from '@/assets/var';

const calls: string[] = [];
let served: { people: unknown[]; truncated: boolean } | null = null;
mock.module('@/assets/utils/sfetch', () => ({
    default: async (url: string) => {
        calls.push(url);
        return served ? { ok: true, json: async () => served } : { ok: false, json: async () => ({}) };
    },
}));
const { orgMemberCount, personOf, searchPeople } = await import('./policyMembers');

const members = Array.from({ length: 1200 }, (_, i) => ({
    id: `m${i}`, organizationId: 'o', userId: `u${i}`, role: i === 0 ? 'admin' : 'member', createdAt: '', updatedAt: '',
    user: { id: `u${i}`, name: `Personne ${i}`, email: `p${i}@ex.fr` },
}));

describe('sélecteur de personnes (orgs de 1 000 membres et plus)', () => {
    test('recherche côté serveur : q de 2 à 64 caractères, rien n’est demandé en dessous ; l’org chargée n’est pas filtrée', async () => {
        openedOrg.value = { id: 'o', members } as never;
        calls.length = 0;
        expect((await searchPeople('o', ' a ', new Set())).people).toEqual([]);
        expect((await searchPeople('o', 'a'.repeat(65), new Set())).people).toEqual([]);
        expect(calls).toHaveLength(0);
        served = { people: [{ userId: 'u7', name: 'Personne 7', role: 'member', avatarUrl: null }], truncated: false };
        const r = await searchPeople('o', 'personne', new Set());
        expect(calls).toEqual(['/api/orgs/o/members/search?q=personne']);
        expect(r.people.map(p => p.userId)).toEqual(['u7']);
        expect(orgMemberCount()).toBe(1200);
    });

    test('exclut les personnes déjà choisies, rend le rôle lisible, signale échec et troncature', async () => {
        served = { people: [{ userId: 'u1', name: 'A', role: 'admin', avatarUrl: null }, { userId: 'u2', name: 'B', role: null, avatarUrl: 'x.png' }], truncated: true };
        const r = await searchPeople('o', 'ab', new Set(['u2']));
        expect(r.people.map(p => [p.userId, p.role])).toEqual([['u1', 'Administrateur']]);
        expect(r.truncated).toBe(true);
        served = null;
        expect((await searchPeople('o', 'ab', new Set())).failed).toBe(true);
    });

    test('un membre parti reste affichable', () => {
        openedOrg.value = { id: 'o', members } as never;
        expect(personOf('u-parti-123456').name).toContain('Ancien membre');
        expect(personOf('u0').role).toBe('Administrateur');
    });
});
