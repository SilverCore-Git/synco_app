/**
 * Schéma des documents Markdown édités en place (DocEditor.vue) : la même liste d'extensions sert à l'éditeur,
 * à la lecture et à l'écriture du Markdown hors éditeur (docSeed.ts), pour que tout le monde produise
 * exactement le même document à partir du même fichier.
 */
import { getSchema, type AnyExtension } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { Markdown, MarkdownManager } from '@tiptap/markdown';
import { Callout, FootnoteDef, FootnoteRef, FrontMatter, HtmlBlock, SynRef } from './docNodes';
import { DocTable } from './docTableWidths';

/** Fragment Yjs qui porte le document. */
export const DOC_FRAGMENT = 'doc';

/** Liens que l'éditeur accepte de créer ou d'ouvrir (même règle que l'aperçu Markdown). */
export const isAllowedDocUrl = (url: string): boolean => /^(https?:|mailto:|#|\/(?!\/))/i.test(url.trim());

export function docExtensions(): AnyExtension[] {
    return [
        StarterKit.configure({
            // L'historique est celui de Yjs (extension Collaboration) : annuler ne défait que ses propres changements.
            undoRedo: false,
            // Le paragraphe ajouté en fin de document par chaque client à l'ouverture serait dupliqué à plusieurs.
            trailingNode: false,
            link: {
                openOnClick: false,
                autolink: true,
                defaultProtocol: 'https',
                isAllowedUri: (url) => isAllowedDocUrl(url),
                HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
            },
        }),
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
