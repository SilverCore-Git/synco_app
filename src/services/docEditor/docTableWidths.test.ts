import { describe, expect, test } from "bun:test";
import { docJSONToMarkdown, markdownToDocJSON } from "./docMarkdown";
import { parseColsComment, tableColumnWidths } from "./docTableWidths";

const TABLE = "| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n";
const tableOf = (md: string) => markdownToDocJSON(md).content!.find((n) => n.type === "table")!;

describe("largeur des colonnes des tableaux", () => {
    test("tableau sans commentaire : rien de fixé, Markdown réécrit sans commentaire", () => {
        expect(tableColumnWidths(tableOf(TABLE))).toBeNull();
        expect(docJSONToMarkdown(markdownToDocJSON(TABLE))).not.toContain("synco:cols");
    });

    test("commentaire lu, appliqué aux cellules, réécrit à l'identique ; aucun bloc HTML en trop", () => {
        const md = `Avant\n\n<!-- synco:cols 160 0 240 -->\n${TABLE}`;
        const doc = markdownToDocJSON(md);
        expect(doc.content!.some((n) => n.type === "htmlBlock")).toBe(false);
        const table = doc.content!.find((n) => n.type === "table")!;
        expect(tableColumnWidths(table)).toEqual([160, null, 240]);
        expect(table.content![1]!.content![2]!.attrs!.colwidth).toEqual([240]);
        const again = docJSONToMarkdown(doc);
        expect(again).toContain("<!-- synco:cols 160 0 240 -->\n| A");
        expect(docJSONToMarkdown(markdownToDocJSON(again))).toBe(again);
    });

    test("largeurs bornées ; commentaire mal formé ou sans tableau derrière : bloc HTML gardé", () => {
        expect(parseColsComment("<!-- synco:cols 10 9999 -->")).toEqual([60, 2000]);
        expect(parseColsComment("<!-- synco:cols abc -->")).toBeNull();
        const lone = markdownToDocJSON("<!-- synco:cols 100 -->\n\nTexte\n");
        expect(lone.content![0]!.type).toBe("htmlBlock");
    });
});

import { docToPdfDefinition } from "./docPdf";
test("PDF : largeurs réglées en points, réduites si le tableau dépasse la page", () => {
    const widthsOf = (md: string) => (docToPdfDefinition(markdownToDocJSON(md), "x.md").content as { table?: { widths: unknown[] } }[]).find((b) => b.table)!.table!.widths;
    expect(widthsOf(TABLE)).toEqual(["*", "*", "*"]);
    expect(widthsOf(`<!-- synco:cols 160 0 240 -->\n${TABLE}`)).toEqual([120, "*", 180]);
    const wide = widthsOf(`<!-- synco:cols 600 600 600 -->\n${TABLE}`) as number[];
    expect(wide.reduce((a, b) => a + b, 0) + 3 * 9).toBeLessThanOrEqual(483);
});
