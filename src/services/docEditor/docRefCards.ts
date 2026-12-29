/**
 * Tâche, fichier ou dossier cité seul sur sa ligne : affiché en carte, comme dans les messages (TaskCard,
 * FileCard, FolderRefCard). Cité au fil d'une phrase, il reste une pastille.
 *
 * Simple décoration sur le nœud `synRef` : le Markdown ne change pas (toujours le jeton `<task:id>`…), et la
 * vue du nœud (RefChipView.vue) lit la décoration pour choisir sa forme.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const REF_CARD_KINDS: ReadonlySet<string> = new Set(['task', 'file', 'folder']);

/** Spécification posée sur la décoration, que la vue du nœud reconnaît. */
export const REF_CARD_SPEC = { refCard: true } as const;

export const refCardsKey = new PluginKey<DecorationSet>('docRefCards');

/** Position (relative au paragraphe) de la seule référence carte d'un paragraphe, espaces autour admis. */
export function loneCardRef(paragraph: PMNode): number | null {
    if (paragraph.type.name !== 'paragraph') return null;
    let found: number | null = null;
    let ok = true;
    paragraph.forEach((child, offset) => {
        if (!ok) return;
        if (child.isText && !child.text?.trim()) return;
        if (found === null && child.type.name === 'synRef' && REF_CARD_KINDS.has(String(child.attrs.kind))) { found = offset; return; }
        ok = false;
    });
    return ok ? found : null;
}

export function refCardDecorations(doc: PMNode): DecorationSet {
    const decorations: Decoration[] = [];
    doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const offset = loneCardRef(node);
        if (offset !== null) {
            const from = pos + 1 + offset;
            const ref = node.nodeAt(offset)!;
            decorations.push(Decoration.node(from, from + ref.nodeSize, { class: 'doc-ref-card-host' }, REF_CARD_SPEC));
        }
        return false;
    });
    return DecorationSet.create(doc, decorations);
}

export function RefCards(): Plugin<DecorationSet> {
    return new Plugin<DecorationSet>({
        key: refCardsKey,
        state: {
            init: (_, state) => refCardDecorations(state.doc),
            apply: (tr, old) => (tr.docChanged ? refCardDecorations(tr.doc) : old),
        },
        props: { decorations: (state) => refCardsKey.getState(state) },
    });
}
