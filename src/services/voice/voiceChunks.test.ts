import { describe, expect, test } from "bun:test";
import { isSilent, splitForWhisper } from "./voiceChunks";

const RATE = 100; // 100 échantillons par seconde : assez pour tester les bornes

describe("splitForWhisper", () => {
    test("a short note is one chunk", () => {
        expect(splitForWhisper(new Float32Array(10 * RATE).fill(0.5), RATE)).toEqual([[0, 1000]]);
    });

    test("chunks cover everything, are contiguous and at most 30 s", () => {
        const pcm = new Float32Array(95 * RATE).fill(0.5);
        const chunks = splitForWhisper(pcm, RATE);
        expect(chunks[0]![0]).toBe(0);
        expect(chunks[chunks.length - 1]![1]).toBe(pcm.length);
        for (let i = 1; i < chunks.length; i++) expect(chunks[i]![0]).toBe(chunks[i - 1]![1]);
        for (const [a, b] of chunks) expect(b - a).toBeLessThanOrEqual(30 * RATE);
    });

    test("cuts in the quietest stretch between 20 and 30 s", () => {
        const pcm = new Float32Array(50 * RATE).fill(0.5);
        pcm.fill(0, 24 * RATE, 25 * RATE); // silence à 24 s
        const [first] = splitForWhisper(pcm, RATE);
        expect(first![1]).toBeGreaterThanOrEqual(24 * RATE);
        expect(first![1]).toBeLessThanOrEqual(25 * RATE);
    });
});

describe("isSilent", () => {
    test("silence and near-silence are skipped, speech-level audio is not", () => {
        expect(isSilent(new Float32Array(1000))).toBe(true);
        expect(isSilent(new Float32Array(1000).fill(0.001))).toBe(true);
        expect(isSilent(new Float32Array(1000).fill(0.05))).toBe(false);
        expect(isSilent(new Float32Array(0))).toBe(true);
    });
    test("looks only at the given range", () => {
        const pcm = new Float32Array(2000);
        pcm.fill(0.2, 1000);
        expect(isSilent(pcm, 0, 1000)).toBe(true);
        expect(isSilent(pcm, 1000, 2000)).toBe(false);
    });
});
