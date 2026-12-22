import { describe, expect, test } from 'bun:test';
import { markdownToDocJSON } from './docMarkdown';
import { countWords, docOutline, docStats } from './docStats';

const MD = `---
title: Ne compte pas
---

# Réunion d'équipe

Un texte de **sept** mots avec un [lien](https://a.fr), et l'[autre](https://a.fr) vers le même.

- [x] Fait
- [ ] À faire

## Suite

> [!NOTE]
> Encadré.

\`\`\`
const pas = "des mots";
\`\`\`

| A | B |
| --- | --- |
| 1 | 2 |

Avec <@:u1>, <task:t1> et <task:t2>![img](synco://file/i1)[^1].

[^1]: Une note.
`;

describe('statistiques du document', () => {
    test('mots : les apostrophes et les tirets ne coupent pas', () => {
        expect(countWords("l'équipe va bien — porte-parole")).toBeGreaterThanOrEqual(4);
        expect(countWords('   ')).toBe(0);
    });

    test('structure et contenus liés', () => {
        const s = docStats(markdownToDocJSON(MD));
        expect(s.headings).toBe(2);
        expect(s.paragraphs).toBe(3); // intro, encadré, dernière ligne : pas les tâches ni les cellules
        expect(s.tasksTotal).toBe(2);
        expect(s.tasksDone).toBe(1);
        expect(s.tables).toBe(1);
        expect(s.codeBlocks).toBe(1);
        expect(s.callouts).toBe(1);
        expect(s.links).toBe(1); // même adresse deux fois
        expect(s.images).toBe(1);
        expect(s.footnotes).toBe(1);
        expect(s.references).toEqual({ user: 1, task: 2 });
        expect(s.readingMinutes).toBe(1);
    });

    test("le front matter et le code ne comptent pas comme des mots", () => {
        const s = docStats(markdownToDocJSON(MD));
        const withoutCode = docStats(markdownToDocJSON(MD.replace(/```[\s\S]*?```\n/, '')));
        expect(s.words).toBe(withoutCode.words);
        expect(JSON.stringify(s)).not.toContain('compte pas');
    });

    test('document vide', () => {
        const s = docStats(markdownToDocJSON(''));
        expect(s.words).toBe(0);
        expect(s.readingMinutes).toBe(0);
    });

    test('plan : titres dans l\'ordre, avec leur niveau', () => {
        expect(docOutline(markdownToDocJSON(MD)).map((o) => `${o.level}:${o.text}`)).toEqual(["1:Réunion d'équipe", '2:Suite']);
    });
});
