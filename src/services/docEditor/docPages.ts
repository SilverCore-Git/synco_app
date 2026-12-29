/**
 * Affichage en pages A4 : le document reste modifiable, mais découpé en feuilles aux dimensions et marges de
 * l'export PDF (docPdf.ts), pour voir où tomberont les sauts de page.
 *
 * Les sauts sont des décorations (rien dans le Markdown) : un bloc qui ne tient plus sur la page passe à la
 * suivante, une liste trop longue se coupe entre deux éléments, un titre ne reste pas seul en bas de page
 * (même règle que pageBreakBefore de l'export). Un bloc plus haut qu'une page (grand tableau, long bloc de code)
 * déborde : l'export, lui, le coupera.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

/** Points PDF → pixels CSS (96 / 72). */
export const PT = 96 / 72;
/** Géométrie de l'export : A4 et pageMargins [56, 56, 56, 60] de docPdf.ts, en pixels. */
export const A4 = {
    width: 595.28 * PT,
    height: 841.89 * PT,
    marginX: 56 * PT,
    marginTop: 56 * PT,
    marginBottom: 60 * PT,
    /** Espace entre deux feuilles à l'écran. */
    gap: 24,
} as const;
export const PAGE_CONTENT_HEIGHT = A4.height - A4.marginTop - A4.marginBottom;

/** Un morceau du document qu'on ne coupe pas : bloc, ou élément d'une liste trop longue. */
export interface PageUnit {
    /** Position ProseMirror juste avant le morceau (là où se pose un saut). */
    pos: number;
    /** Haut et bas, en pixels, comme si aucun saut n'était affiché. */
    top: number;
    bottom: number;
    heading?: boolean;
}

/** Saut de page avant `pos` : `fill` pixels de page laissés blancs avant lui. */
export interface PageBreak { pos: number; fill: number }

export interface Pagination { breaks: PageBreak[]; pages: number; lastFill: number }

/** Ratio de la page au-delà duquel un titre part à la page suivante (pageBreakBefore de docPdf.ts). */
const HEADING_RATIO = 0.88;

export function paginate(units: readonly PageUnit[], pageHeight = PAGE_CONTENT_HEIGHT): Pagination {
    const breaks: PageBreak[] = [];
    let start = units[0]?.top ?? 0; // haut de la page en cours
    let pages = 1;
    for (const [i, u] of units.entries()) {
        const used = u.top - start;
        const overflows = u.bottom - start > pageHeight;
        const lonelyHeading = !!u.heading && i < units.length - 1 && used > pageHeight * HEADING_RATIO;
        if (used > 0 && (overflows || lonelyHeading)) {
            breaks.push({ pos: u.pos, fill: Math.max(0, pageHeight - used) });
            start = u.top;
            pages += 1;
        }
        // Plus haut qu'une page : il déborde sur les suivantes.
        while (u.bottom - start > pageHeight) { start += pageHeight; pages += 1; }
    }
    const end = units.length ? units[units.length - 1]!.bottom : start;
    return { breaks, pages, lastFill: Math.max(0, pageHeight - (end - start)) };
}

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);

/** Les morceaux mesurés à l'écran : blocs de premier niveau, et éléments des listes qui ne tiennent pas en entier. */
function measure(view: EditorView, breaks: readonly PageBreak[], pageHeight: number): PageUnit[] {
    const origin = view.dom.getBoundingClientRect().top;
    const shown = breaks.map((b) => ({ pos: b.pos, height: breakHeight(b.fill) }));
    // Hauteur des sauts affichés avant une position : retirée pour mesurer « sans sauts ».
    const shift = (pos: number) => shown.reduce((sum, b) => (b.pos <= pos ? sum + b.height : sum), 0);
    const box = (pos: number) => {
        const el = view.nodeDOM(pos);
        if (!(el instanceof HTMLElement)) return null;
        const r = el.getBoundingClientRect();
        const s = shift(pos);
        return { top: r.top - origin - s, bottom: r.bottom - origin - s };
    };

    const units: PageUnit[] = [];
    view.state.doc.forEach((node: PMNode, pos: number) => {
        const b = box(pos);
        if (!b) return;
        if (LISTS.has(node.type.name) && b.bottom - b.top > pageHeight / 3) {
            node.forEach((_item, offset) => {
                const itemPos = pos + 1 + offset;
                const ib = box(itemPos);
                if (ib) units.push({ pos: itemPos, ...ib });
            });
            return;
        }
        units.push({ pos, ...b, heading: node.type.name === 'heading' });
    });
    // Le bas d'un morceau va jusqu'au haut du suivant : marges comprises.
    for (let i = 0; i < units.length - 1; i++) units[i]!.bottom = Math.max(units[i]!.bottom, units[i + 1]!.top);
    return units;
}

/** Hauteur à l'écran d'un saut : reste de la page, marge du bas, espace entre feuilles, marge du haut. */
export const breakHeight = (fill: number) => fill + A4.marginBottom + A4.gap + A4.marginTop;

