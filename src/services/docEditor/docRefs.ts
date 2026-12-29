/**
 * Références Synco dans un document : déclencheurs des messages pour les personnes (`@`), les tâches (`!`) et les
 * fichiers (`&`) ; salons et espaces passent par le menu « / » (voir slashCommands.ts), qui ouvre un sélecteur.
 * L'extension ne dessine rien : elle pilote le menu du composant (DocEditor) par un pont.
 */
import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import type { ReferenceKind } from '@/composables/useReferences';
import type { DocRefKind } from './docNodes';

/** Déclencheur → catégorie, comme dans les messages (TRIGGERS de useReferences.ts), sans le `#`. */
export const DOC_TRIGGERS = { '@': 'user', '!': 'task', '&': 'file' } as const satisfies Record<string, ReferenceKind>;
export type DocTriggerChar = keyof typeof DOC_TRIGGERS;

export interface DocMentionBridge {
    open: (char: DocTriggerChar, props: SuggestionProps<null, null>) => void;
    update: (char: DocTriggerChar, props: SuggestionProps<null, null>) => void;
    keydown: (props: SuggestionKeyDownProps) => boolean;
    close: () => void;
}

/** Remplace `range` (déclencheur et saisie, ou rien) par la référence, suivie d'une espace. */
export function insertDocRef(editor: Editor, range: Range, kind: DocRefKind, id: string): void {
    editor.chain().focus().insertContentAt(range, [{ type: 'synRef', attrs: { kind, id } }, { type: 'text', text: ' ' }]).run();
}

declare module '@tiptap/core' {
    interface Storage {
        docMentions: {
            /** Ouvre le sélecteur de salon ou d'espace à la position du curseur (branché par DocEditor). */
            openPicker: ((kind: 'thread' | 'space') => void) | null;
            /** Ouvre la cible d'une référence (salon, tâche, fichier, dossier, espace), branché par DocEditor. */
            openRef: ((ref: { kind: DocRefKind; id: string; spaceId?: string | null }) => void) | null;
        };
    }
}

export function DocMentions(bridge: DocMentionBridge) {
    return Extension.create({
        name: 'docMentions',
        addStorage: () => ({ openPicker: null, openRef: null }),
        addProseMirrorPlugins() {
            return (Object.keys(DOC_TRIGGERS) as DocTriggerChar[]).map((char) => Suggestion<null, null>({
                editor: this.editor,
                pluginKey: new PluginKey(`docMention${char.charCodeAt(0)}`),
                char,
                allowSpaces: false,
                allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
                items: () => [],
                render: () => ({
                    onStart: (p) => bridge.open(char, p),
                    onUpdate: (p) => bridge.update(char, p),
                    onKeyDown: (p) => bridge.keydown(p),
                    onExit: () => bridge.close(),
                }),
            }));
        },
    });
}
