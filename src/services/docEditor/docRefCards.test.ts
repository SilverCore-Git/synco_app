import { describe, expect, test } from "bun:test";
import { docTools } from "./docSchema";
import { markdownToDocJSON } from "./docMarkdown";
import { REF_CARD_SPEC, refCardDecorations } from "./docRefCards";

const cards = (md: string) => {
    const doc = docTools().schema.nodeFromJSON(markdownToDocJSON(md));
    return refCardDecorations(doc).find().map((d) => {
        const node = doc.nodeAt(d.from)!;
        expect(d.spec).toEqual(REF_CARD_SPEC);
        expect(d.to - d.from).toBe(node.nodeSize);
        return `${node.attrs.kind}:${node.attrs.id}`;
    });
};

describe("références affichées en carte", () => {
    test("tâche, fichier ou dossier seul sur sa ligne : carte, espaces autour admis", () => {
        expect(cards("<task:t1>\n\n<file:f1> \n\n<folder:d1>")).toEqual(["task:t1", "file:f1", "folder:d1"]);
    });

    test("au fil d'une phrase, à plusieurs sur la ligne ou autre catégorie : pastille", () => {
        expect(cards("Voir <task:t1> demain")).toEqual([]);
        expect(cards("<task:t1> <file:f1>")).toEqual([]);
        expect(cards("<#:c1>\n\n<@:u1>\n\n<space:s1>")).toEqual([]);
    });

    test("aussi dans une liste ou un encadré", () => {
        expect(cards("- <task:t1>\n- texte <task:t2>\n\n> [!NOTE]\n> <file:f1>")).toEqual(["task:t1", "file:f1"]);
    });
});
