import { describe, expect, test } from "bun:test";
import {
    extractHeadings, extractSection, fallbackChapter, parseManifest, resolveDocId, searchDocs, slugify, splitDocRef,
    docBody, stripFrontmatter, stripSiteImages, type DocChapter,
} from "./docCore";

describe("manifest", () => {
    test("lit un manifest complet", () => {
        const m = parseManifest({
            version: "v1.2.0",
            generatedAt: "2026-12-14T00:00:00.000Z",
            chapters: [{
                id: "01-prise-en-main/organisations", title: "Organisations", description: "Rejoindre, quitter.",
                group: "Démarrer", order: 4, module: "socle", audience: ["membre"], keywords: ["Spacebar"],
                headings: [{ level: 1, text: "Organisations", anchor: "organisations" }, { level: 2, text: "Quitter", anchor: "quitter" }],
            }],
        });
        expect(m?.version).toBe("v1.2.0");
        expect(m?.chapters[0]).toEqual({
            id: "01-prise-en-main/organisations", title: "Organisations", description: "Rejoindre, quitter.",
            group: "Démarrer", order: 4, module: "socle", audience: ["membre"], keywords: ["Spacebar"],
            headings: [{ level: 1, text: "Organisations", anchor: "organisations" }, { level: 2, text: "Quitter", anchor: "quitter" }],
        });
    });

    test("tolère un manifest ancien ou incomplet", () => {
        const m = parseManifest({ chapters: [{ id: "securite/05-fichiers-et-stockage" }, { title: "sans id" }, null] });
        expect(m?.version).toBe("inconnue");
        expect(m?.chapters).toEqual([fallbackChapter("securite/05-fichiers-et-stockage")]);
        expect(m?.chapters[0]!.title).toBe("Fichiers et stockage");
    });

    test("refuse ce qui n'est pas un manifest", () => {
        expect(parseManifest(undefined)).toBeNull();
        expect(parseManifest({ version: "v1.0.0" })).toBeNull();
    });
});

test("frontmatter retiré", () => {
    expect(stripFrontmatter("---\ntitle: X\nkeywords: [a, b]\n---\n\n# X\n\ntexte")).toBe("# X\n\ntexte");
    expect(stripFrontmatter("# Sans en-tête\n\n---\n")).toBe("# Sans en-tête\n\n---\n");
});

describe("captures du site", () => {
    test("les lignes d'images relatives disparaissent, le texte autour reste", () => {
        const md = "Intro.\n\n![Le tableau](./captures/mes-taches-light.webp)\n![Le tableau](./captures/mes-taches-dark.webp)\n\nRepères :\n";
        expect(stripSiteImages(md)).toBe("Intro.\n\n\nRepères :\n");
    });

    test("une image relative au milieu d'une ligne est retirée, avec ou sans titre", () => {
        expect(stripSiteImages('Voir ![x](../img/a.png "titre") ici.')).toBe("Voir  ici.");
    });

    test("les images à URL absolue et les liens ordinaires restent", () => {
        const md = "![logo](https://exemple.invalid/logo.png)\n[Tâches](./index.md)\n";
        expect(stripSiteImages(md)).toBe(md);
    });

    test("docBody retire en-tête et captures", () => {
        expect(docBody("---\ntitle: X\n---\n\n# X\n\n![a](./captures/a-light.webp)\ntexte")).toBe("# X\n\ntexte");
    });
});

