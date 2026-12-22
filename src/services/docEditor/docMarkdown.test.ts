import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { collapseBlankLines, docJSONToMarkdown, markdownToDocJSON } from "./docMarkdown";
import { seedClientId, seedUpdate, yDocToMarkdown } from "./docSeed";
import { DOC_FRAGMENT, docTools } from "./docSchema";

const roundTrip = (md: string) => docJSONToMarkdown(markdownToDocJSON(md));

const SAMPLE = `---
title: Essai
tags: [a, b]
---

# Titre

Un paragraphe avec **gras**, *italique*, ~~barré~~, \`code\` et un [lien](https://example.com).

> [!WARNING]
> Une alerte GitHub
> sur deux lignes.

> Une citation ordinaire.

- puce 1
  - imbriquée
- puce 2

1. un
2. deux

- [ ] tâche
- [x] faite

| A | B |
|---|---|
| 1 | 2 |

\`\`\`ts
const x = 1;


const y = 2;
\`\`\`

![image](https://example.com/a.png)

<details>
<summary>Plus</summary>
caché
</details>

---

Fin.
`;

describe("Markdown ⇄ document", () => {
    test("le frontmatter reste un en-tête YAML intact, en tête du fichier", () => {
        const json = markdownToDocJSON(SAMPLE);
        expect(json.content?.[0]).toEqual({ type: "frontMatter", content: [{ type: "text", text: "title: Essai\ntags: [a, b]" }] });
        expect(roundTrip(SAMPLE).startsWith("---\ntitle: Essai\ntags: [a, b]\n---\n\n# Titre\n")).toBe(true);
    });

    test("une alerte GitHub devient un callout et se réécrit à l'identique", () => {
        const callout = markdownToDocJSON(SAMPLE).content?.find((n) => n.type === "callout");
        expect(callout?.attrs).toEqual({ kind: "warning" });
        const out = roundTrip(SAMPLE);
        expect(out).toContain("> [!WARNING]\n> Une alerte GitHub\n> sur deux lignes.");
        expect(out).toContain("> Une citation ordinaire.");
    });

    test("un bloc HTML est gardé tel quel, sans être échappé ni interprété", () => {
        const html = markdownToDocJSON(SAMPLE).content?.find((n) => n.type === "htmlBlock");
        expect(html?.content?.[0]?.text).toBe("<details>\n<summary>Plus</summary>\ncaché\n</details>");
        expect(roundTrip(SAMPLE)).toContain("<details>\n<summary>Plus</summary>\ncaché\n</details>");
    });

    test("le reste du Markdown courant survit, et un second passage ne change plus rien", () => {
        const out = roundTrip(SAMPLE);
        for (const part of ["**gras**", "*italique*", "~~barré~~", "`code`", "[lien](https://example.com)", "  - imbriquée",
            "1. un", "- [ ] tâche", "- [x] faite", "| A", "```ts\nconst x = 1;\n\n\nconst y = 2;\n```", "![image](https://example.com/a.png)", "Fin."]) {
            expect(out).toContain(part);
        }
        expect(roundTrip(out)).toBe(out);
        expect(out).not.toMatch(/\n\n\n(?!const y)/);
    });

    test("fichier vide, CRLF et BOM", () => {
        expect(roundTrip("")).toBe("");
        expect(roundTrip("\uFEFF# A\r\n\r\ntexte\r\n")).toBe("# A\n\ntexte\n");
        expect(roundTrip("\uFEFF---\r\na: 1\r\n---\r\ncorps\r\n")).toBe("---\na: 1\n---\n\ncorps\n");
    });

    test("les lignes vides en trop sont réduites hors des blocs de code seulement", () => {
        expect(collapseBlankLines("a\n\n\n\nb\n```\nx\n\n\ny\n```\n\n\nc")).toBe("a\n\nb\n```\nx\n\n\ny\n```\n\nc");
        expect(collapseBlankLines("~~~~\n```\n\n\n~~~~\n\n\nz")).toBe("~~~~\n```\n\n\n~~~~\n\nz");
    });
});

