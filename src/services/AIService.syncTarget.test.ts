import { describe, expect, mock, test } from "bun:test";

// L23 (contre-revue) : la synchro d'une conversation est figée à l'appel. Une conversation ouverte pendant la synchro
// n'est ni réaffichée sous l'identifiant créé, ni écrasée par un PATCH.
type Call = { url: string; method: string; body: string | undefined };
const calls: Call[] = [];
let sfetchImpl: (url: string, init?: any) => Promise<Response> = async () => new Response(null, { status: 500 });
const idbStore = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => idbStore.get(k),
    set: async (k: string, v: unknown) => { idbStore.set(k, v); },
    del: async (k: string) => { idbStore.delete(k); },
}));
mock.module("@/assets/utils/sfetch", () => ({
    default: (url: string, init?: any) => {
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
        return sfetchImpl(url, init);
    },
}));

const { syncSession, syncConversation, activeSyncTarget, newSession, aiSessionMessages, activeSessionId, convHistoryIo } = await import("./AIService");
const { openedOrg, user } = await import("@/assets/var");
const { privateKey, wrapAiSessionKeyForMember } = await import("@/assets/utils/crypto");

async function setup(orgId: string) {
    const kp = await crypto.subtle.generateKey(
        { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    const pub = JSON.stringify(await crypto.subtle.exportKey("jwk", kp.publicKey));
    openedOrg.value = { id: orgId } as any;
    user.value = { id: "u-" + orgId, publicKey: pub } as any;
    privateKey.value = kp.privateKey;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
    return wrapAiSessionKeyForMember(await crypto.subtle.exportKey("raw", key), pub);
}
const writes = () => calls.filter((c) => c.method !== 'GET');
const B_HISTORY = [{ role: "user", content: "historique de B" }];

describe("synchro figée sur sa conversation", () => {
    for (const viaTurn of [false, true]) {
        test(`création pendant laquelle B est ouverte : B reste affichée et intacte (${viaTurn ? 'tour' : 'syncSession'})`, async () => {
            calls.length = 0;
            const encryptedKey = await setup("org-s" + viaTurn);
            newSession();
            aiSessionMessages.value = [{ role: "user", content: "brouillon" }];
            const created: string[] = [];
            sfetchImpl = async (url, init) => {
                if (url.endsWith("/ai/key")) return new Response(JSON.stringify({ encryptedKey }), { status: 200 });
                if (init?.method === 'POST') {
                    // loadSession(B) pendant le POST : l'identifiant d'abord, puis les messages.
                    activeSessionId.value = "B";
                    aiSessionMessages.value = B_HISTORY;
                    return new Response(JSON.stringify({ id: "s-new" }), { status: 201 });
                }
                return new Response(init?.method ? "{}" : "[]", { status: 200 });
            };
            if (viaTurn) await syncConversation({ ...activeSyncTarget()!, onCreated: (id) => created.push(id) }, "brouillon");
            else await syncSession("brouillon");
            expect(activeSessionId.value).toBe("B");
            expect(aiSessionMessages.value).toEqual(B_HISTORY);
            if (viaTurn) expect(created).toEqual(["s-new"]);
            for (const w of writes()) expect(w.url).not.toContain("/sessions/B");
            expect(writes().some((w) => w.method === 'PATCH' && w.url.endsWith("/sessions/s-new"))).toBe(true);
        });
    }

    test("mise à jour pendant laquelle B est ouverte : le PATCH vise la conversation de départ", async () => {
        calls.length = 0;
        openedOrg.value = { id: "org-u" } as any;
        sfetchImpl = async () => new Response("{}", { status: 200 });
        const realSeal = convHistoryIo.seal;
        convHistoryIo.seal = async () => { activeSessionId.value = "B"; aiSessionMessages.value = B_HISTORY; return []; };
        try {
            await syncConversation({ orgId: "org-u", sessionId: "A", messages: [{ role: "user", content: "a" }], isConv: true, readOnly: false }, "a");
            const patches = writes().filter((w) => w.method === 'PATCH');
            expect(patches.map((p) => p.url.split('/').pop())).toEqual(["A"]);
            expect(activeSessionId.value).toBe("B");
        } finally {
            convHistoryIo.seal = realSeal;
        }
    });
});
