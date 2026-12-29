import { describe, expect, test } from "bun:test";
import { docTools } from "./docSchema";
import { markdownToDocJSON } from "./docMarkdown";
import { findMatches, foldQuery, nearestIndex } from "./docSearch";

const docOf = (md: string) => docTools().schema.nodeFromJSON(markdownToDocJSON(md));
const texts = (md: string, q: string) => {
    const doc = docOf(md);
    return findMatches(doc, q).map((m) => doc.textBetween(m.from, m.to));
};

describe("recherche dans le document", () => {
    test("casse et accents ignorés, texte d'origine retrouvé", () => {
        expect(foldQuery("ÉCOLE")).toBe("ecole");
        expect(texts("L'École et l'ecole, puis ÉCOLES.", "ecole")).toEqual(["École", "ecole", "ÉCOLE"]);
    });

    test("à travers les marques d'un même paragraphe, pas d'un bloc à l'autre", () => {
        expect(texts("un **mot** coupé", "un mot")).toEqual(["un mot"]);
        expect(texts("fin de bloc\n\nsuite", "bloc suite")).toEqual([]);
    });

    test("titres, listes, tableaux, encadrés et code compris", () => {
        const md = "# Clé\n\n- clé en liste\n\n| A |\n|---|\n| clé |\n\n> [!NOTE]\n> clé encadrée\n\n```\nclé = 1\n```\n";
        expect(texts(md, "cle")).toHaveLength(5);
    });

    test("positions exactes, correspondances qui ne se chevauchent pas", () => {
        const doc = docOf("aaaa");
        expect(findMatches(doc, "aa")).toEqual([{ from: 1, to: 3 }, { from: 3, to: 5 }]);
        expect(findMatches(doc, "")).toEqual([]);
        expect(findMatches(doc, "a", 3)).toHaveLength(3);
    });

    test("un saut de ligne coupe le texte", () => {
        expect(texts("avant  \naprès", "avant après")).toEqual([]);
    });

    test("correspondance la plus proche d'une position", () => {
        const m = [{ from: 1, to: 3 }, { from: 10, to: 12 }];
        expect(nearestIndex(m, 0)).toBe(0);
        expect(nearestIndex(m, 5)).toBe(1);
        expect(nearestIndex(m, 50)).toBe(0);
        expect(nearestIndex([], 5)).toBe(-1);
    });
});