function breakWidget(b: PageBreak, page: number, pages: number): HTMLElement {
    const el = document.createElement('div');
    el.className = 'doc-page-break';
    el.contentEditable = 'false';
    el.setAttribute('aria-hidden', 'true');
    el.style.height = `${breakHeight(b.fill)}px`;
    el.style.setProperty('--fill', `${b.fill}px`);
    const n = document.createElement('span');
    n.className = 'doc-page-number';
    n.textContent = `${page} / ${pages}`;
    el.append(n);
    return el;
}

interface PagesState { enabled: boolean; breaks: PageBreak[]; pages: number; deco: DecorationSet }
type PagesMeta = { enabled?: boolean; layout?: Pagination };

export const docPagesKey = new PluginKey<PagesState>('docPages');

function decorate(state: EditorState, breaks: PageBreak[], pages: number): DecorationSet {
    return DecorationSet.create(state.doc, breaks.map((b, i) => Decoration.widget(
        b.pos,
        () => breakWidget(b, i + 1, pages),
        { side: -1, ignoreSelection: true, key: `pb${i}:${Math.round(b.fill)}:${pages}` },
    )));
}

/**
 * Même découpage à quelques pixels près : un saut affiché décale un peu les marges de ses voisins, la mesure
 * suivante ne tombe donc jamais tout à fait juste. Sans cette tolérance, deux découpages pourraient alterner.
 */
const sameLayout = (a: readonly PageBreak[], b: readonly PageBreak[]) =>
    a.length === b.length && a.every((x, i) => x.pos === b[i]!.pos && Math.abs(x.fill - b[i]!.fill) < 6);
/** Passes de mise en page sans changement du texte, au-delà desquelles on garde le découpage affiché. */
const MAX_SETTLE = 3;

/** Active ou coupe l'affichage en pages. */
export function setPageView(view: EditorView, enabled: boolean): void {
    view.dispatch(view.state.tr.setMeta(docPagesKey, { enabled } satisfies PagesMeta).setMeta('addToHistory', false));
}

export function DocPages(onLayout: (layout: { pages: number; lastFill: number } | null) => void): Plugin<PagesState> {
    return new Plugin<PagesState>({
        key: docPagesKey,
        state: {
            init: () => ({ enabled: false, breaks: [], pages: 1, deco: DecorationSet.empty }),
            apply(tr, prev, _old, state) {
                const meta = tr.getMeta(docPagesKey) as PagesMeta | undefined;
                if (meta?.enabled === false) return { enabled: false, breaks: [], pages: 1, deco: DecorationSet.empty };
                if (meta?.layout) return { enabled: true, breaks: meta.layout.breaks, pages: meta.layout.pages, deco: decorate(state, meta.layout.breaks, meta.layout.pages) };
                const enabled = meta?.enabled ?? prev.enabled;
                if (!tr.docChanged) return { ...prev, enabled };
                // En attendant la nouvelle mesure, les sauts suivent le texte.
                const breaks = prev.breaks.map((b) => ({ ...b, pos: tr.mapping.map(b.pos, -1) }));
                return { enabled, breaks, pages: prev.pages, deco: prev.deco.map(tr.mapping, tr.doc) };
            },
        },
        props: { decorations: (state) => docPagesKey.getState(state)?.deco },
        view(view) {
            let frame = 0;
            let settle = 0;
            const relayout = () => {
                frame = 0;
                const s = docPagesKey.getState(view.state);
                if (!s?.enabled || view.isDestroyed) return;
                const layout = paginate(measure(view, s.breaks, PAGE_CONTENT_HEIGHT));
                onLayout({ pages: layout.pages, lastFill: layout.lastFill });
                if ((!sameLayout(layout.breaks, s.breaks) || layout.pages !== s.pages) && settle++ < MAX_SETTLE) {
                    view.dispatch(view.state.tr.setMeta(docPagesKey, { layout } satisfies PagesMeta).setMeta('addToHistory', false));
                }
            };
            const schedule = () => { if (!frame) frame = requestAnimationFrame(relayout); };
            // Images chargées, polices prêtes, largeur changée : les hauteurs bougent.
            const onLoad = () => schedule();
            view.dom.addEventListener('load', onLoad, true);
            const resize = new ResizeObserver(schedule);
            resize.observe(view.dom);
            void document.fonts?.ready.then(schedule);
            return {
                update(v, prevState) {
                    const now = docPagesKey.getState(v.state);
                    const before = docPagesKey.getState(prevState);
                    if (now?.enabled !== before?.enabled && !now?.enabled) onLayout(null);
                    if (now?.enabled && (v.state.doc !== prevState.doc || !before?.enabled)) { settle = 0; schedule(); }
                },
                destroy() {
                    if (frame) cancelAnimationFrame(frame);
                    view.dom.removeEventListener('load', onLoad, true);
                    resize.disconnect();
                },
            };
        },
    });
}
