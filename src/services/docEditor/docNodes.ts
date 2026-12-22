/**
 * Blocs propres aux fichiers Markdown que Tiptap ne connaît pas : ils sont gardés à l'identique dans le fichier.
 *
 *   frontMatter  en-tête YAML `---` … `---` (premier bloc seulement), édité comme du texte brut ;
 *   callout      alerte GitHub `> [!NOTE]` (note, astuce, important, attention, danger) ;
 *   htmlBlock    bloc HTML brut, affiché comme du code et jamais interprété (pas de HTML actif dans un document).
 */
import { Node, mergeAttributes, type JSONContent } from '@tiptap/core';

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
