import { describe, expect, test } from "bun:test";
import { createChunkedFileKey, openChunkedFileKey } from "@/assets/utils/chunkedCrypto";
import { resealManifestV3 } from "@/assets/utils/fileKeyV3";
import { parseVoiceMeta, padAudio, randomVoiceFileName } from "./voiceFormat";

const kek = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

describe("voice metadata in the encrypted manifest", () => {
    const voice = { durationMs: 42_000, peaks: Array.from({ length: 64 }, (_, i) => i * 4), audioBytes: 170_000 };

    test("round-trips through createChunkedFileKey / openChunkedFileKey", async () => {
        const key = await kek();
        const name = randomVoiceFileName();
        const size = padAudio(new Uint8Array(voice.audioBytes)).byteLength;
        const { encryptedFileKey } = await createChunkedFileKey(key, { name, mime: "audio/webm", size, voice });
        const { manifest } = await openChunkedFileKey(encryptedFileKey, key, name);
        expect(manifest?.mime).toBe("audio/webm");
        expect(manifest?.size).toBe(256 * 1024);
        expect(parseVoiceMeta(manifest?.voice)).toEqual(voice);
    });

    test("the voice metadata is not readable without the key", async () => {
        const { encryptedFileKey } = await createChunkedFileKey(await kek(), { name: "n", mime: "audio/ogg", size: 32768, voice });
        expect(encryptedFileKey.includes("durationMs")).toBe(false);
        expect(atob(encryptedFileKey.split(":").pop()!).includes("durationMs")).toBe(false);
        await expect(openChunkedFileKey(encryptedFileKey, await kek(), "n")).rejects.toThrow();
    });

    test("a rename keeps the voice metadata", async () => {
        const key = await kek();
        const { encryptedFileKey } = await createChunkedFileKey(key, { name: "a", mime: "audio/ogg", size: 32768, voice });
        const renamed = await resealManifestV3(encryptedFileKey, key, "b");
        const { manifest } = await openChunkedFileKey(renamed, key, "b");
        expect(parseVoiceMeta(manifest?.voice)).toEqual(voice);
    });

    test("an ordinary file has no voice metadata", async () => {
        const key = await kek();
        const { encryptedFileKey } = await createChunkedFileKey(key, { name: "doc.pdf", mime: "application/pdf", size: 10 });
        const { manifest } = await openChunkedFileKey(encryptedFileKey, key, "doc.pdf");
        expect(parseVoiceMeta(manifest?.voice)).toBeNull();
    });
});
