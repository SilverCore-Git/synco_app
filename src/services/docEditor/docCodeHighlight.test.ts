import { describe, expect, test } from 'bun:test';
import { doubleBacktickCode } from './docSchema';
import { docJSONToMarkdown, markdownToDocJSON } from './docMarkdown';
import { CODE_LANGUAGES, canonicalLanguage, detectLanguage, editorLowlight, languageLabel, lowlight } from './docCodeHighlight';

describe('docCodeHighlight', () => {
    test('chaque langage proposé est connu de lowlight', () => {
        for (const l of CODE_LANGUAGES) expect(lowlight.registered(l.value)).toBe(true);
    });

    test('alias et casse', () => {
        expect(canonicalLanguage('TS')).toBe('typescript');
        expect(canonicalLanguage(' py ')).toBe('python');
        expect(canonicalLanguage('html')).toBe('xml');
        expect(canonicalLanguage('rust')).toBe('rust');
        expect(canonicalLanguage('')).toBe('');
        expect(canonicalLanguage(null)).toBe('');
        expect(languageLabel('typescript')).toBe('TypeScript');
        expect(languageLabel('zig')).toBe('zig');
    });

    test('détection', () => {
        expect(detectLanguage('def hello(name):\n    print(f"Bonjour {name}")\n\nhello("Synco")')).toBe('python');
        expect(detectLanguage('{\n  "name": "synco",\n  "version": "1.0.0",\n  "private": true\n}')).toBe('json');
        expect(detectLanguage('SELECT id, name FROM users WHERE active = 1 ORDER BY name;')).toBe('sql');
        expect(detectLanguage('const total: number = items.reduce((a, b) => a + b.price, 0);\ninterface Item { price: number }')).toBe('typescript');
        expect(detectLanguage('<div class="card">\n  <p>Bonjour</p>\n</div>')).toBe('xml');
        expect(detectLanguage('abc')).toBeNull();
    });

    test('la coloration automatique suit la détection', () => {
        const sql = 'SELECT id, name FROM users WHERE active = 1 ORDER BY name;';
        expect(editorLowlight.highlightAuto(sql).data?.language).toBe('sql');
        expect(editorLowlight.highlightAuto('abc').data?.language).toBe('plaintext');
    });

    test('« ``texte`` » met en code', () => {
        expect(doubleBacktickCode('voir ``npm run dev``')).toEqual({ index: 5, text: '``npm run dev``', replaceWith: 'npm run dev' });
        expect(doubleBacktickCode('```bash``')).toBeNull();
        expect(doubleBacktickCode('``ouvert`')).toBeNull();
    });

    test('le langage du bloc survit au Markdown', () => {
        const md = '```ts\nconst a = 1;\n```\n\n```\nsans langage\n```';
        const doc = markdownToDocJSON(md);
        expect(doc.content?.map((n) => n.attrs?.language ?? null)).toEqual(['ts', null]);
        expect(docJSONToMarkdown(doc).trim()).toBe(md);
    });
});
