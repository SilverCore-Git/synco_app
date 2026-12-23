/**
 * Export PDF d'un document, entièrement dans le client (le contenu est chiffré de bout en bout : il ne part
 * jamais vers un serveur). Le JSON ProseMirror devient une définition pdfmake : texte vectoriel, sélectionnable,
 * liens cliquables. pdfmake et ses polices (≈ 1,7 Mo) ne sont chargés qu'au premier export.
 */
import type { JSONContent } from '@tiptap/core';
import { isCalloutKind, type CalloutKind } from './docNodes';
import { tableColumnWidths } from './docTableWidths';

/** Largeur utile de la page A4 en points (595,28 moins les marges de 56). */
const CONTENT_WIDTH = 483;

type Pdf = Record<string, unknown>;
type Inline = string | Pdf;

export const CALLOUT: Record<CalloutKind, { label: string; color: string; fill: string }> = {
    note: { label: 'Note', color: '#0284c7', fill: '#f0f9ff' },
    tip: { label: 'Astuce', color: '#059669', fill: '#ecfdf5' },
    important: { label: 'Important', color: '#a21caf', fill: '#fdf4ff' },
    warning: { label: 'Attention', color: '#d97706', fill: '#fffbeb' },
    caution: { label: 'Danger', color: '#dc2626', fill: '#fef2f2' },
};

const LINK_COLOR = '#2563eb';
const MUTED = '#6b7280';
const RULE = '#d4d4d8';
const CODE_FILL = '#f4f4f5';

// Courier est une police standard PDF (WinAnsi) : un caractère hors de ce jeu ferait échouer pdfkit.
const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
export function winAnsiSafe(text: string): string {
    let out = '';
    for (const ch of text) {
        const c = ch.codePointAt(0)!;
        out += (c === 9 || c === 10 || (c >= 32 && c < 127) || (c >= 160 && c < 256) || WIN_ANSI_EXTRA.has(ch)) ? ch : '?';
    }
    return out.replace(/\t/g, '    ');
}

const kids = (n: JSONContent): JSONContent[] => n.content ?? [];
const hasMark = (n: JSONContent, type: string) => n.marks?.some((m) => m.type === type) ?? false;

/** Libellé d'une référence Synco (chip) au moment de l'export ; posé le temps de construire la définition. */
export type RefLabelFn = (kind: string, id: string) => string | undefined;
let refLabel: RefLabelFn | undefined;
/** Image lisible par le PDF : data: URL PNG/JPEG et taille en pixels. */
export interface PdfImage { data: string; width: number; height: number }
/** Images lisibles par identifiant de fichier Synco, posées le temps de construire la définition. */
let pdfImages: Record<string, PdfImage> = {};
const PAGE_W = 483;
const PAGE_H = 520;
/** Taille naturelle (1 px = 0,75 pt) si elle tient dans la page, sinon réduite à la page ; jamais agrandie. */
function imageBox(img: PdfImage): Pdf {
    const w = img.width * 0.75;
    const h = img.height * 0.75;
    return w > 0 && h > 0 && w <= PAGE_W && h <= PAGE_H ? { width: w, height: h } : { fit: [PAGE_W, PAGE_H] };
}
const imageKey = (n: JSONContent): string | null => {
    const m = typeof n.attrs?.src === 'string' ? /^synco:\/\/file\/([a-zA-Z0-9_-]{1,64})$/.exec(n.attrs.src) : null;
    return m && pdfImages[m[1]!] ? m[1]! : null;
};

