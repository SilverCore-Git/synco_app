/**
 * Export HTML d'un document, fait sur l'appareil comme le PDF. Le résultat est une page autonome : styles en
 * ligne, images intégrées en data: URL, références Synco réduites à leur libellé, aucun script et aucune
 * ressource distante. Le HTML brut du Markdown est montré comme du code, jamais interprété.
 */
import type { JSONContent } from '@tiptap/core';
import { isCalloutKind } from './docNodes';
import { CALLOUT, documentTitle, type RefLabelFn } from './docPdf';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]!);

const kids = (n: JSONContent): JSONContent[] => n.content ?? [];
const textOf = (n: JSONContent): string => n.text ?? kids(n).map(textOf).join('');
const SAFE_HREF = /^(https?:|mailto:)/i;
const SYNCO_IMAGE = /^synco:\/\/file\/([a-zA-Z0-9_-]{1,64})$/;
const footnoteId = (label: unknown) => `fn-${String(label ?? '').replace(/[^\w-]/g, '_')}`;

interface Ctx { labels?: RefLabelFn; images: Record<string, string> }

function image(n: JSONContent, ctx: Ctx): string {
    const src = typeof n.attrs?.src === 'string' ? n.attrs.src : '';
    const alt = typeof n.attrs?.alt === 'string' ? n.attrs.alt : '';
    const id = SYNCO_IMAGE.exec(src)?.[1];
    const data = id ? ctx.images[id] : /^https:/i.test(src) ? src : undefined;
    if (!data) return `<span class="missing">[Image${alt ? ` : ${escapeHtml(alt)}` : ''}]</span>`;
    return `<img src="${escapeHtml(data)}" alt="${escapeHtml(alt)}">`;
}

function inlines(nodes: JSONContent[] | undefined, ctx: Ctx): string {
    let out = '';
    for (const n of nodes ?? []) {
        switch (n.type) {
            case 'hardBreak': out += '<br>'; continue;
            case 'image': out += image(n, ctx); continue;
            case 'footnoteRef': {
                const label = String(n.attrs?.label ?? '');
                out += `<sup class="fnref"><a href="#${footnoteId(label)}">${escapeHtml(label)}</a></sup>`;
                continue;
            }
            case 'synRef': {
                const kind = String(n.attrs?.kind ?? '');
                const label = ctx.labels?.(kind, String(n.attrs?.id ?? '')) ?? 'référence';
                const prefix = kind === 'user' || kind === 'role' ? '@' : kind === 'thread' ? '#' : '';
                out += `<span class="ref">${escapeHtml(prefix + label)}</span>`;
                continue;
            }
            case 'text': break;
            default: continue;
        }
        if (!n.text) continue;
        let html = escapeHtml(n.text);
        const has = (t: string) => n.marks?.some((m) => m.type === t);
        if (has('code')) html = `<code>${html}</code>`;
        if (has('bold')) html = `<strong>${html}</strong>`;
        if (has('italic')) html = `<em>${html}</em>`;
        if (has('underline')) html = `<u>${html}</u>`;
        if (has('strike')) html = `<s>${html}</s>`;
        const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href;
        if (typeof href === 'string' && SAFE_HREF.test(href)) html = `<a href="${escapeHtml(href)}">${html}</a>`;
        out += html;
    }
    return out;
}

function listItem(n: JSONContent, ctx: Ctx): string {
    const c = kids(n);
    return c.length === 1 && c[0]!.type === 'paragraph' ? inlines(c[0]!.content, ctx) : blocks(c, ctx);
}

