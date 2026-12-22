/**
 * Collage de Markdown : un texte brut qui ressemble à du Markdown (copié d'un éditeur de code, d'un terminal,
 * d'un fichier .md…) devient des blocs mis en forme au lieu d'arriver avec ses `#` et ses `**`.
 * Un collage riche (HTML d'une page web, de Notion, de Docs) garde le comportement de Tiptap ; Ctrl+Maj+V colle
 * toujours en texte brut ; rien ne change dans un bloc de code.
 */
import { Extension, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Slice, type Schema } from '@tiptap/pm/model';
import { markdownToDocJSON } from './docMarkdown';

const BLOCK_SIGNS = [
    /^#{1,6}\s+\S/m, // titre
    /^\s*[-*+]\s+\[[ xX]\]\s/m, // tâche
    /^\s*(?:[-*+]|\d{1,3}[.)])\s+\S/m, // liste
    /^\s*(?:```|~~~)/m, // bloc de code
    /^>\s?\S/m, // citation, encadré
    /^\|.+\|\s*\n\|?\s*:?-{3,}/m, // tableau
    /^\[\^[^\]\s]+\]:/m, // définition de note
    /^(?:-{3,}|\*{3,}|_{3,})\s*$/m, // séparateur
];
const INLINE_SIGNS = [
    /\*\*[^*\n]+\*\*/, // gras
    /(?:^|[^\w])__[^_\n]+__(?:[^\w]|$)/,
    /~~[^~\n]+~~/, // barré
    /`[^`\n]+`/, // code
    /\[[^\]\n]+\]\((?:https?:|mailto:|#|\/)[^)\s]*\)/, // lien
    /\[\^[^\]\s]+\]/, // appel de note
];

export function looksLikeMarkdown(text: string): boolean {
    const t = text.replace(/\r\n?/g, '\n');
    if (!t.trim()) return false;
    return BLOCK_SIGNS.some((r) => r.test(t)) || INLINE_SIGNS.some((r) => r.test(t));
}

/** Blocs à insérer pour un texte Markdown ; un en-tête YAML collé au milieu devient un bloc de code. */
export function markdownSlice(text: string, schema: Schema): Slice {
    const json = markdownToDocJSON(text);
    const content: JSONContent[] = (json.content ?? []).map((n) => (n.type === 'frontMatter'
        ? { type: 'codeBlock', attrs: { language: 'yaml' }, content: n.content }
        : n));
    const doc = schema.nodeFromJSON({ type: 'doc', content });
    return Slice.maxOpen(doc.content);
}

export const markdownPasteKey = new PluginKey('docMarkdownPaste');

export const MarkdownPaste = Extension.create({
    name: 'docMarkdownPaste',
    addProseMirrorPlugins() {
        return [new Plugin({
            key: markdownPasteKey,
            props: {
                handlePaste(view, event) {
                    const data = event.clipboardData;
                    if (!view.editable || !data) return false;
                    if ((view as unknown as { input?: { shiftKey?: boolean } }).input?.shiftKey) return false; // Ctrl+Maj+V
                    const text = data.getData('text/plain');
                    if (!text) return false;
                    const fromCodeEditor = data.types.includes('vscode-editor-data');
                    if (data.getData('text/html') && !fromCodeEditor) return false;
                    if (view.state.selection.$from.parent.type.spec.code) return false;
                    if (!looksLikeMarkdown(text)) return false;
                    let slice: Slice;
                    try {
                        slice = markdownSlice(text, view.state.schema);
                    } catch {
                        return false;
                    }
                    view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
                    return true;
                },
            },
        })];
    },
});
