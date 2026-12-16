import { describe, expect, mock, test } from 'bun:test';

// Le service réel tire sfetch, crypto.ts, Keycloak : remplacé, seul PersonalBoardError est gardé.
class PersonalBoardError extends Error {
    code: string;
    revision?: number;
    constructor(code: string, revision?: number) { super(code); this.code = code; this.revision = revision; }
}
mock.module('./personalBoards', () => ({
    PersonalBoardError,
    createPersonalBoard: () => { throw new Error('port'); },
    deletePersonalBoard: () => { throw new Error('port'); },
    lastBoardId: () => null,
    listPersonalBoards: () => { throw new Error('port'); },
    openPersonalBoard: () => { throw new Error('port'); },
    rememberLastBoard: () => undefined,
    renamePersonalBoard: () => { throw new Error('port'); },
    savePersonalBoard: () => { throw new Error('port'); },
}));

const { createLocalBoardController, SAVE_DEBOUNCE_MS } = await import('./boardController');
type Port = Parameters<typeof createLocalBoardController>[1];

interface Stored { id: string; title: string; json: string; revision: number; updatedAt: string }

function fakeServer(initial: Stored[] = []) {
    const db = new Map(initial.map((b) => [b.id, { ...b }]));
    let n = 0;
    let offline = false;
    let last: string | null = null;
    const saves: Array<{ id: string; json: string; expected: number }> = [];
    const summary = (b: Stored) => ({ id: b.id, title: b.title, revision: b.revision, sceneBytes: b.json.length, createdAt: 't0', updatedAt: b.updatedAt });
    const port: NonNullable<Port> = {
        list: async () => [...db.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summary),
        create: async () => {
            const b = { id: `new-${++n}`, title: `Nouveau ${n}`, json: '{"elements":[]}', revision: 1, updatedAt: `t${100 + n}` };
            db.set(b.id, b);
            return { ...summary(b), json: b.json };
        },
        open: async (_o, id) => {
            const b = db.get(id);
            if (!b) throw new PersonalBoardError('not_found');
            return { ...summary(b), json: b.json };
        },
        save: async (_o, id, json, expected) => {
            saves.push({ id, json, expected });
            if (offline) throw new PersonalBoardError('network');
            const b = db.get(id)!;
            if (b.revision !== expected) throw new PersonalBoardError('board_changed', b.revision);
            b.json = json;
            b.revision++;
            b.updatedAt = `t${200 + saves.length}`;
            return { revision: b.revision, updatedAt: b.updatedAt };
        },
        rename: async (_o, id, title) => { db.get(id)!.title = title; },
        remove: async (_o, id) => { db.delete(id); },
        lastBoardId: () => last,
        rememberLastBoard: (_o, id) => { last = id; },
    } as NonNullable<Port>;
    return { db, port, saves, setOffline: (v: boolean) => { offline = v; }, setLast: (v: string) => { last = v; } };
}

function fakeTimers() {
    let now = 0;
    const queue: Array<{ at: number; fn: () => void; id: number }> = [];
    let ids = 0;
    return {
        set: ((fn: () => void, ms: number) => { const id = ++ids; queue.push({ at: now + ms, fn, id }); return id; }) as unknown as typeof setTimeout,
        clear: ((id: number) => { const i = queue.findIndex((q) => q.id === id); if (i >= 0) queue.splice(i, 1); }) as unknown as typeof clearTimeout,
        async advance(ms: number) {
            now += ms;
            for (;;) {
                queue.sort((a, b) => a.at - b.at);
                const next = queue[0];
                if (!next || next.at > now) break;
                queue.shift();
                next.fn();
                for (let i = 0; i < 10; i++) await Promise.resolve();
            }
            await new Promise((r) => setTimeout(r, 0));
        },
    };
}

const A: Stored = { id: 'a', title: 'A', json: '{"v":"a0"}', revision: 1, updatedAt: 't2' };
const B: Stored = { id: 'b', title: 'B', json: '{"v":"b0"}', revision: 1, updatedAt: 't1' };

