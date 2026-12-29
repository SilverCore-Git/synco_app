/**
 * Menu « / » de l'éditeur de documents : blocs à insérer, filtrés par ce qui est tapé après la barre oblique.
 */
import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { nextFootnoteLabel, type CalloutKind } from './docNodes';

export interface SlashItem {
    id: string;
    label: string;
    hint: string;
    icon: string;
    /** Mots que l'on peut taper pour trouver l'entrée (sans accents, en minuscules). */
    keywords: string[];
    run: (editor: Editor, range: Range) => void;
}

const chain = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);

const callout = (kind: CalloutKind, label: string, icon: string, keywords: string[]): SlashItem => ({
    id: `callout-${kind}`, label, hint: 'Encadré', icon, keywords: ['encadre', 'callout', 'alerte', ...keywords],
    run: (e, r) => chain(e, r).setParagraph().setCallout(kind).run(),
});

export const SLASH_ITEMS: SlashItem[] = [
    { id: 'text', label: 'Texte', hint: 'Paragraphe simple', icon: 'bi-text-paragraph', keywords: ['texte', 'paragraphe'], run: (e, r) => chain(e, r).setParagraph().run() },
    { id: 'h1', label: 'Titre 1', hint: 'Grand titre de section', icon: 'bi-type-h1', keywords: ['titre', 'h1', 'heading'], run: (e, r) => chain(e, r).setHeading({ level: 1 }).run() },
    { id: 'h2', label: 'Titre 2', hint: 'Titre moyen', icon: 'bi-type-h2', keywords: ['titre', 'h2', 'heading'], run: (e, r) => chain(e, r).setHeading({ level: 2 }).run() },
    { id: 'h3', label: 'Titre 3', hint: 'Petit titre', icon: 'bi-type-h3', keywords: ['titre', 'h3', 'heading'], run: (e, r) => chain(e, r).setHeading({ level: 3 }).run() },
    { id: 'bullet', label: 'Liste à puces', hint: 'Liste simple', icon: 'bi-list-ul', keywords: ['liste', 'puces', 'bullet'], run: (e, r) => chain(e, r).toggleBulletList().run() },
    { id: 'ordered', label: 'Liste numérotée', hint: 'Liste ordonnée', icon: 'bi-list-ol', keywords: ['liste', 'numerotee', 'ordonnee', 'ordered'], run: (e, r) => chain(e, r).toggleOrderedList().run() },
    { id: 'task', label: 'Liste de tâches', hint: 'Cases à cocher', icon: 'bi-check2-square', keywords: ['taches', 'todo', 'cases', 'cocher', 'checklist'], run: (e, r) => chain(e, r).toggleTaskList().run() },
    { id: 'quote', label: 'Citation', hint: 'Bloc cité', icon: 'bi-quote', keywords: ['citation', 'quote'], run: (e, r) => chain(e, r).setParagraph().toggleBlockquote().run() },
    callout('note', 'Note', 'bi-info-circle', ['note', 'info']),
    callout('tip', 'Astuce', 'bi-lightbulb', ['astuce', 'tip', 'conseil']),
    callout('important', 'Important', 'bi-bookmark-star', ['important']),
    callout('warning', 'Attention', 'bi-exclamation-triangle', ['attention', 'warning', 'avertissement']),
    callout('caution', 'Danger', 'bi-exclamation-octagon', ['danger', 'caution', 'prudence']),
    { id: 'code', label: 'Bloc de code', hint: 'Code avec coloration', icon: 'bi-code-square', keywords: ['code', 'bloc'], run: (e, r) => chain(e, r).setCodeBlock().run() },
    { id: 'table', label: 'Tableau', hint: '3 × 3, avec en-tête', icon: 'bi-table', keywords: ['tableau', 'table', 'grille'], run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    {
        id: 'footnote', label: 'Note de bas de page', hint: 'Appel ici, texte en fin de document', icon: 'bi-asterisk', keywords: ['note', 'bas', 'page', 'footnote', 'renvoi'],
        run: (e, r) => {
            const label = nextFootnoteLabel(e.state.doc);
            // Le menu s'ouvre après une espace : l'appel de note, lui, se colle au mot qui précède.
            const range = r.from > 1 && e.state.doc.textBetween(r.from - 1, r.from) === ' ' ? { from: r.from - 1, to: r.to } : r;
            chain(e, range).insertContent({ type: 'footnoteRef', attrs: { label } }).run();
            const end = e.state.doc.content.size;
            e.chain().insertContentAt(end, { type: 'footnoteDef', attrs: { label } }).setTextSelection(end + 1).scrollIntoView().focus().run();
        },
    },
    { id: 'image', label: 'Image', hint: 'Depuis vos fichiers, chiffrée comme le document', icon: 'bi-image', keywords: ['image', 'photo', 'illustration', 'capture'], run: (e, r) => { chain(e, r).run(); e.storage.docImageUpload?.pick(); } },
    {
        id: 'link-thread', label: 'Lien vers un salon', hint: 'Choisir un salon à citer', icon: 'bi-hash', keywords: ['salon', 'canal', 'channel', 'thread', 'lien', 'conversation'],
        run: (e, r) => { chain(e, r).run(); e.storage.docMentions?.openPicker?.('thread'); },
    },
    {
        id: 'link-space', label: 'Lien vers un espace', hint: 'Choisir un espace à citer', icon: 'bi-grid', keywords: ['espace', 'space', 'lien', 'equipe'],
        run: (e, r) => { chain(e, r).run(); e.storage.docMentions?.openPicker?.('space'); },
    },
    { id: 'hr', label: 'Séparateur', hint: 'Ligne horizontale', icon: 'bi-dash-lg', keywords: ['separateur', 'ligne', 'hr', 'divider'], run: (e, r) => chain(e, r).setHorizontalRule().run() },
];

export const normalizeQuery = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** Entrées qui correspondent à la saisie : libellé ou mot-clé qui commence par elle, le libellé d'abord. */
export function filterSlashItems(query: string, items: SlashItem[] = SLASH_ITEMS): SlashItem[] {
    const q = normalizeQuery(query);
    if (!q) return items;
    const byLabel = items.filter((i) => normalizeQuery(i.label).split(/\s+/).some((w) => w.startsWith(q)) || normalizeQuery(i.label).startsWith(q));
    const byKeyword = items.filter((i) => !byLabel.includes(i) && i.keywords.some((k) => k.startsWith(q)));
    return [...byLabel, ...byKeyword];
}

/** Ce que le menu affiché doit savoir ; le composant Vue le dessine, l'extension le pilote. */
export interface SlashMenuBridge {
    open: (props: SuggestionProps<SlashItem, SlashItem>) => void;
    update: (props: SuggestionProps<SlashItem, SlashItem>) => void;
    keydown: (props: SuggestionKeyDownProps) => boolean;
    close: () => void;
}

export const slashMenuKey = new PluginKey('docSlashMenu');

export function SlashCommands(bridge: SlashMenuBridge) {
    return Extension.create({
        name: 'docSlashCommands',
        addProseMirrorPlugins() {
            return [
                Suggestion<SlashItem, SlashItem>({
                    editor: this.editor,
                    pluginKey: slashMenuKey,
                    char: '/',
                    startOfLine: false,
                    allowSpaces: false,
                    // Pas dans un bloc de code, un en-tête YAML ou un bloc HTML : la barre oblique y est du texte.
                    allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
                    items: ({ query }) => filterSlashItems(query),
                    command: ({ editor, range, props }) => props.run(editor, range),
                    render: () => ({
                        onStart: (p) => bridge.open(p),
                        onUpdate: (p) => bridge.update(p),
                        onKeyDown: (p) => bridge.keydown(p),
                        onExit: () => bridge.close(),
                    }),
                }),
            ];
        },
    });
}
