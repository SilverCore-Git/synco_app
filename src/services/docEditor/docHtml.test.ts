import { describe, expect, test } from 'bun:test';
import { markdownToDocJSON } from './docMarkdown';
import { docToHtml, escapeHtml, htmlFileName } from './docHtml';

const html = (md: string, images: Record<string, string> = {}) =>
    docToHtml(markdownToDocJSON(md), 'notes.md', (k, id) => (id === 'u1' ? 'Alice' : id === 's1' ? 'Produit' : undefined), images);

describe('export HTML', () => {
    test('page autonome, titre du front matter, sans script', () => {
        const out = html('---\ntitle: Compte rendu\n---\n\n# Bonjour\n\nDu **gras** et du `code`.');
        expect(out).toStartWith('<!DOCTYPE html>');
        expect(out).toContain('<title>Compte rendu</title>');
        expect(out).toContain('<h1>Bonjour</h1>');
        expect(out).toContain('<strong>gras</strong>');
        expect(out).toContain('<code>code</code>');
        expect(out).not.toContain('<script');
        expect(out).not.toContain('title: Compte rendu\n');
    });

    test('le HTML du Markdown est échappé, jamais interprété', () => {
        const out = html('<div onclick="x()">salut</div>\n\nTexte <img src=x onerror=alert(1)>');
        expect(out).not.toMatch(/<div onclick|<img src=x/);
        expect(out).toContain('&lt;div onclick=');
    });

    test('seuls les liens http(s) et mailto restent cliquables', () => {
        const out = html('[ok](https://a.fr) [non](javascript:alert(1))');
        expect(out).toContain('<a href="https://a.fr">ok</a>');
        expect(out).not.toContain('javascript:');
    });

    test('références, tâches, encadrés, tableaux, notes', () => {
        const out = html('Avec <@:u1> dans <space:s1> et <task:zz>[^1].\n\n- [x] Fait\n- [ ] Pas fait\n\n> [!WARNING]\n> Prudence\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n[^1]: La note.');
        expect(out).toContain('<span class="ref">@Alice</span>');
        expect(out).toContain('<span class="ref">Produit</span>');
        expect(out).toContain('<span class="ref">référence</span>');
        expect(out).toContain('<li class="done"><input type="checkbox" disabled checked>');
        expect(out).toContain('Attention</strong>');
        expect(out).toContain('<th>A</th>');
        expect(out).toContain('<sup class="fnref"><a href="#fn-1">1</a></sup>');
        expect(out).toMatch(/<section class="footnotes">.*id="fn-1".*La note\./s);
    });

    test('images Synco intégrées si lisibles, libellé sinon', () => {
        const out = html('![photo](synco://file/i1) ![absente](synco://file/i2)', { i1: 'data:image/png;base64,AAAA' });
        expect(out).toContain('<img src="data:image/png;base64,AAAA" alt="photo">');
        expect(out).toContain('[Image : absente]');
        expect(out).not.toContain('synco://');
    });

    test('nom du fichier et échappement', () => {
        expect(htmlFileName('Plan.md')).toBe('Plan.html');
        expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
    });
});
