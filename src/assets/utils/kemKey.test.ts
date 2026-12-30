import { describe, expect, test } from "bun:test";
import { KemKeyHolder } from "./kemKeyCore";
import * as kemKey from "./kemKey";
import { importAccountKey, generateAccountKeyBytes } from "./e2eeV4";
import { sealTo } from "./pqKem";

/** Faux Worker : même protocole que kemKey.worker.ts, exécuté dans le processus. */
function fakeWorker() {
    const holder = new KemKeyHolder();
    const state = { terminated: false, holder };
    const w: any = {
        onmessage: null, onerror: null,
        postMessage({ id, req }: any) {
            if (state.terminated) return;
            Promise.resolve().then(() => holder.handle(req)).then(
                value => w.onmessage?.({ data: { id, ok: true, value } }),
                e => w.onmessage?.({ data: { id, ok: false, error: e.message } })
            );
        },
        terminate() { state.terminated = true; },
    };
    return { w, state };
}

describe("kemKey (client du Worker)", () => {
    test("generate → open → sign → wipe, puis nouveau Worker vierge", async () => {
        const made: ReturnType<typeof fakeWorker>[] = [];
        kemKey.setKemKeyWorkerFactory(() => { const f = fakeWorker(); made.push(f); return f.w; });
        const ak = await importAccountKey(generateAccountKeyBytes());
        const g = await kemKey.generate(ak, "u1", "kem");
        await kemKey.generate(ak, "u1", "sign-pq");
        const k = crypto.getRandomValues(new Uint8Array(32));
        expect(await kemKey.open(await sealTo(g.publicKey, k, "aimem:u1", 0), "aimem:u1", 0)).toEqual(k);
        expect((await kemKey.sign("identity", new Uint8Array([1]), "synco-e5-test")).length).toBe(4627);
        await expect(kemKey.sign("message", new Uint8Array([1]), "synco-e5-test")).rejects.toThrow("verrouillée");
        expect(made.length).toBe(1);

        await kemKey.wipe();
        expect(made[0].state.terminated).toBe(true);
        expect(made[0].state.holder.loaded()).toEqual([]);
        await expect(kemKey.open(await sealTo(g.publicKey, k, "aimem:u1", 0), "aimem:u1", 0)).rejects.toThrow("verrouillée");
        expect(made.length).toBe(2);
        await kemKey.wipe();
    });

    test("un Worker en erreur rejette les appels en attente et sera recréé", async () => {
        let n = 0;
        let last: any;
        kemKey.setKemKeyWorkerFactory(() => {
            n++;
            last = { onmessage: null, onerror: null, postMessage() { /* ne répond jamais */ }, terminate() { last.dead = true; } };
            return last;
        });
        const p = kemKey.open("pq1:AAAA", "thread:t", 1);
        last.onerror?.(new Event("error"));
        await expect(p).rejects.toThrow("arrêté");
        expect(last.dead).toBe(true);
        void kemKey.open("pq1:AAAA", "thread:t", 1).catch(() => {});
        expect(n).toBe(2);
    });
});
