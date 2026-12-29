/**
 * Blocs propres aux fichiers Markdown que Tiptap ne connaît pas : ils sont gardés à l'identique dans le fichier.
 *
 *   frontMatter  en-tête YAML `---` … `---` (premier bloc seulement), édité comme du texte brut ;
 *   callout      alerte GitHub `> [!NOTE]` (note, astuce, important, attention, danger) ;
 *   htmlBlock    bloc HTML brut, affiché comme du code et jamais interprété (pas de HTML actif dans un document) ;
 *   footnoteRef  appel de note `[^1]` (dans le texte) ;
 *   footnoteDef  définition de note `[^1]: texte` (un bloc, en général en fin de document) ;
 *   synRef       référence Synco, écrite avec les jetons des messages : `<@:id>` (personne), `<role:id>`, `<#:id>`
 *                (salon), `<task:id>`, `<file:id>`, `<folder:id>` ; plus `<space:id>` (espace), propre aux documents.
 */
import { Node, mergeAttributes, type JSONContent } from '@tiptap/core';
import { buildReferenceToken, type ReferenceKind } from '@/composables/useReferences';

export const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const;
export type CalloutKind = typeof CALLOUT_KINDS[number];
export const isCalloutKind = (v: unknown): v is CalloutKind => typeof v === 'string' && (CALLOUT_KINDS as readonly string[]).includes(v);

/** Texte brut d'un bloc de code (texte sans marque). */
const plainText = (node: JSONContent): string => (node.content ?? []).map((c) => c.text ?? '').join('');

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        callout: {
            /** Encadre les blocs sélectionnés dans un callout du type donné. */
            setCallout: (kind: CalloutKind) => ReturnType;
            /** Change le type du callout qui contient la sélection. */
            setCalloutKind: (kind: CalloutKind) => ReturnType;
        };
    }
}

/** Préfixe chaque ligne (lignes vides comprises) comme une citation Markdown. */
const quoteLines = (text: string): string => text.split('\n').map((l) => (l.trim() === '' ? '>' : `> ${l}`)).join('\n');

export const FrontMatter = Node.create({
    name: 'frontMatter',
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    isolating: true,
    parseHTML: () => [{ tag: 'pre[data-type="front-matter"]', preserveWhitespace: 'full' }],
    renderHTML: ({ HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, { 'data-type': 'front-matter', class: 'doc-front-matter' }), ['code', 0]],
    renderMarkdown: (node) => `---\n${plainText(node)}\n---`,
});

export const Callout = Node.create({
    name: 'callout',
    group: 'block',
    content: 'block+',
    defining: true,
    addAttributes: () => ({
        kind: {
            default: 'note' as CalloutKind,
            parseHTML: (el) => (isCalloutKind(el.getAttribute('data-kind')) ? el.getAttribute('data-kind') : 'note'),
            renderHTML: (attrs) => ({ 'data-kind': isCalloutKind(attrs.kind) ? attrs.kind : 'note' }),
        },
    }),
    addCommands() {
        return {
            setCallout: (kind) => ({ commands }) => commands.wrapIn(this.name, { kind }),
            setCalloutKind: (kind) => ({ commands }) => commands.updateAttributes(this.name, { kind }),
        };
    },
    parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
    renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'doc-callout' }), 0],
    renderMarkdown: (node, h) => {
        const kind = isCalloutKind(node.attrs?.kind) ? node.attrs.kind : 'note';
        const body = (node.content ?? []).map((child: JSONContent, i: number) => h.renderChild?.(child, i) ?? h.renderChildren([child])).join('\n\n');
        return `> [!${kind.toUpperCase()}]\n${quoteLines(body)}`;
    },
});

export const HtmlBlock = Node.create({
    name: 'htmlBlock',
    group: 'block',
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    isolating: true,
    // Bloc HTML de marked (hors ligne) : gardé tel quel au lieu d'être interprété ou échappé.
    markdownTokenName: 'html',
    parseMarkdown: (token, helpers) => {
        if (!token.block) return [];
        const raw = String(token.raw ?? token.text ?? '').replace(/\n+$/, '');
        if (!raw.trim()) return [];
        return helpers.createNode('htmlBlock', undefined, [{ type: 'text', text: raw }]);
    },
    parseHTML: () => [{ tag: 'pre[data-type="html-block"]', preserveWhitespace: 'full' }],
    renderHTML: ({ HTMLAttributes }) => ['pre', mergeAttributes(HTMLAttributes, { 'data-type': 'html-block', class: 'doc-html-block' }), ['code', 0]],
    renderMarkdown: (node) => plainText(node),
});

/** Étiquette de note : `[^1]`, `[^note-a]`… (sans espace ni crochet). */
export const FOOTNOTE_LABEL = /^[^\]\s^]{1,40}$/;
const cleanLabel = (v: unknown): string => (typeof v === 'string' && FOOTNOTE_LABEL.test(v) ? v : '1');

