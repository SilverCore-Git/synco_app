import { describe, expect, test } from "bun:test";
import { nextTick, ref } from "vue";
import type { DocSession } from "@/composables/useDocSession";
import { docSessionProvider } from "./docSessionProvider";

function fakeSession() {
    const synced = ref(false);
    const calls = { start: 0, stop: 0 };
    const session = {
        synced,
        start: async () => { calls.start += 1; },
        stop: () => { calls.stop += 1; },
    } as unknown as DocSession;
    return { session, synced, calls };
}

describe("docSessionProvider", () => {
    test("démarre la session une seule fois, synchronisé quand le document a une base", async () => {
        const { session, synced, calls } = fakeSession();
        const provider = docSessionProvider(session);
        const statuses: string[] = [];
        const syncs: boolean[] = [];
        provider.on("status", (s) => statuses.push(s));
        provider.on("synced", (s) => syncs.push(s));
        expect(provider.status).toBe("disconnected");
        provider.connect();
        provider.connect();
        expect(calls.start).toBe(1);
        expect(provider.status).toBe("connecting");
        synced.value = true;
        await nextTick();
        expect(provider.synced).toBe(true);
        expect(provider.status).toBe("connected");
        expect(statuses).toEqual(["connecting", "connected"]);
        expect(syncs).toEqual([true]);
    });

    test("disconnect ne quitte pas la salle ; destroy arrête la session et coupe les écouteurs", async () => {
        const { session, synced, calls } = fakeSession();
        const provider = docSessionProvider(session);
        const syncs: boolean[] = [];
        provider.on("synced", (s) => syncs.push(s));
        provider.connect();
        provider.disconnect();
        expect(calls.stop).toBe(0);
        provider.destroy();
        provider.destroy();
        expect(calls.stop).toBe(1);
        synced.value = true;
        await nextTick();
        expect(syncs).toEqual([]);
        provider.connect();
        expect(calls.start).toBe(1);
    });
});