describe('contrôleur local', () => {
    test('init : le dernier ouvert sur l\'appareil, sinon le plus récent, sinon un nouveau', async () => {
        const s1 = fakeServer([A, B]);
        s1.setLast('b');
        const c1 = createLocalBoardController('o', s1.port);
        await c1.init();
        expect(c1.state.currentId).toBe('b');
        expect(c1.scene.value?.json).toBe('{"v":"b0"}');

        const c2 = createLocalBoardController('o', fakeServer([A, B]).port);
        await c2.init();
        expect(c2.state.currentId).toBe('a');

        const s3 = fakeServer();
        const c3 = createLocalBoardController('o', s3.port);
        await c3.init();
        expect(c3.state.currentId).toBe('new-1');
        expect(c3.state.boards.map((b) => b.id)).toEqual(['new-1']);
    });

    test('enregistre après le délai, une seule fois pour une rafale, la plus récente gagne', async () => {
        const s = fakeServer([A]);
        const t = fakeTimers();
        const c = createLocalBoardController('o', s.port, t);
        await c.init();
        c.sceneChanged('a', '{"v":1}');
        await t.advance(500);
        c.sceneChanged('a', '{"v":2}');
        await t.advance(SAVE_DEBOUNCE_MS - 1);
        expect(s.saves).toHaveLength(0);
        await t.advance(1);
        expect(s.saves.map((x) => x.json)).toEqual(['{"v":2}']);
        expect(c.state.status).toBe('saved');
        expect(s.db.get('a')!.revision).toBe(2);
        // Une scène d'un autre tableau (fenêtre en retard) est ignorée.
        c.sceneChanged('b', '{"v":"x"}');
        await t.advance(SAVE_DEBOUNCE_MS);
        expect(s.saves).toHaveLength(1);
    });

    test('409 : la version enregistrée est passée à l\'éditeur, la scène refusée n\'est pas renvoyée, la fusion l\'est', async () => {
        const s = fakeServer([A]);
        const t = fakeTimers();
        const c = createLocalBoardController('o', s.port, t);
        await c.init();
        // Un autre appareil enregistre entre-temps.
        s.db.get('a')!.json = '{"v":"ailleurs"}';
        s.db.get('a')!.revision = 5;
        const merges: string[] = [];
        c.onMerge((id, json) => {
            merges.push(json);
            c.sceneChanged(id, '{"v":"fusion"}');
        });
        c.sceneChanged('a', '{"v":"local"}');
        await t.advance(SAVE_DEBOUNCE_MS);
        expect(merges).toEqual(['{"v":"ailleurs"}']);
        await t.advance(SAVE_DEBOUNCE_MS);
        expect(s.saves.map((x) => [x.json, x.expected])).toEqual([['{"v":"local"}', 1], ['{"v":"fusion"}', 5]]);
        expect(s.db.get('a')!.json).toBe('{"v":"fusion"}');
    });

    test('hors ligne : statut offline, nouvel essai plus tard, rien n\'est perdu', async () => {
        const s = fakeServer([A]);
        const t = fakeTimers();
        const c = createLocalBoardController('o', s.port, t);
        await c.init();
        s.setOffline(true);
        c.sceneChanged('a', '{"v":1}');
        await t.advance(SAVE_DEBOUNCE_MS);
        expect(c.state.status).toBe('offline');
        s.setOffline(false);
        await t.advance(5000);
        expect(c.state.status).toBe('saved');
        expect(s.db.get('a')!.json).toBe('{"v":1}');
    });

    test('flush (fermeture) : enregistre tout de suite, y compris ce que l\'éditeur n\'a pas encore signalé', async () => {
        const s = fakeServer([A]);
        const t = fakeTimers();
        const c = createLocalBoardController('o', s.port, t);
        await c.init();
        c.setPull(() => ({ boardId: 'a', json: '{"v":"dernier"}' }));
        await c.dispose();
        expect(s.db.get('a')!.json).toBe('{"v":"dernier"}');
    });

    test('changer de tableau enregistre le précédent ; renommer ; supprimer le courant ouvre le suivant', async () => {
        const s = fakeServer([A, B]);
        const t = fakeTimers();
        const c = createLocalBoardController('o', s.port, t);
        await c.init();
        c.sceneChanged('a', '{"v":"a1"}');
        await c.open('b');
        expect(s.db.get('a')!.json).toBe('{"v":"a1"}');
        expect(c.state.currentId).toBe('b');
        await c.rename('b', '  Nouveau nom  ');
        expect(s.db.get('b')!.title).toBe('Nouveau nom');
        expect(c.state.title).toBe('Nouveau nom');
        await c.remove('b');
        expect(c.state.currentId).toBe('a');
        await c.remove('a');
        expect(c.state.currentId).toBe('new-1');
    });
});
