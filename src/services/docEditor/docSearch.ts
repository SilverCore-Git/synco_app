/**
 * Recherche dans un document (Ctrl+F de DocEditor.vue) : correspondances surlignées par des décorations, sans
 * toucher au document ni à la sélection (un lecteur peut chercher, et les autres participants ne voient rien).
 *
 * Insensible à la casse et aux accents (« ecole » trouve « École »). Une correspondance ne déborde pas d'un bloc
 * de texte (paragraphe, titre, cellule…) : c'est ce qu'on attend d'une recherche dans un document.
 */
import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface SearchMatch { from: number; to: number }

export interface SearchState {
    query: string;
    matches: SearchMatch[];
    /** Correspondance courante (-1 : aucune). */
    index: number;
    decorations: DecorationSet;
}

/** Au-delà, on arrête de compter (un mot d'une lettre dans un très long document). */
export const MAX_MATCHES = 2000;

/** Forme comparée d'un caractère : sans accent, en minuscules (peut faire 0, 1 ou plusieurs caractères). */
const fold = (c: string): string => c.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export const foldQuery = (q: string): string => [...q].map(fold).join('');

/** Toutes les correspondances de `query` dans le document, dans l'ordre. */
export function findMatches(doc: PMNode, query: string, max = MAX_MATCHES): SearchMatch[] {
    const needle = foldQuery(query);
    if (!needle) return [];
    const out: SearchMatch[] = [];
    doc.descendants((block, blockPos) => {
        if (out.length >= max) return false;
        if (!block.isTextblock) return true;
        // Texte du bloc, replié, avec la position d'origine de chaque caractère replié.
        let folded = '';
        const at: number[] = [];
        const ends: number[] = [];
        block.forEach((child, offset) => {
            if (!child.isText) {
                // Un saut de ligne ou une image coupe le texte : pas de correspondance par-dessus.
                folded += '\u0000';
                at.push(blockPos + 1 + offset);
                ends.push(blockPos + 1 + offset + child.nodeSize);
                return;
            }
            const text = child.text ?? '';
            let i = 0;
            for (const ch of text) {
                const start = blockPos + 1 + offset + i;
                i += ch.length;
                for (const f of fold(ch)) {
                    folded += f;
                    at.push(start);
                    ends.push(blockPos + 1 + offset + i);
                }
            }
        });
        let from = folded.indexOf(needle);
        while (from !== -1 && out.length < max) {
            out.push({ from: at[from]!, to: ends[from + needle.length - 1]! });
            from = folded.indexOf(needle, from + needle.length);
        }
        return false;
    });
    return out;
}

export const searchKey = new PluginKey<SearchState>('docSearch');

type SearchMeta = { query: string } | { index: number };

function build(doc: PMNode, query: string, index: number): SearchState {
    const matches = findMatches(doc, query);
    const i = matches.length ? Math.min(Math.max(index, 0), matches.length - 1) : -1;
    const decorations = DecorationSet.create(doc, matches.map((m, k) =>
        Decoration.inline(m.from, m.to, { class: k === i ? 'doc-search-match doc-search-current' : 'doc-search-match' })));
    return { query, matches, index: i, decorations };
}

/** Correspondance la plus proche à partir d'une position (pour reprendre là où l'on est). */
export function nearestIndex(matches: SearchMatch[], pos: number): number {
    const i = matches.findIndex((m) => m.to > pos);
    return i === -1 ? (matches.length ? 0 : -1) : i;
}

export const DocSearch = Extension.create({
    name: 'docSearch',
    addProseMirrorPlugins() {
        return [
            new Plugin<SearchState>({
                key: searchKey,
                state: {
                    init: () => ({ query: '', matches: [], index: -1, decorations: DecorationSet.empty }),
                    apply(tr: Transaction, prev: SearchState, _old: EditorState, state: EditorState): SearchState {
                        const meta = tr.getMeta(searchKey) as SearchMeta | undefined;
                        if (meta && 'query' in meta) {
                            return build(state.doc, meta.query, meta.query ? nearestIndex(findMatches(state.doc, meta.query), state.selection.from) : -1);
                        }
                        if (meta && 'index' in meta) {
                            if (!prev.matches.length) return prev;
                            const n = prev.matches.length;
                            return build(state.doc, prev.query, ((meta.index % n) + n) % n);
                        }
                        // Le document change (frappe locale ou d'un autre participant) : correspondances recalculées.
                        if (tr.docChanged && prev.query) return build(state.doc, prev.query, prev.index);
                        return prev;
                    },
                },
                props: {
                    decorations: (state) => searchKey.getState(state)?.decorations ?? DecorationSet.empty,
                },
            }),
        ];
    },
});