function block(n: JSONContent, ctx: Ctx): string {
    switch (n.type) {
        case 'paragraph': return `<p>${inlines(n.content, ctx)}</p>`;
        case 'heading': {
            const l = Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6);
            return `<h${l}>${inlines(n.content, ctx)}</h${l}>`;
        }
        case 'bulletList': return `<ul>${kids(n).map((i) => `<li>${listItem(i, ctx)}</li>`).join('')}</ul>`;
        case 'orderedList': {
            const start = Number(n.attrs?.start) || 1;
            return `<ol${start !== 1 ? ` start="${start}"` : ''}>${kids(n).map((i) => `<li>${listItem(i, ctx)}</li>`).join('')}</ol>`;
        }
        case 'taskList':
            return `<ul class="tasks">${kids(n).map((i) => {
                const done = !!i.attrs?.checked;
                return `<li${done ? ' class="done"' : ''}><input type="checkbox" disabled${done ? ' checked' : ''}> <div>${listItem(i, ctx)}</div></li>`;
            }).join('')}</ul>`;
        case 'blockquote': return `<blockquote>${blocks(kids(n), ctx)}</blockquote>`;
        case 'callout': {
            const kind = isCalloutKind(n.attrs?.kind) ? n.attrs.kind : 'note';
            const m = CALLOUT[kind];
            return `<aside class="callout" style="border-color:${m.color};background:${m.fill}"><strong style="color:${m.color}">${m.label}</strong>${blocks(kids(n), ctx)}</aside>`;
        }
        case 'codeBlock':
        case 'htmlBlock': {
            const lang = n.type === 'htmlBlock' ? 'html' : typeof n.attrs?.language === 'string' ? n.attrs.language : '';
            return `<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}><code>${escapeHtml(textOf(n).replace(/\n$/, ''))}</code></pre>`;
        }
        case 'horizontalRule': return '<hr>';
        case 'table': {
            const rows = kids(n).filter((r) => r.type === 'tableRow');
            if (!rows.length) return '';
            return `<table>${rows.map((r) => `<tr>${kids(r).map((c) => {
                const tag = c.type === 'tableHeader' ? 'th' : 'td';
                return `<${tag}>${listItem(c, ctx)}</${tag}>`;
            }).join('')}</tr>`).join('')}</table>`;
        }
        case 'image': return `<p>${image(n, ctx)}</p>`;
        case 'footnoteDef': return ''; // regroupées en fin de document
        case 'frontMatter': return '';
        default: return blocks(kids(n), ctx);
    }
}

function blocks(nodes: JSONContent[], ctx: Ctx): string {
    return nodes.map((n) => block(n, ctx)).join('');
}

const CSS = `
:root{color-scheme:light}
body{margin:0;background:#fff;color:#18181b;font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:46rem;margin:0 auto;padding:3rem 1.5rem 4rem}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.6em 0 .5em}
h1{font-size:2rem}h2{font-size:1.5rem}h3{font-size:1.25rem}h4,h5{font-size:1.05rem}h6{font-size:1rem;color:#6b7280}
main>:first-child{margin-top:0}
p{margin:.5em 0}
a{color:#2563eb}
img{max-width:100%;height:auto;border-radius:6px;vertical-align:middle}
code{font:.88em ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f4f4f5;padding:.1em .35em;border-radius:4px}
pre{background:#f4f4f5;padding:1rem;border-radius:8px;overflow-x:auto;line-height:1.45}
pre code{background:none;padding:0}
blockquote{margin:1em 0;padding:.1em 1em;border-left:3px solid #d4d4d8;color:#3f3f46}
.callout{margin:1em 0;padding:.75em 1em;border-left:3px solid;border-radius:6px}
.callout>strong{display:block;font-size:.85em}
table{border-collapse:collapse;margin:1em 0;width:100%}
th,td{border:1px solid #d4d4d8;padding:.4em .6em;text-align:left;vertical-align:top}
th{background:#f4f4f5}
td>p,th>p{margin:0}
li>p{margin:.15em 0}
li>ul,li>ol{margin:.15em 0}
hr{border:0;border-top:1px solid #d4d4d8;margin:2em 0}
ul.tasks{list-style:none;padding-left:.2em}
ul.tasks li{display:flex;gap:.5em;align-items:baseline}
ul.tasks li.done>div{color:#6b7280;text-decoration:line-through}
.ref{color:#2563eb;font-weight:600}
.missing{color:#6b7280;font-style:italic}
.fnref a{text-decoration:none}
.footnotes{margin-top:3rem;font-size:.9em;color:#3f3f46}
.footnotes ol{padding-left:1.4em}
@media print{main{padding:0}}
`;

/** Page HTML autonome du document. `images` : data: URL par identifiant de fichier Synco. */
export function docToHtml(doc: JSONContent, fileName: string, labels?: RefLabelFn, images: Record<string, string> = {}): string {
    const ctx: Ctx = { labels, images };
    const body = blocks(kids(doc), ctx);
    const notes = kids(doc).filter((n) => n.type === 'footnoteDef');
    const footnotes = notes.length
        ? `<section class="footnotes"><hr><ol>${notes.map((n) => `<li id="${footnoteId(n.attrs?.label)}" value="${Number(n.attrs?.label) || ''}">${inlines(n.content, ctx)}</li>`).join('').replace(/ value=""/g, '')}</ol></section>`
        : '';
    const title = escapeHtml(documentTitle(doc, fileName));
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; style-src 'unsafe-inline'">
<meta name="generator" content="Synco">
<title>${title}</title>
<style>${CSS}</style>
</head>
<body>
<main>
${body}${footnotes}
</main>
</body>
</html>
`;
}

export function htmlFileName(fileName: string): string {
    return `${fileName.replace(/\.(md|markdown)$/i, '') || 'document'}.html`;
}