function inlines(nodes: JSONContent[] | undefined): Inline[] {
    const out: Inline[] = [];
    for (const n of nodes ?? []) {
        if (n.type === 'hardBreak') { out.push('\n'); continue; }
        if (n.type === 'synRef') {
            const kind = String(n.attrs?.kind ?? '');
            const label = refLabel?.(kind, String(n.attrs?.id ?? '')) ?? 'référence';
            out.push({ text: `${kind === 'user' || kind === 'role' ? '@' : kind === 'thread' ? '#' : ''}${label}`, bold: true, color: LINK_COLOR });
            continue;
        }
        if (n.type === 'footnoteRef') { out.push({ text: String(n.attrs?.label ?? ''), sup: true, color: LINK_COLOR, fontSize: 7 }); continue; }
        if (n.type === 'image') { out.push({ text: `[Image${n.attrs?.alt ? ` : ${n.attrs.alt}` : ''}]`, color: MUTED, italics: true }); continue; }
        if (n.type !== 'text' || !n.text) continue;
        const run: Pdf = { text: n.text };
        if (hasMark(n, 'bold')) run.bold = true;
        if (hasMark(n, 'italic')) run.italics = true;
        if (hasMark(n, 'strike')) run.decoration = 'lineThrough';
        else if (hasMark(n, 'underline')) run.decoration = 'underline';
        if (hasMark(n, 'code')) {
            run.text = winAnsiSafe(n.text);
            run.font = 'Courier';
            run.background = CODE_FILL;
            run.fontSize = 9.5;
        }
        const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
        if (typeof href === 'string' && /^(https?:|mailto:)/i.test(href)) {
            run.link = href;
            run.color = LINK_COLOR;
            run.decoration = 'underline';
        }
        out.push(run);
    }
    return out;
}

const textOf = (n: JSONContent): string => n.text ?? kids(n).map(textOf).join('');

/** Encadré à bord gauche (citations, encadrés, blocs de code). */
function boxed(body: Pdf[], o: { bar?: string; fill?: string; pad?: number }): Pdf {
    const pad = o.pad ?? 8;
    return {
        table: { widths: ['*'], body: [[{ stack: body, ...(o.fill ? { fillColor: o.fill } : {}) }]] },
        layout: {
            hLineWidth: () => 0,
            vLineWidth: (i: number) => (i === 0 && o.bar ? 2.5 : 0),
            vLineColor: () => o.bar ?? RULE,
            paddingLeft: () => pad + 2,
            paddingRight: () => pad,
            paddingTop: () => pad - 2,
            paddingBottom: () => pad - 2,
        },
        margin: [0, 2, 0, 8],
    };
}

function checkbox(checked: boolean): Pdf {
    const box: Pdf[] = [{ type: 'rect', x: 0, y: 2.5, w: 8.5, h: 8.5, r: 1.5, lineWidth: 0.8, lineColor: checked ? '#059669' : '#9ca3af', ...(checked ? { color: '#059669' } : {}) }];
    if (checked) box.push({ type: 'polyline', points: [{ x: 2, y: 6.8 }, { x: 3.8, y: 8.6 }, { x: 6.8, y: 4.6 }], lineWidth: 1.2, lineColor: '#ffffff' });
    return { canvas: box, width: 14 };
}

/** Contenu d'un élément de liste ou d'une cellule : une ligne de texte si c'est un simple paragraphe. */
function itemBody(n: JSONContent): Pdf | Inline[] {
    const c = kids(n);
    if (c.length === 1 && c[0]!.type === 'paragraph') return { text: inlines(c[0]!.content), margin: [0, 0, 0, 2] };
    return { stack: blocks(c, true) };
}

