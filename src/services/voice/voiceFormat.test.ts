import { describe, expect, test } from "bun:test";
import {
    VOICE_MESSAGE_TEXT, downsamplePeaks, formatVoiceDuration, looksLikeVoiceMessage, padAudio, paddedSize, parseVoiceMeta,
    randomVoiceFileName,
} from "./voiceFormat";

describe("paddedSize", () => {
    test("small files all land on the floor", () => {
        expect(paddedSize(1)).toBe(32 * 1024);
        expect(paddedSize(32 * 1024)).toBe(32 * 1024);
    });
    test("larger files go to the next power of two", () => {
        expect(paddedSize(32 * 1024 + 1)).toBe(64 * 1024);
        expect(paddedSize(3_600_000)).toBe(4 * 1024 * 1024);
    });
});

describe("padAudio", () => {
    test("keeps the audio and fills with zeros", () => {
        const out = padAudio(new Uint8Array([1, 2, 3]));
        expect(out.byteLength).toBe(32 * 1024);
        expect(Array.from(out.subarray(0, 4))).toEqual([1, 2, 3, 0]);
        expect(out.every((b, i) => i < 3 || b === 0)).toBe(true);
    });
});

describe("downsamplePeaks", () => {
    test("returns count bars normalised to 255", () => {
        const peaks = downsamplePeaks([0, 0.5, 1, 0.25], 2);
        expect(peaks).toEqual([128, 255]);
    });
    test("fewer levels than bars still fills every bar", () => {
        const peaks = downsamplePeaks([0.5], 4);
        expect(peaks).toEqual([255, 255, 255, 255]);
    });
    test("silence is all zeros", () => {
        expect(downsamplePeaks([0, 0, 0], 3)).toEqual([0, 0, 0]);
        expect(downsamplePeaks([], 3)).toEqual([0, 0, 0]);
    });
});

describe("parseVoiceMeta", () => {
    const ok = { durationMs: 4200, peaks: [0, 128, 300, -2], audioBytes: 17000 };
    test("accepts and clamps a valid entry", () => {
        expect(parseVoiceMeta(ok)).toEqual({ durationMs: 4200, peaks: [0, 128, 255, 0], audioBytes: 17000 });
    });
    test("rejects missing or malformed fields", () => {
        expect(parseVoiceMeta(undefined)).toBeNull();
        expect(parseVoiceMeta({ ...ok, durationMs: -1 })).toBeNull();
        expect(parseVoiceMeta({ ...ok, durationMs: 60 * 60 * 1000 })).toBeNull();
        expect(parseVoiceMeta({ ...ok, audioBytes: 0 })).toBeNull();
        expect(parseVoiceMeta({ ...ok, peaks: [] })).toBeNull();
        expect(parseVoiceMeta({ ...ok, peaks: ["a"] })).toBeNull();
    });
});

describe("helpers", () => {
    test("formatVoiceDuration", () => {
        expect(formatVoiceDuration(0)).toBe("0:00");
        expect(formatVoiceDuration(42_900)).toBe("0:42");
        expect(formatVoiceDuration(15 * 60 * 1000)).toBe("15:00");
    });
    test("randomVoiceFileName has no extension and varies", () => {
        const a = randomVoiceFileName();
        expect(a).toMatch(/^[0-9a-f]{16}$/);
        expect(randomVoiceFileName()).not.toBe(a);
    });
    test("looksLikeVoiceMessage needs the text and exactly one file", () => {
        expect(looksLikeVoiceMessage(VOICE_MESSAGE_TEXT, 1)).toBe(true);
        expect(looksLikeVoiceMessage(VOICE_MESSAGE_TEXT, 0)).toBe(false);
        expect(looksLikeVoiceMessage("salut", 1)).toBe(false);
    });
});
