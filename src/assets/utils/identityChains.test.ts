import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

// D'autres fichiers de test remplacent sfetch pour tout le processus : on le ramène au fetch global, simulé ici.
mock.module('@/assets/utils/sfetch', () => ({ default: (path: string, init?: RequestInit) => fetch(path, init) }));
const { readIdentityChain } = await import('./identityChains');

const realFetch = globalThis.fetch;
afterAll(() => { globalThis.fetch = realFetch; });

let calls: string[] = [];
let grouped: (ids: string[]) => Response;
beforeEach(() => {
    calls = [];
    grouped = (ids) => Response.json({ chains: Object.fromEntries(ids.map((id) => [id, [{ seq: 0, newPublicSignKey: id }]])) });
    globalThis.fetch = (async (path: string, init?: RequestInit) => {
        calls.push(path);
        if (path === '/api/e2ee/v5/transitions/lookup') return grouped(JSON.parse(String(init!.body)).userIds);
        return Response.json([{ seq: 0, newPublicSignKey: `seul:${path.split('/').at(-2)}` }]);
    }) as typeof fetch;
});
const signer = async (id: string) => (await readIdentityChain(id))[0]?.newPublicSignKey;

describe('chaînes de transitions, lecture groupée', () => {
    test('mille contacts migrés : vingt requêtes, chacun sa chaîne', async () => {
        const ids = Array.from({ length: 1000 }, (_, i) => `u${i}`);
        expect(await Promise.all(ids.map(signer))).toEqual(ids);
        expect(calls.length).toBe(20);
    });

    test('même personne demandée deux fois : une seule fois dans la requête', async () => {
        let asked: string[] = [];
        const answer = grouped;
        grouped = (ids) => { asked = ids; return answer(ids); };
        expect(await Promise.all([signer('a'), signer('a')])).toEqual(['a', 'a']);
        expect(asked).toEqual(['a']);
    });

    test("serveur sans lecture groupée : lecture une par une", async () => {
        grouped = () => new Response('', { status: 404 });
        expect(await Promise.all([signer('a'), signer('b')])).toEqual(['seul:a', 'seul:b']);
    });

    test('quota ou panne : refus, sans multiplier les requêtes', async () => {
        grouped = () => new Response('', { status: 429 });
        const r = await Promise.allSettled([readIdentityChain('a'), readIdentityChain('b')]);
        expect(r.map((x) => x.status)).toEqual(['rejected', 'rejected']);
        expect(calls.length).toBe(1);
    });

    test('personne absente de la réponse : aucune chaîne, jamais celle d’un autre', async () => {
        grouped = () => Response.json({ chains: { b: [{ seq: 0, newPublicSignKey: 'b' }] } });
        expect(await readIdentityChain('a')).toEqual([]);
    });
});
