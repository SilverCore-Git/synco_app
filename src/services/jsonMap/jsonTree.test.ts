import { describe, expect, test } from 'bun:test';
import { toPlainText, type MarkmapNode } from '@markmap/core';
import { clip, initialFoldLevel, isJsonMapFile, itemName, jsonToTree, lineColumnAt, parseJsonForMap } from './jsonTree';

const label = (n: MarkmapNode) => toPlainText(n.content);
const labels = (n: MarkmapNode) => n.children.map(label);

describe('isJsonMapFile', () => {
    test('reconnaît les extensions JSON sans tenir compte de la casse', () => {
        expect(isJsonMapFile('config.JSON')).toBe(true);
        expect(isJsonMapFile('zones.geojson')).toBe(true);
        expect(isJsonMapFile('site.webmanifest')).toBe(true);
    });
    test('ignore les autres fichiers', () => {
        expect(isJsonMapFile('notes.md')).toBe(false);
        expect(isJsonMapFile('json')).toBe(false);
        expect(isJsonMapFile('dessin.excalidraw')).toBe(false);
    });
});

describe('jsonToTree', () => {
    test('objets, tableaux et valeurs simples', () => {
        const { root, nodes, truncated } = jsonToTree({ nom: 'Synco', actif: true, n: 3, vide: null, tags: ['a', 'b'], o: {} }, 'f.json');
        expect(label(root)).toBe('f.json {6}');
        expect(labels(root)).toEqual(['nom "Synco"', 'actif true', 'n 3', 'vide null', 'tags [2]', 'o {0}']);
        expect(labels(root.children[4])).toEqual(['[0] "a"', '[1] "b"']);
        expect(nodes).toBe(9);
        expect(truncated).toBe(false);
    });

    test('valeur simple à la racine', () => {
        const { root } = jsonToTree(42, 'n.json');
        expect(label(root)).toBe('n.json 42');
        expect(root.children).toEqual([]);
    });

    test('nomme les éléments de tableau d\'après un champ « name », « title »…', () => {
        const { root } = jsonToTree([{ id: 7, name: 'Alice' }, { title: 'Rapport' }, { x: 1 }], 'l.json');
        expect(labels(root)).toEqual(['[0] · Alice {2}', '[1] · Rapport {1}', '[2] {1}']);
    });

    test('ids uniques et stables, racine « root »', () => {
        const a = jsonToTree({ a: { x: 1 }, b: { x: 1 } }, 'f.json').root;
        const b = jsonToTree({ a: { x: 1 }, b: { x: 1 }, c: 2 }, 'f.json').root;
        expect(a.id).toBe('root');
        const ids = [a.children[0].id, a.children[1].id, a.children[0].children[0].id, a.children[1].children[0].id];
        expect(new Set(ids).size).toBe(4);
        expect(b.children[0].id).toBe(a.children[0].id);
    });

    test('résume au-delà du nombre d\'enfants autorisé', () => {
        const { root, truncated } = jsonToTree(Array.from({ length: 10 }, (_, i) => i), 'l.json', { maxNodes: 100, maxChildren: 3, maxText: 50 });
        expect(labels(root)).toEqual(['[0] 0', '[1] 1', '[2] 2', '… 7 de plus (voir la vue Texte)']);
        expect(truncated).toBe(true);
    });

    test('s\'arrête au nombre total de nœuds', () => {
        const value = { a: [1, 2, 3], b: [4, 5, 6] };
        const { root, nodes, truncated } = jsonToTree(value, 'f.json', { maxNodes: 4, maxChildren: 100, maxText: 50 });
        expect(nodes).toBe(4);
        expect(truncated).toBe(true);
        expect(labels(root.children[0])).toEqual(['[0] 1', '[1] 2', '… 1 de plus (voir la vue Texte)']);
    });

    test('le texte reste du texte (pas d\'HTML)', () => {
        const { root } = jsonToTree({ x: '<img src=x onerror=alert(1)>' }, 'f.json');
        const value = root.children[0].content[2];
        expect(value).toEqual({ type: 'inlineCode', value: '"<img src=x onerror=alert(1)>"' });
    });
});

describe('clip et itemName', () => {
    test('coupe les chaînes longues et aplatit les retours à la ligne', () => {
        expect(clip('abcdef', 3)).toBe('abc…');
        expect(clip('a\n  b', 10)).toBe('a b');
        expect(clip('😀😀😀', 2)).toBe('😀😀…');
    });
    test('ignore les champs vides et les non-objets', () => {
        expect(itemName({ name: '  ', id: 3 })).toBe('3');
        expect(itemName([1])).toBeNull();
        expect(itemName('x')).toBeNull();
    });
});

describe('parseJsonForMap', () => {
    test('JSON valide, avec BOM', () => {
        const r = parseJsonForMap('﻿{"a":1}', 'f.json');
        expect(r.ok).toBe(true);
        if (r.ok) expect(labels(r.root)).toEqual(['a 1']);
    });
    test('erreur de syntaxe avec position', () => {
        const r = parseJsonForMap('{\n  "a": 1,\n}', 'f.json');
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.error.length).toBeGreaterThan(0);
            if (r.line !== undefined) expect(r.line).toBe(3);
        }
    });
    test('fichier vide', () => {
        expect(parseJsonForMap('  \n', 'f.json')).toEqual({ ok: false, error: 'Le fichier est vide.' });
    });
    test('lineColumnAt', () => {
        expect(lineColumnAt('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
        expect(lineColumnAt('ab', 0)).toEqual({ line: 1, column: 1 });
    });
});

describe('initialFoldLevel', () => {
    test('déplie tout un petit arbre', () => {
        const { root } = jsonToTree({ a: { b: { c: 1 } } }, 'f.json');
        expect(initialFoldLevel(root)).toBe(3);
    });
    test('replie plus tôt quand un niveau est trop large', () => {
        const { root } = jsonToTree({ a: { b: Array.from({ length: 300 }, (_, i) => ({ i })) } }, 'f.json', { maxNodes: 5000, maxChildren: 500, maxText: 50 });
        expect(initialFoldLevel(root, 150)).toBe(2);
    });
    test('au moins 1, même si la racine a beaucoup d\'enfants', () => {
        const { root } = jsonToTree(Array.from({ length: 400 }, (_, i) => [i]), 'f.json', { maxNodes: 5000, maxChildren: 500, maxText: 50 });
        expect(initialFoldLevel(root, 150)).toBe(1);
    });
});
