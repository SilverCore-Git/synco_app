import { describe, expect, test } from "bun:test";
import { pickRecorderMime } from "./voiceFormat";

const supports = (...types: string[]) => (t: string) => types.includes(t);

describe("pickRecorderMime", () => {
    test("prefers WebM/Opus, then Ogg/Opus", () => {
        expect(pickRecorderMime(supports("audio/webm;codecs=opus", "audio/ogg;codecs=opus"))).toBe("audio/webm;codecs=opus");
        expect(pickRecorderMime(supports("audio/ogg;codecs=opus"))).toBe("audio/ogg;codecs=opus");
    });
    test("MP4 only when allowed", () => {
        expect(pickRecorderMime(supports("audio/mp4"))).toBeNull();
        expect(pickRecorderMime(supports("audio/mp4"), true)).toBe("audio/mp4");
    });
    test("a throwing isTypeSupported counts as unsupported", () => {
        expect(pickRecorderMime(() => { throw new Error("boom"); }, true)).toBeNull();
    });
});
