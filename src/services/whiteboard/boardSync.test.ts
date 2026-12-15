import { describe, expect, test } from "bun:test";
import { MAX_JSON_CHARS, chunkElements, electSaver } from "./boardSync";

describe("découpage des envois", () => {
    test("chaque lot reste sous la borne, rien n'est perdu ni réordonné", () => {
        const elements = Array.from({ length: 300 }, (_, i) => ({ id: `e${i}`, pad: "x".repeat(1000) }));
        const batches = chunkElements(elements, 20_000);
        expect(batches.length).toBeGreaterThan(1);
        for (const b of batches) expect(JSON.stringify(b).length).toBeLessThanOrEqual(20_000);
        expect(batches.flat()).toEqual(elements);
    });

    test("un élément plus gros que la borne part seul ; liste vide = aucun envoi", () => {
        const big = { id: "big", pad: "x".repeat(MAX_JSON_CHARS) };
        expect(chunkElements([{ id: "a" }, big, { id: "b" }]).map((b) => b.map((e) => e.id))).toEqual([["a"], ["big"], ["b"]]);
        expect(chunkElements([])).toEqual([]);
    });
});

describe("élection de l'enregistreur", () => {
    test("déterministe et indépendante de l'ordre ; personne si aucun écrivain", () => {
        expect(electSaver(["sock-c", "sock-a", "sock-b"])).toBe("sock-a");
        expect(electSaver(["sock-b", "sock-a", "sock-c"])).toBe("sock-a");
        expect(electSaver([])).toBeNull();
    });
});