function block(n: JSONContent, tight: boolean): Pdf | null {
    const gap = tight ? 2 : 6;
    switch (n.type) {
        case 'paragraph': {
            const c = kids(n);
            if (!c.some((k) => k.type === 'image' && imageKey(k))) return { text: c.length ? inlines(n.content) : ' ', margin: [0, 0, 0, gap] };
            // pdfmake ne place pas d'image dans une ligne de texte : le paragraphe est découpé autour d'elles.
            const parts: Pdf[] = [];
            let run: JSONContent[] = [];
            const flushRun = () => { if (run.some((k) => k.type !== 'text' || k.text?.trim())) parts.push({ text: inlines(run), margin: [0, 0, 0, 4] }); run = []; };
            for (const k of c) {
                const key = k.type === 'image' ? imageKey(k) : null;
                if (!key) { run.push(k); continue; }
                flushRun();
                parts.push({ image: key, ...imageBox(pdfImages[key]!), margin: [0, 2, 0, 6] });
            }
            flushRun();
            return { stack: parts, margin: [0, 0, 0, gap] };
        }
        case 'heading': {
            const level = Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6);
            return { text: inlines(n.content), style: `h${level}`, headlineLevel: level };
        }
        case 'bulletList':
            return { ul: kids(n).map(itemBody), margin: [0, 0, 0, gap] };
        case 'orderedList':
            return { ol: kids(n).map(itemBody), start: Number(n.attrs?.start) || 1, margin: [0, 0, 0, gap] };
        case 'taskList':
            return {
                stack: kids(n).map((item) => {
                    const checked = !!item.attrs?.checked;
                    const body = itemBody(item);
                    return { columns: [checkbox(checked), { width: '*', ...(checked ? { color: MUTED, decoration: 'lineThrough' } : {}), stack: [body] }], columnGap: 4 };
                }),
                margin: [0, 0, 0, gap],
            };
        case 'blockquote':
            return boxed(blocks(kids(n), true), { bar: RULE, pad: 6 });
        case 'callout': {
            const kind = isCalloutKind(n.attrs?.kind) ? n.attrs.kind : 'note';
            const meta = CALLOUT[kind];
            return boxed([{ text: meta.label, bold: true, color: meta.color, fontSize: 9, margin: [0, 0, 0, 3] }, ...blocks(kids(n), true)], { bar: meta.color, fill: meta.fill });
        }
        case 'codeBlock':
        case 'htmlBlock': {
            const label = n.type === 'htmlBlock' ? 'HTML' : (typeof n.attrs?.language === 'string' && n.attrs.language) || '';
            const code: Pdf = { text: winAnsiSafe(textOf(n).replace(/\n$/, '')) || ' ', font: 'Courier', fontSize: 8.5, lineHeight: 1.25, preserveLeadingSpaces: true };
            return boxed(label ? [{ text: label, fontSize: 7.5, color: MUTED, margin: [0, 0, 0, 3] }, code] : [code], { fill: CODE_FILL });
        }
        case 'horizontalRule':
            return { canvas: [{ type: 'line', x1: 0, y1: 0, x2: CONTENT_WIDTH, y2: 0, lineWidth: 0.6, lineColor: RULE }], margin: [0, 6, 0, 12] };
        case 'table': {
            const rows = kids(n).filter((r) => r.type === 'tableRow');
            if (rows.length === 0) return null;
            const cols = Math.max(...rows.map((r) => kids(r).length));
            let headerRows = 0;
            while (headerRows < rows.length && kids(rows[headerRows]!).every((c) => c.type === 'tableHeader')) headerRows++;
            const body = rows.map((r) => {
                const cells: Pdf[] = kids(r).map((c) => ({ stack: blocks(kids(c), true), ...(c.type === 'tableHeader' ? { bold: true, fillColor: CODE_FILL } : {}) }));
                while (cells.length < cols) cells.push({ text: '' });
                return cells;
            });
            return {
                table: { headerRows: headerRows < rows.length ? headerRows : 0, widths: pdfColumnWidths(n, cols), body, dontBreakRows: true },
                layout: { hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => RULE, vLineColor: () => RULE, paddingTop: () => 4, paddingBottom: () => 2 },
                margin: [0, 2, 0, 10],
            };
        }
        case 'image':
            return { text: inlines([n]), margin: [0, 0, 0, gap] };
        case 'footnoteDef':
            return { text: [{ text: `${String(n.attrs?.label ?? '')}. `, bold: true, color: LINK_COLOR }, ...inlines(n.content)], fontSize: 9, color: '#3f3f46', margin: [0, 0, 0, 3] };
        case 'frontMatter':
            return null; // métadonnées du fichier, pas du contenu à lire
        default:
            return kids(n).length ? { stack: blocks(kids(n), tight) } : null;
    }
}

function blocks(nodes: JSONContent[], tight = false): Pdf[] {
    const out: Pdf[] = [];
    for (const n of nodes) { const b = block(n, tight); if (b) out.push(b); }
    return out;
}