describe("document Yjs initial", () => {
    test("même fichier : mêmes octets, quel que soit le client", async () => {
        const a = await seedUpdate(SAMPLE);
        const b = await seedUpdate(SAMPLE);
        expect(a).toEqual(b);
        expect(await seedClientId(SAMPLE)).not.toBe(await seedClientId(SAMPLE + " "));
    });

    test("deux clients qui ouvrent le même fichier sans se voir ne dupliquent rien en se rejoignant", async () => {
        const update = await seedUpdate(SAMPLE);
        const alice = new Y.Doc();
        const bob = new Y.Doc();
        Y.applyUpdate(alice, update);
        Y.applyUpdate(bob, update);
        // Bob ajoute un paragraphe à la fin avant de voir Alice.
        const p = new Y.XmlElement("paragraph");
        p.insert(0, [new Y.XmlText("ajout de Bob")]);
        const frag = bob.getXmlFragment(DOC_FRAGMENT);
        frag.insert(frag.length, [p]);
        Y.applyUpdate(alice, Y.encodeStateAsUpdate(bob));
        Y.applyUpdate(bob, Y.encodeStateAsUpdate(alice));
        const md = yDocToMarkdown(alice);
        expect(md).toBe(yDocToMarkdown(bob));
        expect(md.match(/# Titre/g)).toHaveLength(1);
        expect(md.trimEnd().endsWith("ajout de Bob")).toBe(true);
        expect(md.replace("\n\najout de Bob", "")).toBe(roundTrip(SAMPLE));
    });
});

describe("notes de bas de page", () => {
    const FN = "Texte avec une note[^1] et une autre[^b].\n\n[^1]: Première **note**.\n\n[^b]: Seconde sur une ligne.\n";

    test("appels et définitions deviennent des nœuds, et reviennent à l'identique", () => {
        const json = markdownToDocJSON(FN);
        const p = json.content![0]!;
        expect(p.content!.filter((n) => n.type === "footnoteRef").map((n) => n.attrs!.label)).toEqual(["1", "b"]);
        expect(json.content!.filter((n) => n.type === "footnoteDef")).toHaveLength(2);
        expect(roundTrip(FN)).toBe(FN);
    });

    test("définition sur plusieurs lignes indentées : une seule ligne", () => {
        expect(roundTrip("a[^1]\n\n[^1]: début\n  et suite.\n")).toBe("a[^1]\n\n[^1]: début et suite.\n");
    });

    test("dans du code, ce n'est pas une note", () => {
        const md = "Voir `[^1]` ici.\n\n```\n[^1]: pas une note\n```\n";
        const json = markdownToDocJSON(md);
        expect(JSON.stringify(json)).not.toContain("footnote");
        expect(roundTrip(md)).toBe(md);
    });
});

describe("références Synco (jetons des messages)", () => {
    const REFS = "Avec <@:u_1> et <role:r2> dans <#:t3>, voir <task:k4>, <file:f5> et <folder:d6> de <space:s7>.\n";

    test("chaque jeton devient une référence et revient à l'identique", () => {
        const json = markdownToDocJSON(REFS);
        const refs = json.content![0]!.content!.filter((n) => n.type === "synRef").map((n) => `${n.attrs!.kind}:${n.attrs!.id}`);
        expect(refs).toEqual(["user:u_1", "role:r2", "thread:t3", "task:k4", "file:f5", "folder:d6", "space:s7"]);
        expect(roundTrip(REFS)).toBe(REFS);
    });

    test("seul sur sa ligne, pas pris pour du HTML ni un lien", () => {
        expect(roundTrip("<task:abc>\n")).toBe("<task:abc>\n");
        expect(JSON.stringify(markdownToDocJSON("<file:abc>\n"))).not.toContain("link");
    });

    test("dans du code, le jeton reste du texte", () => {
        const md = "`<@:u1>`\n";
        expect(JSON.stringify(markdownToDocJSON(md))).not.toContain("synRef");
        expect(roundTrip(md)).toBe(md);
    });
});

describe("images", () => {
    test("image seule sur sa ligne : dans un paragraphe, fichier inchangé", () => {
        const md = "![Maquette](synco://file/cm4abc)\n";
        const json = markdownToDocJSON(md);
        expect(json.content![0]!.type).toBe("paragraph");
        expect(json.content![0]!.content![0]!.type).toBe("image");
        expect(roundTrip(md)).toBe(md);
    });

    test("image dans une phrase, une liste, une citation : valide pour le schéma", () => {
        const md = "Texte ![a](synco://file/x1) suite.\n\n- ![b](synco://file/x2)\n\n> ![c](synco://file/x3)\n";
        const { schema } = docTools();
        expect(() => schema.nodeFromJSON(markdownToDocJSON(md)).check()).not.toThrow();
        expect(roundTrip(md)).toBe(md);
    });
});
