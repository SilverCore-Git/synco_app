/**
 * Largeur des colonnes d'un tableau (redimensionnées à la souris dans l'éditeur), gardée dans le Markdown.
 *
 * Le Markdown n'a rien pour ça : un commentaire HTML juste avant le tableau, invisible dans tout lecteur,
 * `<!-- synco:cols 160 0 240 -->` (pixels, 0 = largeur automatique). Un tableau sans commentaire garde son
 * affichage habituel ; un commentaire mal formé ou sans tableau derrière reste un bloc HTML ordinaire.
 */
import type { JSONContent } from '@tiptap/core';
import { Table } from '@tiptap/extension-table';

const COLS_COMMENT = /^<!--\s*synco:cols((?:\s+\d{1,4}){1,64})\s*-->$/;
/** Bornes d'une colonne, en pixels (en deçà, le texte ne tient plus ; au-delà, rien de sensé). */
const MIN_WIDTH = 60;
const MAX_WIDTH = 2000;

const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(w)));

/** Largeurs des colonnes d'un tableau (JSON), d'après sa première ligne ; null si aucune n'est fixée. */
export function tableColumnWidths(table: JSONContent): (number | null)[] | null {
    const firstRow = table.content?.[0]?.content ?? [];
    const widths: (number | null)[] = [];
    for (const cell of firstRow) {
        const span = Math.max(1, Number(cell.attrs?.colspan) || 1);
        const cw = Array.isArray(cell.attrs?.colwidth) ? (cell.attrs!.colwidth as unknown[]) : [];
        for (let i = 0; i < span; i++) {
            const w = Number(cw[i]);
            widths.push(Number.isFinite(w) && w > 0 ? clampWidth(w) : null);
        }
    }
    return widths.some((w) => w !== null) ? widths : null;
}

export const colsComment = (widths: readonly (number | null)[]) => `<!-- synco:cols ${widths.map((w) => w ?? 0).join(' ')} -->`;

/** Largeurs lues dans un commentaire `synco:cols`, ou null si ce n'en est pas un. */
export function parseColsComment(text: string): (number | null)[] | null {
    const m = COLS_COMMENT.exec(text.trim());
    if (!m) return null;
    return m[1]!.trim().split(/\s+/).map((v) => (Number(v) > 0 ? clampWidth(Number(v)) : null));
}

function withWidths(table: JSONContent, widths: readonly (number | null)[]): JSONContent {
    return {
        ...table,
        content: table.content?.map((row) => {
            let col = 0;
            return {
                ...row,
                content: row.content?.map((cell) => {
                    const span = Math.max(1, Number(cell.attrs?.colspan) || 1);
                    const own = widths.slice(col, col + span);
                    col += span;
                    return own.some((w) => w) ? { ...cell, attrs: { ...cell.attrs, colwidth: own.map((w) => w ?? 0) } } : cell;
                }),
            };
        }),
    };
}

/** Commentaire `synco:cols` suivi d'un tableau : largeurs posées sur ses cellules, commentaire retiré. */
export function applyColumnWidths(nodes: JSONContent[]): JSONContent[] {
    const out: JSONContent[] = [];
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]!;
        const next = nodes[i + 1];
        const widths = n.type === 'htmlBlock' && next?.type === 'table' ? parseColsComment(n.content?.[0]?.text ?? '') : null;
        if (widths) {
            out.push(withWidths(next!, widths));
            i += 1;
            continue;
        }
        out.push(n.content && n.type !== 'table' ? { ...n, content: applyColumnWidths(n.content) } : n);
    }
    return out;
}

/** Tableau du document : redimensionnable dans l'éditeur, largeurs écrites avant lui dans le Markdown. */
export const DocTable = Table.extend({
    renderMarkdown: (node: JSONContent, h: unknown) => {
        const base = (Table.config.renderMarkdown as (n: JSONContent, h: unknown) => string)(node, h);
        const widths = tableColumnWidths(node);
        return widths ? `\n${colsComment(widths)}${base}` : base;
    },
});
