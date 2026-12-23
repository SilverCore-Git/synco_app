import { describe, expect, test } from "bun:test";
import { paginate, type PageUnit } from "./docPages";

/** Blocs empilés de hauteurs données, à partir de 0. */
const stack = (heights: number[], headings: number[] = []): PageUnit[] => {
    let y = 0;
    return heights.map((h, i) => { const u = { pos: i * 10, top: y, bottom: y + h, heading: headings.includes(i) }; y += h; return u; });
};

describe("découpage en pages A4", () => {
    test("tout tient sur une page : aucun saut, reste de la page rendu", () => {
        expect(paginate(stack([100, 200, 300]), 1000)).toEqual({ breaks: [], pages: 1, lastFill: 400 });
    });

    test("le bloc qui déborde part à la page suivante, la page précédente se finit en blanc", () => {
        const r = paginate(stack([400, 400, 400, 400]), 1000);
        expect(r.breaks).toEqual([{ pos: 20, fill: 200 }]);
        expect(r.pages).toBe(2);
        expect(r.lastFill).toBe(200);
    });

    test("un titre ne reste pas seul en bas de page", () => {
        const r = paginate(stack([900, 30, 50], [1]), 1000);
        expect(r.breaks).toEqual([{ pos: 10, fill: 100 }]);
        // Le même titre en fin de document reste en place.
        expect(paginate(stack([900, 30], [1]), 1000).breaks).toEqual([]);
    });

    test("un bloc plus haut qu'une page déborde sur les suivantes sans saut inutile", () => {
        const r = paginate(stack([2500, 100]), 1000);
        expect(r.breaks).toEqual([]);
        expect(r.pages).toBe(3);
        expect(r.lastFill).toBe(400);
    });

    test("premier bloc jamais précédé d'un saut ; document vide : une page blanche", () => {
        expect(paginate(stack([1200]), 1000).breaks).toEqual([]);
        expect(paginate([], 1000)).toEqual({ breaks: [], pages: 1, lastFill: 1000 });
    });
});