/** `title:` du front matter s'il y en a un, sinon le nom du fichier. */
export function documentTitle(doc: JSONContent, fileName: string): string {
    const fm = kids(doc).find((n) => n.type === 'frontMatter');
    const m = fm ? /^title:\s*["']?(.+?)["']?\s*$/m.exec(textOf(fm)) : null;
    return m?.[1] || fileName.replace(/\.(md|markdown)$/i, '');
}

export function docToPdfDefinition(doc: JSONContent, fileName: string, labels?: RefLabelFn, images: Record<string, PdfImage> = {}): Pdf {
    refLabel = labels;
    pdfImages = images;
    try {
        const def = buildDefinition(doc, fileName);
        if (Object.keys(images).length) def.images = Object.fromEntries(Object.entries(images).map(([k, v]) => [k, v.data]));
        return def;
    } finally {
        refLabel = undefined;
        pdfImages = {};
    }
}

function buildDefinition(doc: JSONContent, fileName: string): Pdf {
    return {
        info: { title: documentTitle(doc, fileName), creator: 'Synco' },
        pageSize: 'A4',
        pageMargins: [56, 56, 56, 60],
        content: blocks(kids(doc)),
        footer: (page: number, pages: number) => (pages > 1 ? { text: `${page} / ${pages}`, alignment: 'center', fontSize: 8, color: MUTED, margin: [0, 24, 0, 0] } : null),
        // Un titre ne reste jamais seul en bas de page.
        pageBreakBefore: (node: { headlineLevel?: number; startPosition: { verticalRatio: number } }, following: unknown[]) =>
            !!node.headlineLevel && following.length > 0 && node.startPosition.verticalRatio > 0.88,
        defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.3, color: '#18181b' },
        styles: {
            h1: { fontSize: 20, bold: true, margin: [0, 6, 0, 8] },
            h2: { fontSize: 15.5, bold: true, margin: [0, 10, 0, 6] },
            h3: { fontSize: 13, bold: true, margin: [0, 8, 0, 4] },
            h4: { fontSize: 11.5, bold: true, margin: [0, 6, 0, 3] },
            h5: { fontSize: 10.5, bold: true, margin: [0, 6, 0, 3] },
            h6: { fontSize: 10.5, bold: true, color: MUTED, margin: [0, 6, 0, 3] },
        },
    };
}

/**
 * Largeurs des colonnes : celles réglées dans l'éditeur (pixels → points), le reste se partage la place.
 * Trop large pour la page : tout est réduit dans la même proportion, comme à l'écran en pages A4.
 */
function pdfColumnWidths(table: JSONContent, cols: number): (number | '*')[] {
    const set = tableColumnWidths(table);
    if (!set) return Array(cols).fill('*');
    const pts = Array.from({ length: cols }, (_, i) => (set[i] ? set[i]! * 0.75 : null));
    const fixed = pts.reduce<number>((sum, w) => sum + (w ?? 0), 0);
    const autos = pts.filter((w) => w === null).length;
    // pdfmake ajoute 4 pt de marge de chaque côté de chaque cellule, plus les traits ; une colonne automatique garde 60 pt.
    const room = CONTENT_WIDTH - cols * 9 - autos * 60;
    const scale = fixed > room ? Math.max(0.1, room / fixed) : 1;
    return pts.map((w) => (w === null ? '*' : Math.floor(w * scale)));
}

export function pdfFileName(fileName: string): string {
    return `${fileName.replace(/\.(md|markdown)$/i, '') || 'document'}.pdf`;
}

let loading: Promise<typeof import('pdfmake/build/pdfmake').default> | null = null;
function loadPdfMake() {
    loading ??= (async () => {
        const [{ default: pdfMake }, { default: vfs }, { default: courier }] = await Promise.all([
            import('pdfmake/build/pdfmake'),
            import('pdfmake/build/vfs_fonts'),
            import('pdfmake/build/standard-fonts/Courier'),
        ]);
        // Rien ne se télécharge pendant la mise en page : le document reste sur l'appareil.
        pdfMake.setUrlAccessPolicy(() => false);
        pdfMake.addVirtualFileSystem(vfs);
        pdfMake.addFontContainer(courier);
        pdfMake.addFonts({ Roboto: { normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf', italics: 'Roboto-Italic.ttf', bolditalics: 'Roboto-MediumItalic.ttf' } });
        return pdfMake;
    })().catch((e) => { loading = null; throw e; });
    return loading;
}

export async function docToPdfBlob(doc: JSONContent, fileName: string, labels?: RefLabelFn, images?: Record<string, PdfImage>): Promise<Blob> {
    const pdfMake = await loadPdfMake();
    return pdfMake.createPdf(docToPdfDefinition(doc, fileName, labels, images)).getBlob();
}
