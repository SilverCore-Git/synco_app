/**
 * Markdown ⇄ document de l'éditeur, avec ce que @tiptap/markdown ne fait pas seul :
 *   - en-tête YAML (frontmatter) gardé tel quel en premier bloc ;
 *   - alertes GitHub `> [!NOTE]` lues comme des callouts ;
 *   - pas plus d'une ligne vide d'affilée hors blocs de code (le sérialiseur en ajoute autour des tableaux) ;
 *   - largeur des colonnes des tableaux, dans un commentaire `synco:cols` juste avant eux (docTableWidths.ts).
 */
import type { JSONContent } from '@tiptap/core';
import { docTools } from './docSchema';
import { applyColumnWidths } from './docTableWidths';

const FRONT_MATTER = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

/** Citation dont le premier paragraphe commence par `[!TYPE]` : callout de ce type, sans le marqueur. */
function toCallout(node: JSONContent): JSONContent | null {
    const first = node.content?.[0];
    const text = first?.type === 'paragraph' ? first.content?.[0] : undefined;
    if (!first || text?.type !== 'text' || text.marks?.length) return null;
    const m = ALERT.exec(text.text ?? '');
    if (!m) return null;
    const rest = (text.text ?? '').slice(m[0].length);
    let inline = [...(first.content ?? [])];
    if (rest) inline[0] = { ...text, text: rest };
    else inline = inline.slice(1);
    // Un saut de ligne laissé en tête par le marqueur n'est pas du contenu.
    if (inline[0]?.type === 'hardBreak') inline = inline.slice(1);
    const blocks = [...(inline.length ? [{ ...first, content: inline }] : []), ...(node.content ?? []).slice(1)];
    return { type: 'callout', attrs: { kind: m[1]!.toLowerCase() }, content: blocks.length ? blocks : [{ type: 'paragraph' }] };
}

function convertAlerts(nodes: JSONContent[] | undefined): JSONContent[] | undefined {
    return nodes?.map((n) => {
        const content = convertAlerts(n.content);
        const node = content ? { ...n, content } : n;
        return (node.type === 'blockquote' && toCallout(node)) || node;
    });
}

export function markdownToDocJSON(markdown: string): JSONContent {
    const source = markdown.replace(/\r\n?/g, '\n');
    const fm = FRONT_MATTER.exec(source);
    const body = fm ? source.slice(fm[0].length) : source.replace(/^\uFEFF/, '');
    const parsed = docTools().manager.parse(body);
    const content = applyColumnWidths(wrapLooseImages(convertAlerts(parsed.content) ?? []));
    if (fm) content.unshift({ type: 'frontMatter', content: fm[1] ? [{ type: 'text', text: fm[1] }] : [] });
    return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

const INLINE_PARENTS = new Set(['paragraph', 'heading', 'footnoteDef', 'codeBlock', 'frontMatter', 'htmlBlock']);

/** Une image est en ligne : seule à la place d'un bloc (`![]()` sur sa ligne), elle va dans un paragraphe. */
function wrapLooseImages(nodes: JSONContent[]): JSONContent[] {
    return nodes.map((n) => {
        if (n.type === 'image') return { type: 'paragraph', content: [n] };
        if (n.content && !INLINE_PARENTS.has(n.type ?? '')) return { ...n, content: wrapLooseImages(n.content) };
        return n;
    });
}

/** Plus de deux sauts de ligne d'affilée ramenés à deux, sauf dans les blocs de code délimités. */
export function collapseBlankLines(markdown: string): string {
    const out: string[] = [];
    let fence: string | null = null;
    let blank = 0;
    for (const line of markdown.split('\n')) {
        const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
        if (fence) {
            out.push(line);
            if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = null;
            continue;
        }
        if (marker) fence = marker;
        if (line.trim() === '') {
            if (++blank > 1) continue;
        } else blank = 0;
        out.push(line);
    }
    return out.join('\n');
}

export function docJSONToMarkdown(doc: JSONContent): string {
    const md = collapseBlankLines(docTools().manager.serialize(doc)).replace(/^\n+/, '').replace(/\n+$/, '');
    return md ? `${md}\n` : '';
}
