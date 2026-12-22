import { describe, expect, test } from 'bun:test';
import { looksLikeMarkdown, markdownSlice } from './docPaste';
import { docTools } from './docSchema';

describe('collage de Markdown', () => {
    test('reconnaît le Markdown', () => {
        for (const md of ['# Titre', '- un\n- deux', '1. un', '- [ ] tâche', '```\ncode\n```', '> cité', '| a | b |\n| --- | --- |\n| 1 | 2 |', 'du **gras**', 'un [lien](https://x.fr)', 'du `code`', '~~non~~', 'note[^1]', '---']) {
            expect(looksLikeMarkdown(md)).toBe(true);
        }
    });

    test('laisse le texte ordinaire au collage par défaut', () => {
        for (const t of ['Bonjour à tous', 'https://example.com/a_b_c', '5 * 3 = 15', 'snake_case_name', 'Prix : 10 € #promo', '', '   ']) {
            expect(looksLikeMarkdown(t)).toBe(false);
        }
    });

    test('blocs mis en forme, en-tête YAML collé en bloc de code', () => {
        const { schema } = docTools();
        const slice = markdownSlice('---\na: 1\n---\n\n## Titre\n\n- [x] fait\n\ndu **gras**', schema);
        const types: string[] = [];
        slice.content.forEach((n) => types.push(n.type.name));
        expect(types).toEqual(['codeBlock', 'heading', 'taskList', 'paragraph']);
        expect(slice.content.firstChild!.attrs.language).toBe('yaml');
        expect(slice.openStart).toBeGreaterThan(0);
    });

    test('une seule ligne se fond dans le paragraphe courant', () => {
        const { schema } = docTools();
        const slice = markdownSlice('du **gras**', schema);
        expect(slice.content.childCount).toBe(1);
        expect(slice.openStart).toBe(1);
        expect(slice.openEnd).toBe(1);
    });
});
