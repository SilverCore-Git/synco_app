import { KemKeyHolder } from './kemKeyCore';
import { setKemKeyWorkerFactory } from './kemKey';

/**
 * Tests seulement : faux Worker de clé, même protocole que src/workers/kemKey.worker.ts, exécuté dans le
 * processus (bun n'a pas de Worker module avec import.meta.url). `installFakeKemWorker()` le branche sur
 * le client kemKey.ts et rend le détenteur, pour inspecter les graines chargées.
 */
export function fakeKemWorker() {
    const holder = new KemKeyHolder();
    const state = { terminated: false, holder };
    const w = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        onerror: null as ((e: unknown) => void) | null,
        postMessage({ id, req }: { id: number; req: Parameters<KemKeyHolder['handle']>[0] }) {
            if (state.terminated) return;
            Promise.resolve().then(() => holder.handle(req)).then(
                value => w.onmessage?.({ data: { id, ok: true, value } } as MessageEvent),
                (e: Error) => w.onmessage?.({ data: { id, ok: false, error: e.message } } as MessageEvent),
            );
        },
        terminate() { state.terminated = true; },
    };
    return { w, state };
}

/** Branche un faux Worker neuf (le suivant, après un `wipe`, en est un autre) ; rend le détenteur courant. */
export function installFakeKemWorker(): { current: () => KemKeyHolder } {
    let last: KemKeyHolder | null = null;
    setKemKeyWorkerFactory(() => {
        const f = fakeKemWorker();
        last = f.state.holder;
        return f.w;
    });
    return { current: () => { if (!last) throw new Error('Aucun Worker démarré'); return last; } };
}
