/**
 * Schéma des documents Markdown édités en place (DocEditor.vue) : la même liste d'extensions sert à l'éditeur,
 * à la lecture et à l'écriture du Markdown hors éditeur (docSeed.ts), pour que tout le monde produise
 * exactement le même document à partir du même fichier.
 */
import { getSchema, markInputRule, type AnyExtension } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { Code } from '@tiptap/extension-code';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import { Callout, FootnoteDef, FootnoteRef, FrontMatter, HtmlBlock, SynRef } from './docNodes';
import { DocTable } from './docTableWidths';
import { editorLowlight } from './docCodeHighlight';

/** Fragment Yjs qui porte le document. */
export const DOC_FRAGMENT = 'doc';

/**
 * « ``texte`` » met aussi le texte en code (en plus du « `texte` » d'origine) : un code en ligne qui contient lui-même
 * un accent grave s'écrit ainsi en Markdown, et c'est la saisie à laquelle on s'attend après les ``` des blocs.
 */
export const doubleBacktickCode = (text: string): { index: number; text: string; replaceWith: string } | null => {
    const m = /``([^`]+)``$/.exec(text);
    if (!m || (m.index > 0 && text[m.index - 1] === '`')) return null;
    return { index: m.index, text: m[0], replaceWith: m[1]! };
};

const DocCode = Code.extend({
    addInputRules() {
        return [...(this.parent?.() ?? []), markInputRule({ find: doubleBacktickCode, type: this.type })];
    },
});

/** Liens que l'éditeur accepte de créer ou d'ouvrir (même règle que l'aperçu Markdown). */
export const isAllowedDocUrl = (url: string): boolean => /^(https?:|mailto:|#|\/(?!\/))/i.test(url.trim());

export function docExtensions(): AnyExtension[] {
    return [
        StarterKit.configure({
            // L'historique est celui de Yjs (extension Collaboration) : annuler ne défait que ses propres changements.
            undoRedo: false,
            // Le paragraphe ajouté en fin de document par chaque client à l'ouverture serait dupliqué à plusieurs.
            trailingNode: false,
            // Remplacés plus bas : code en ligne (règle « ``texte`` ») et blocs colorés.
            code: false,
            codeBlock: false,
            link: {
                openOnClick: false,
                autolink: true,
                defaultProtocol: 'https',
                isAllowedUri: (url) => isAllowedDocUrl(url),
                HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
            },
        }),
        DocCode,
        // Coloration (lowlight) ; sans langage choisi, il est détecté (docCodeHighlight.ts).
        CodeBlockLowlight.configure({ lowlight: editorLowlight, defaultLanguage: null, enableTabIndentation: true }),
        TaskList,
        TaskItem.configure({ nested: true }),
        // Colonnes redimensionnables ; largeurs gardées dans le Markdown (docTableWidths.ts).
        TableKit.configure({ table: false }),
        DocTable.configure({ resizable: true, cellMinWidth: 60, handleWidth: 6, lastColumnResizable: true }),
        Image.configure({ inline: true, allowBase64: false }),
        FrontMatter,
        Callout,
        HtmlBlock,
        FootnoteRef,
        FootnoteDef,
        SynRef,
        Markdown.configure({ indentation: { style: 'space', size: 2 } }),
    ];
}

let cached: { schema: Schema; manager: MarkdownManager } | null = null;

/** Schéma et convertisseur Markdown hors éditeur (construits une fois). */
export function docTools(): { schema: Schema; manager: MarkdownManager } {
    if (!cached) {
        const extensions = docExtensions();
        cached = { schema: getSchema(extensions), manager: new MarkdownManager({ extensions, indentation: { style: 'space', size: 2 } }) };
    }
    return cached;
}
