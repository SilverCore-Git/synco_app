import { describe, expect, test } from "bun:test";
import { OggOpusWriter, oggCrc } from "./oggOpusWriter";

interface Page { flags: number; granule: number; sequence: number; segments: number[]; body: Uint8Array; crcOk: boolean }

/** Relit les pages d'un flux Ogg (lecteur de test minimal). */
function readPages(bytes: Uint8Array): Page[] {
    const pages: Page[] = [];
    let offset = 0;
    while (offset < bytes.length) {
        const view = new DataView(bytes.buffer, bytes.byteOffset + offset);
        expect(String.fromCharCode(...bytes.subarray(offset, offset + 4))).toBe("OggS");
        const count = bytes[offset + 26]!;
        const segments = Array.from(bytes.subarray(offset + 27, offset + 27 + count));
        const bodySize = segments.reduce((a, b) => a + b, 0);
        const size = 27 + count + bodySize;
        const page = bytes.slice(offset, offset + size);
        const storedCrc = view.getUint32(22, true);
        new DataView(page.buffer).setUint32(22, 0, true);
        pages.push({
            flags: bytes[offset + 5]!,
            granule: view.getUint32(6, true) + view.getUint32(10, true) * 0x100000000,
            sequence: view.getUint32(18, true),
            segments,
            body: bytes.slice(offset + 27 + count, offset + size),
            crcOk: oggCrc(page) === storedCrc,
        });
        offset += size;
    }
    return pages;
}

describe("oggCrc", () => {
    test("matches the Ogg reference value for 'OggS'", () => {
        // CRC-32/MPEG-2 sans inversion finale ni valeur initiale (variante Ogg).
        expect(oggCrc(new Uint8Array([]))).toBe(0);
        expect(oggCrc(new TextEncoder().encode("123456789"))).toBe(0x89a1897f);
    });
});

describe("OggOpusWriter", () => {
    test("writes OpusHead, OpusTags, audio pages and an end page", () => {
        const w = new OggOpusWriter({ channels: 1, inputSampleRate: 48000, serial: 7 });
        for (let i = 0; i < 60; i++) w.addPacket(new Uint8Array(80).fill(i), 960); // 60 × 20 ms
        const pages = readPages(w.finish());

        expect(pages.every((p) => p.crcOk)).toBe(true);
        expect(pages.map((p) => p.sequence)).toEqual(pages.map((_, i) => i));
        expect(pages[0]!.flags).toBe(0x02);
        expect(String.fromCharCode(...pages[0]!.body.subarray(0, 8))).toBe("OpusHead");
        expect(String.fromCharCode(...pages[1]!.body.subarray(0, 8))).toBe("OpusTags");
        const last = pages[pages.length - 1]!;
        expect(last.flags & 0x04).toBe(0x04);
        // granule final = pré-saut + total des échantillons
        expect(last.granule).toBe(312 + 60 * 960);
    });

    test("laces packets of 255 bytes and more", () => {
        const w = new OggOpusWriter({ channels: 1, inputSampleRate: 48000 });
        w.addPacket(new Uint8Array(255), 960);
        w.addPacket(new Uint8Array(600), 960);
        const pages = readPages(w.finish());
        const audio = pages[2]!;
        expect(audio.segments).toEqual([255, 0, 255, 255, 90]);
        expect(audio.body.byteLength).toBe(855);
    });

    test("never puts more than 255 segments on a page", () => {
        const w = new OggOpusWriter({ channels: 1, inputSampleRate: 48000 });
        for (let i = 0; i < 300; i++) w.addPacket(new Uint8Array(10), 120);
        const pages = readPages(w.finish());
        expect(pages.every((p) => p.segments.length <= 255)).toBe(true);
        expect(pages.slice(2).reduce((n, p) => n + p.segments.length, 0)).toBe(300);
    });
});
