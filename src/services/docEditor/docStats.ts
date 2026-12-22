/**
 * Statistiques d'un document, calculées sur l'appareil à partir du JSON de l'éditeur : volume (mots, caractères,
 * temps de lecture), structure (titres, listes, tâches, tableaux, code) et contenus liés (liens, images, notes,
 * références Synco). Rien n'est envoyé ni enregistré.
 */
import type { JSONContent } from '@tiptap/core';

export interface DocStats {
    words: number;
    characters: number;
    charactersNoSpaces: number;
    paragraphs: number;
    /** Minutes, arrondies à l'unité supérieure (0 pour un document vide). */
    readingMinutes: number;
    speakingMinutes: number;
    headings: number;
    lists: number;
    tasksDone: number;
    tasksTotal: number;
    tables: number;
    codeBlocks: number;
    callouts: number;
    links: number;
    images: number;
    footnotes: number;
    references: Record<string, number>;
}

export interface OutlineItem { level: number; text: string; index: number }

/** Mots lus par minute (lecture silencieuse d'un texte courant) et prononcés par minute (présentation orale). */
export const READING_WPM = 230;
export const SPEAKING_WPM = 130;

// Intl.Segmenter (ES2022) n'est pas dans la lib TypeScript du projet : typé ici, avec repli sur une expression.
interface WordSegmenter { segment(text: string): Iterable<{ isWordLike?: boolean }> }
const SegmenterCtor = (Intl as unknown as { Segmenter?: new (locale: string, o: { granularity: 'word' }) => WordSegmenter }).Segmenter;
const segmenter = SegmenterCtor ? new SegmenterCtor('fr', { granularity: 'word' }) : null;

export function countWords(text: string): number {
    if (!text.trim()) return 0;
    if (segmenter) {
        let n = 0;
        for (const s of segmenter.segment(text)) if (s.isWordLike) n++;
        return n;
    }
    return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

const TEXT_BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'footnoteDef']);
const SKIPPED = new Set(['frontMatter']);
const PROSE_PARENTS = new Set(['doc', 'blockquote', 'callout']);

/** Texte lisible d'un bloc, en ne comptant pas le code comme de la prose. */
function blockText(n: JSONContent): string {
    return (n.content ?? []).map((c) => (c.type === 'text' ? c.text ?? '' : c.type === 'hardBreak' ? '\n' : '')).join('');
}

export function docStats(doc: JSONContent): DocStats {
    const st: DocStats = {
        words: 0, characters: 0, charactersNoSpaces: 0, paragraphs: 0, readingMinutes: 0, speakingMinutes: 0,
        headings: 0, lists: 0, tasksDone: 0, tasksTotal: 0, tables: 0, codeBlocks: 0, callouts: 0,
        links: 0, images: 0, footnotes: 0, references: {},
    };
    const links = new Set<string>();
    const texts: string[] = [];
    const walk = (n: JSONContent, parent?: string) => {
        if (SKIPPED.has(n.type ?? '')) return;
        switch (n.type) {
            case 'heading': st.headings++; break;
            // Les paragraphes de prose ; pas ceux qui portent un élément de liste ou une cellule de tableau.
            case 'paragraph': if ((n.content ?? []).length && PROSE_PARENTS.has(parent ?? 'doc')) st.paragraphs++; break;
            case 'bulletList': case 'orderedList': case 'taskList': st.lists++; break;
            case 'taskItem': st.tasksTotal++; if (n.attrs?.checked) st.tasksDone++; break;
            case 'table': st.tables++; break;
            case 'codeBlock': st.codeBlocks++; break;
            case 'callout': st.callouts++; break;
            case 'image': st.images++; break;
            case 'footnoteDef': st.footnotes++; break;
            case 'synRef': { const k = String(n.attrs?.kind ?? 'user'); st.references[k] = (st.references[k] ?? 0) + 1; break; }
            case 'text': {
                const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
                if (typeof href === 'string') links.add(href);
                break;
            }
        }
        if (TEXT_BLOCKS.has(n.type ?? '')) {
            const t = blockText(n);
            st.characters += t.length;
            st.charactersNoSpaces += t.replace(/\s/g, '').length;
            if (n.type !== 'codeBlock') texts.push(t);
        }
        n.content?.forEach((c) => walk(c, n.type));
    };
    walk(doc);
    st.links = links.size;
    st.words = texts.reduce((sum, t) => sum + countWords(t), 0);
    st.readingMinutes = st.words ? Math.ceil(st.words / READING_WPM) : 0;
    st.speakingMinutes = st.words ? Math.ceil(st.words / SPEAKING_WPM) : 0;
    return st;
}

/** Titres du document dans l'ordre, avec leur rang parmi les titres (pour les retrouver dans l'éditeur). */
export function docOutline(doc: JSONContent): OutlineItem[] {
    const out: OutlineItem[] = [];
    const walk = (n: JSONContent) => {
        if (n.type === 'heading') out.push({ level: Number(n.attrs?.level) || 1, text: blockText(n).trim() || 'Titre sans texte', index: out.length });
        else n.content?.forEach(walk);
    };
    walk(doc);
    return out;
}