describe("ancres", () => {
    test("slugify identique à VitePress (cf. synco_docs)", () => {
        expect(slugify("Régler l'organisation en parlant à Synco AI")).toBe("regler-l-organisation-en-parlant-a-synco-ai");
        expect(slugify("1. Démarrage")).toBe("_1-demarrage");
        expect(slugify("Que se passe-t-il si j’oublie mon PIN ?")).toBe("que-se-passe-t-il-si-j-oublie-mon-pin");
    });

    test("titres : doublons suffixés, code ignoré", () => {
        const h = extractHeadings("# A\n\n## Étapes\n\n```\n## pas un titre\n```\n\n## Étapes\n");
        expect(h.map((x) => x.anchor)).toEqual(["a", "etapes", "etapes-1"]);
    });

    const body = "# Organisations\n\nIntro.\n\n## Rejoindre une organisation\n\nLien.\n\n### Par code\n\nCode.\n\n## Quitter une organisation\n\nFin.\n";

    test("section jusqu'au titre suivant de même niveau", () => {
        expect(extractSection(body, "rejoindre-une-organisation")).toEqual({
            anchor: "rejoindre-une-organisation",
            title: "Rejoindre une organisation",
            content: "## Rejoindre une organisation\n\nLien.\n\n### Par code\n\nCode.",
        });
        expect(extractSection(body, "quitter-une-organisation")?.content).toBe("## Quitter une organisation\n\nFin.");
    });

    test("ancre tolérante : # en trop, titre au lieu de l'ancre", () => {
        expect(extractSection(body, "#par-code")?.title).toBe("Par code");
        expect(extractSection(body, "Quitter une organisation")?.anchor).toBe("quitter-une-organisation");
        expect(extractSection(body, "inexistante")).toBeNull();
    });

    test("splitDocRef", () => {
        expect(splitDocRef("01-prise-en-main/organisations#quitter")).toEqual({ id: "01-prise-en-main/organisations", anchor: "quitter" });
        expect(splitDocRef("faq")).toEqual({ id: "faq", anchor: "" });
    });
});

test("resolveDocId tolérant", () => {
    const ids = ["01-prise-en-main/organisations", "securite/05-fichiers-et-stockage", "04-fichiers/quotas"];
    expect(resolveDocId("01-prise-en-main/organisations", ids)).toBe("01-prise-en-main/organisations");
    expect(resolveDocId("doc/01-prise-en-main/organisations.md", ids)).toBe("01-prise-en-main/organisations");
    expect(resolveDocId("docs/04-fichiers/quotas", ids)).toBe("04-fichiers/quotas");
    expect(resolveDocId("05-fichiers-et-stockage", ids)).toBe("securite/05-fichiers-et-stockage");
    expect(resolveDocId("organisations", ids)).toBe("01-prise-en-main/organisations");
    expect(resolveDocId("fichiers", ids)).toBeNull(); // ambigu
});

describe("recherche", () => {
    const chap = (id: string, title: string, keywords: string[] = []): DocChapter => ({ ...fallbackChapter(id), title, keywords });
    const docs = [
        { chapter: chap("a/messages", "Messages"), content: "# Messages\n\nVous pouvez inviter un collègue à lire ce message, ou rejoindre la discussion." },
        { chapter: chap("a/organisations", "Rejoindre une organisation", ["invitation", "lien"]), content: "# Rejoindre une organisation\n\n## Accepter\n\nOuvrez le lien reçu." },
        { chapter: chap("a/vocal", "Salons vocaux"), content: "# Salons vocaux\n\n## Rejoindre un salon vocal\n\nCliquez sur le salon." },
    ];

    test("le titre et les mots-clés passent devant les occurrences dans le texte", () => {
        const hits = searchDocs("comment rejoindre une organisation", docs);
        expect(hits[0]!.docId).toBe("a/organisations");
    });

    test("un mot-clé seul suffit à trouver le chapitre", () => {
        const hits = searchDocs("invitation", docs);
        expect(hits.map((h) => h.docId)).toContain("a/organisations");
        expect(hits[0]!.docId).toBe("a/organisations");
    });

    test("l'extrait donne la section et son ancre", () => {
        const hit = searchDocs("cliquez salon", docs)[0]!;
        expect(hit).toMatchObject({ docId: "a/vocal", heading: "Rejoindre un salon vocal", anchor: "rejoindre-un-salon-vocal" });
    });

    test("requête vide de sens : aucun résultat", () => {
        expect(searchDocs("comment le la", docs)).toEqual([]);
    });
});
