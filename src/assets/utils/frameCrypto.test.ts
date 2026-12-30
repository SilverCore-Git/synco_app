import { describe, expect, test } from "bun:test";
import { createFrameTransform } from "./frameCrypto";

const key = (n = 1) => crypto.subtle.importKey("raw", new Uint8Array(32).fill(n), "AES-GCM", false, ["encrypt", "decrypt"]);
const pass = async (side: "send" | "receive", kind: "audio" | "video", k: CryptoKey | null, data: Uint8Array) => {
    const t = createFrameTransform(side, () => k, kind);
    const w = t.writable.getWriter();
    void w.write({ data: data.slice().buffer as ArrayBuffer }).then(() => w.close());
    const { value } = await t.readable.getReader().read();
    return value ? new Uint8Array(value.data) : null;
};
const frame = (first: number, length = 40) => Uint8Array.from({ length }, (_, i) => (i ? i : first));

describe("surchiffrement des trames", () => {
    test("aller-retour ; seul l'en-tête VP8 reste lisible (10 octets image clé, 3 sinon)", async () => {
        const k = await key();
        for (const [kind, first, clear] of [["audio", 0, 0], ["video", 0x10, 10], ["video", 0x11, 3]] as const) {
            const plain = frame(first);
            const sent = (await pass("send", kind, k, plain))!;
            expect(sent).toHaveLength(plain.length + 28);
            expect(sent.slice(0, clear)).toEqual(plain.slice(0, clear));
            expect(await pass("receive", kind, k, sent)).toEqual(plain);
        }
    });

    test("en-tête modifié, autre clé, trame trop courte ou clé absente : trame abandonnée", async () => {
        const k = await key();
        const sent = (await pass("send", "video", k, frame(0x10)))!;
        sent[5]! ^= 1;
        expect(await pass("receive", "video", k, sent)).toBeNull();
        expect(await pass("receive", "audio", await key(2), (await pass("send", "audio", k, frame(0)))!)).toBeNull();
        expect(await pass("receive", "video", k, frame(0x10, 22))).toBeNull();
        expect(await pass("send", "video", null, frame(0x10))).toBeNull();
        expect(await pass("send", "audio", k, new Uint8Array())).toBeNull();
    });
});
