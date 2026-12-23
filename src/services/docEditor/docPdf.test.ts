import { describe, expect, test } from 'bun:test';
import { markdownToDocJSON } from './docMarkdown';
import { docToPdfDefinition, documentTitle, pdfFileName, winAnsiSafe } from './docPdf';

const MD = `---
title: "Réunion produit"
---

# Titre **gras** et *italique*

Un [lien](https://example.com), du \`code → ici\` et ~~barré~~.

> [!WARNING]
> Attention aux fichiers.

- [x] Fait
- [ ] À faire

1. Un
2. Deux

\`\`\`ts
const x = 1;  // → flèche
\`\`\`

| A | B |
| --- | --- |
| 1 | 2 |

---

<div>brut</div>
`;

const json = (v: unknown) => JSON.stringify(v);

describe('export PDF', () => {
    const doc = markdownToDocJSON(MD);
    const def = docToPdfDefinition(doc, 'notes.md') as any;

    test('titre : front matter, sinon nom du fichier', () => {
        expect(documentTitle(doc, 'notes.md')).toBe('Réunion produit');
        expect(documentTitle(markdownToDocJSON('# x\n'), 'compte-rendu.md')).toBe('compte-rendu');
        expect(pdfFileName('notes.md')).toBe('notes.pdf');
        expect(pdfFileName('.md')).toBe('document.pdf');
        expect(def.info.title).toBe('Réunion produit');
    });

    test('front matter absent du contenu, titres et marques conservés', () => {
        const s = json(def.content);
        expect(s).not.toContain('title:');
        expect(def.content[0].style).toBe('h1');
        expect(json(def.content[0].text)).toContain('"bold":true');
        expect(s).toContain('"link":"https://example.com"');
        expect(s).toContain('"decoration":"lineThrough"');
    });

    test('code en Courier sans caractère hors WinAnsi', () => {
        expect(winAnsiSafe('a → b é €\t')).toBe('a ? b é €    ');
        const s = json(def.content);
        expect(s).toContain('code ? ici');
        expect(s).toContain('// ? fl');
        expect(s).not.toContain('→');
    });

    test('encadré, tâches, tableau à en-tête, bloc HTML lisible', () => {
        const s = json(def.content);
        expect(s).toContain('"text":"Attention"');
        expect(s).toContain('"canvas"');
        const table = def.content.find((b: any) => b.table?.headerRows === 1);
        expect(table.table.body).toHaveLength(2);
        expect(s).toContain('<div>brut</div>');
    });

    test('notes de bas de page : appel en exposant, définition en petit', () => {
        const d = docToPdfDefinition(markdownToDocJSON('Texte[^1].\n\n[^1]: La note.\n'), 'n.md') as any;
        expect(json(d.content[0].text)).toContain('"sup":true');
        expect(json(d.content[1])).toContain('"text":"1. "');
        expect(json(d.content[1])).toContain('La note.');
    });

    test('références : libellé connu, sinon mention neutre', () => {
        const d = docToPdfDefinition(markdownToDocJSON('Voir <@:u1> et <task:t1>.\n'), 'n.md', (k, id) => (k === 'user' && id === 'u1' ? 'Alice' : undefined)) as any;
        const s = json(d.content[0].text);
        expect(s).toContain('"text":"@Alice"');
        expect(s).toContain('"text":"référence"');
    });

    test('images : intégrées quand elles sont lisibles, sinon libellé', async () => {
        // PNG 1×1 rouge
        const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
        const doc = markdownToDocJSON('Avant ![ok](synco://file/i1) après.\n\n![absente](synco://file/i2)\n');
        const d = docToPdfDefinition(doc, 'n.md', undefined, { i1: { data: png, width: 1, height: 1 } }) as any;
        expect(d.images).toEqual({ i1: png });
        expect(json(d.content)).toContain('"width":0.75');
        const s = json(d.content);
        expect(s).toContain('"image":"i1"');
        expect(s).toContain('[Image : absente]');
        const pdfmake = require('pdfmake');
        pdfmake.addFonts({ ...require('pdfmake/fonts/Roboto'), Courier: { normal: 'Courier', bold: 'Courier-Bold', italics: 'Courier-Oblique', bolditalics: 'Courier-BoldOblique' } });
        pdfmake.setUrlAccessPolicy(() => false);
        const buf: Buffer = await pdfmake.createPdf(d).getBuffer();
        expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    });

    test('pdfmake produit un vrai PDF à partir de la définition', async () => {
        const pdfmake = require('pdfmake');
        const Roboto = require('pdfmake/fonts/Roboto');
        pdfmake.addFonts({ ...Roboto, Courier: { normal: 'Courier', bold: 'Courier-Bold', italics: 'Courier-Oblique', bolditalics: 'Courier-BoldOblique' } });
        const buf: Buffer = await pdfmake.createPdf(def).getBuffer();
        expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
        expect(buf.length).toBeGreaterThan(5000);
    });
});
