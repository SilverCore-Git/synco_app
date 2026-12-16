import { describe, expect, test } from 'bun:test';
import { bindSessionsSync, SESSIONS_CHANGED_EVENT, type SessionsSyncSocket } from './sessionsSync';

function fakeSocket() {
    const listeners = new Map<string, Set<(p?: unknown) => void>>();
    const socket: SessionsSyncSocket = {
        on(e, l) { (listeners.get(e) ?? listeners.set(e, new Set()).get(e)!).add(l); },
        off(e, l) { listeners.get(e)?.delete(l); },
    };
    const fire = (e: string, p?: unknown) => listeners.get(e)?.forEach(l => l(p));
    const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
    return { socket, fire, count };
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe('bindSessionsSync', () => {
    test("relit une fois par rafale, seulement pour l'org ouverte", async () => {
        const { socket, fire } = fakeSocket();
        let n = 0;
        bindSessionsSync(socket, () => 'o', () => { n++; }, 5);
        fire(SESSIONS_CHANGED_EVENT, { orgId: 'o' });
        fire(SESSIONS_CHANGED_EVENT, { orgId: 'o' });
        fire(SESSIONS_CHANGED_EVENT, { orgId: 'autre' });
        fire(SESSIONS_CHANGED_EVENT, 'pas un objet');
        await wait(20);
        expect(n).toBe(1);
    });

    test('rattrape à la reconnexion', async () => {
        const { socket, fire } = fakeSocket();
        let n = 0;
        bindSessionsSync(socket, () => 'o', () => { n++; }, 1);
        fire('connect');
        await wait(10);
        expect(n).toBe(1);
    });

    test('sans org ouverte, rien', async () => {
        const { socket, fire } = fakeSocket();
        let n = 0;
        bindSessionsSync(socket, () => null, () => { n++; }, 1);
        fire('connect');
        await wait(10);
        expect(n).toBe(0);
    });

    test('le débranchement retire les écouteurs et annule la relecture en attente', async () => {
        const { socket, fire, count } = fakeSocket();
        let n = 0;
        const unbind = bindSessionsSync(socket, () => 'o', () => { n++; }, 5);
        fire(SESSIONS_CHANGED_EVENT, { orgId: 'o' });
        unbind();
        await wait(20);
        expect(n).toBe(0);
        expect(count()).toBe(0);
    });
});
