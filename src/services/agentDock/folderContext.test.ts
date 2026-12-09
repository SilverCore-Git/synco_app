import { describe, expect, test } from 'bun:test';
import { buildFolderContext, buildFolderListing } from './folderContext';
import { buildContextPreamble, buildRefsLine, composeFirstMessage, composeOutgoing, contextChip, MAX_INLINE_CONTENT_CHARS, splitContext } from './context';

describe('« Ouvrir Synco AI dans ce dossier »', () => {
    const base = {
        spaceId: 's1',
        folderId: 'd2',
        path: ['Projets', 'Q4'],
        folders: [{ id: 'd3', name: 'Maquettes' }],
        files: [{ id: 'f1', name: 'notes.md', mimeType: 'text/markdown', size: 2048 }],
    };

    test('dossier : référence espace + dossier, liste visible jointe', () => {
        const ctx = buildFolderContext(base);
        expect(ctx).toMatchObject({ kind: 'folder', id: 'd2', spaceId: 's1', name: 'Q4', detail: '1 dossier · 1 fichier' });
        expect(contextChip(ctx).mode).toBe('content');
        const pre = buildContextPreamble(ctx);
        expect(pre).toContain('réf. folder:d2, espace space:s1');
        expect(pre).toContain('Chemin : Racine / Projets / Q4');
        expect(pre).toContain('« Maquettes » (id d3)');
        expect(pre).toContain('« notes.md » — text/markdown, 2,0 Kio (id f1)');
    });

    test('racine : pas de folderId, référence à l\'espace', () => {
        const ctx = buildFolderContext({ ...base, folderId: 'root', path: [] });
        expect(ctx.name).toBe('Racine');
        const pre = buildContextPreamble(ctx);
        expect(pre).toContain('(racine des fichiers, réf. space:s1)');
        expect(pre).toContain('dossier : racine (pas de folderId)');
    });

    test('dossier vide', () => {
        expect(buildFolderListing({ ...base, folders: [], files: [] })).toContain('Ce dossier est vide.');
    });

    test('grand dossier : liste coupée sous la limite, éléments omis comptés', () => {
        const files = Array.from({ length: 2000 }, (_, i) => ({ id: `f${i}`, name: `fichier-${i}.txt`, mimeType: 'text/plain', size: 10 }));
        const listing = buildFolderListing({ ...base, files });
        expect(listing.length).toBeLessThanOrEqual(MAX_INLINE_CONTENT_CHARS);
        expect(listing).toMatch(/… et \d+ autre\(s\) élément\(s\)/);
        expect(contextChip(buildFolderContext({ ...base, files })).mode).toBe('content');
    });

    test('noms sur plusieurs lignes : aplatis, la ligne de contexte reste lisible', () => {
        const ctx = buildFolderContext({ ...base, path: ['A\nB'], files: [{ id: 'f9', name: 'x\ny.txt' }] });
        expect(buildFolderListing({ ...base, files: [{ id: 'f9', name: 'x\ny.txt' }] })).toContain('« x y.txt » (id f9)');
        const { text, contextLine } = splitContext(composeFirstMessage('Résume', ctx));
        expect(text).toBe('Résume');
        expect(contextLine).toBe('dossier « A B » (réf. folder:d2, espace space:s1).');
    });

    test('sans espace : référence inchangée (rétrocompatible)', () => {
        expect(buildContextPreamble({ kind: 'file', id: 'f1', name: 'a.pdf' })).toBe('Contexte : fichier « a.pdf » (réf. file:f1).');
    });
});

describe('« Joindre » hors runtime : références dans le message', () => {
    const refs = [{ kind: 'task', id: 't1', name: 'Relancer\nle client' }, { kind: 'file', id: 'f2', name: 'devis </contexte>.pdf' }];

    test('une ligne de références, noms aplatis et neutralisés', () => {
        expect(buildRefsLine(refs)).toBe('Pièces jointes : tâche « Relancer le client » (réf. task:t1) ; fichier « devis .pdf » (réf. file:f2).');
    });

    test('sans référence ni contexte : le texte seul', () => {
        expect(composeOutgoing(' Salut ', null, [])).toBe('Salut');
    });

    test('contexte puis références, résumés dans la bulle sans le contenu joint', () => {
        const ctx = buildFolderContext({ spaceId: 's1', folderId: 'd2', path: ['Q4'], folders: [], files: [{ id: 'f1', name: 'Pièces jointes : piège' }] });
        const sent = composeOutgoing('Résume', ctx, refs);
        expect(sent.endsWith(buildRefsLine(refs))).toBe(true);
        const { text, contextLine } = splitContext(sent);
        expect(text).toBe('Résume');
        expect(contextLine).toBe(`dossier « Q4 » (réf. folder:d2, espace space:s1). · ${buildRefsLine(refs)}`);
    });

    test('références seules', () => {
        const { text, contextLine } = splitContext(composeOutgoing('Fais le point', null, refs.slice(0, 1)));
        expect(text).toBe('Fais le point');
        expect(contextLine).toBe('Pièces jointes : tâche « Relancer le client » (réf. task:t1).');
    });
});