export const FootnoteRef = Node.create({
    name: 'footnoteRef',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({
        label: {
            default: '1',
            parseHTML: (el) => cleanLabel(el.getAttribute('data-label')),
            renderHTML: (attrs) => ({ 'data-label': cleanLabel(attrs.label) }),
        },
    }),
    markdownTokenizer: {
        name: 'footnoteRef',
        level: 'inline',
        start: (src: string) => src.indexOf('[^'),
        tokenize: (src: string) => {
            const m = /^\[\^([^\]\s^]{1,40})\](?!:)/.exec(src);
            return m ? { type: 'footnoteRef', raw: m[0], label: m[1] } : undefined;
        },
    },
    parseMarkdown: (token, helpers) => helpers.createNode('footnoteRef', { label: cleanLabel(token.label) }),
    renderMarkdown: (node) => `[^${cleanLabel(node.attrs?.label)}]`,
    parseHTML: () => [{ tag: 'sup[data-type="footnote-ref"]' }],
    renderHTML: ({ node, HTMLAttributes }) => ['sup', mergeAttributes(HTMLAttributes, { 'data-type': 'footnote-ref', class: 'doc-footnote-ref' }), cleanLabel(node.attrs.label)],
    renderText: ({ node }) => `[^${cleanLabel(node.attrs.label)}]`,
});

export const FootnoteDef = Node.create({
    name: 'footnoteDef',
    group: 'block',
    content: 'inline*',
    defining: true,
    addAttributes: () => ({
        label: {
            default: '1',
            parseHTML: (el) => cleanLabel(el.getAttribute('data-label')),
            renderHTML: (attrs) => ({ 'data-label': cleanLabel(attrs.label) }),
        },
    }),
    markdownTokenizer: {
        name: 'footnoteDef',
        level: 'block',
        start: (src: string) => { const m = /^\[\^[^\]\s^]{1,40}\]:/m.exec(src); return m ? m.index : -1; },
        tokenize: (src, _tokens, h) => {
            // Première ligne, puis les lignes de suite indentées (une note sur plusieurs lignes devient une seule ligne).
            const m = /^\[\^([^\]\s^]{1,40})\]:[ \t]*([^\n]*(?:\n(?: {2,}|\t)[^\n]*)*)(?:\n|$)/.exec(src);
            if (!m) return undefined;
            const text = m[2]!.split('\n').map((l) => l.trim()).filter(Boolean).join(' ');
            return { type: 'footnoteDef', raw: m[0], label: m[1], tokens: h.inlineTokens(text) };
        },
    },
    parseMarkdown: (token, helpers) => helpers.createNode('footnoteDef', { label: cleanLabel(token.label) }, helpers.parseInline(token.tokens ?? [])),
    renderMarkdown: (node, h) => `[^${cleanLabel(node.attrs?.label)}]: ${h.renderChildren(node.content ?? []).replace(/\n+/g, ' ')}`,
    parseHTML: () => [{ tag: 'div[data-type="footnote-def"]' }],
    renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'footnote-def', class: 'doc-footnote-def' }), 0],
});

/** Prochaine étiquette numérique libre du document. */
export function nextFootnoteLabel(doc: { descendants: (f: (n: { type: { name: string }; attrs: Record<string, unknown> }) => void) => void }): string {
    let max = 0;
    doc.descendants((n) => {
        if (n.type.name !== 'footnoteRef' && n.type.name !== 'footnoteDef') return;
        const v = Number(n.attrs.label);
        if (Number.isInteger(v) && v > max) max = v;
    });
    return String(max + 1);
}

/** Ce qu'un document peut citer : les références des messages, plus les espaces. */
export type DocRefKind = ReferenceKind | 'space';
const REF_PREFIX_KIND: Record<string, DocRefKind> = { '@': 'user', '#': 'thread', task: 'task', file: 'file', folder: 'folder', role: 'role', space: 'space' };
const REF_KINDS = new Set<string>(Object.values(REF_PREFIX_KIND));
const REF_ID = /^[a-zA-Z0-9_-]{1,64}$/;
export const isRefKind = (v: unknown): v is DocRefKind => typeof v === 'string' && REF_KINDS.has(v);
export const docRefToken = (kind: DocRefKind, id: string): string => (kind === 'space' ? `<space:${id}>` : buildReferenceToken(kind, id));
const refToken = (attrs: Record<string, unknown> | undefined): string =>
    (isRefKind(attrs?.kind) && typeof attrs.id === 'string' && REF_ID.test(attrs.id) ? docRefToken(attrs.kind, attrs.id) : '');

export const SynRef = Node.create({
    name: 'synRef',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({
        kind: {
            default: 'user' as DocRefKind,
            parseHTML: (el) => (isRefKind(el.getAttribute('data-kind')) ? el.getAttribute('data-kind') : 'user'),
            renderHTML: (attrs) => ({ 'data-kind': attrs.kind }),
        },
        id: {
            default: '',
            parseHTML: (el) => { const v = el.getAttribute('data-id') ?? ''; return REF_ID.test(v) ? v : ''; },
            renderHTML: (attrs) => ({ 'data-id': attrs.id }),
        },
    }),
    markdownTokenizer: {
        name: 'synRef',
        level: 'inline',
        start: (src: string) => src.search(/<(?:@|#|task|file|folder|role|space):/),
        tokenize: (src: string) => {
            const m = /^<(@|#|task|file|folder|role|space):([a-zA-Z0-9_-]{1,64})>/.exec(src);
            return m ? { type: 'synRef', raw: m[0], kind: REF_PREFIX_KIND[m[1]!], id: m[2] } : undefined;
        },
    },
    parseMarkdown: (token, helpers) => helpers.createNode('synRef', { kind: token.kind, id: token.id }),
    renderMarkdown: (node) => refToken(node.attrs),
    parseHTML: () => [{ tag: 'span[data-type="syn-ref"]' }],
    renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'syn-ref', class: 'doc-ref' }), refToken(node.attrs)],
    renderText: ({ node }) => refToken(node.attrs),
});
