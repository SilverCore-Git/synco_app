import { describe, expect, test } from "bun:test";
import { dtlsFingerprints, formatSas, normalizeSas, sasFingerprints } from "./sas";
import { sdpOf } from "./kx2Testkit";

describe("code de vérification v3", () => {
    test("extraction des empreintes", () => {
        expect(dtlsFingerprints(sdpOf("aa:01") + "a=fingerprint:sha-256 0C:0D\n")).toEqual(["SHA-256 0C:0D", "SHA-256 AA:01"]);
    });

    test("une renégociation (sections en plus) ne change pas les empreintes liées", () => {
        expect(sasFingerprints(sdpOf("AA:01", 3))).toBe(sasFingerprints(sdpOf("AA:01")));
        expect(sasFingerprints(undefined)).toBe("");
    });

    test("12 chiffres en 4 groupes, zéros de tête compris", () => {
        expect(formatSas(new Uint8Array(8))).toBe("000 000 000 000");
        expect(formatSas(new Uint8Array(8).fill(255))).toBe("073 709 551 615");
        expect(normalizeSas(" 123 456 789 012 ")).toBe("123456789012");
    });
});
