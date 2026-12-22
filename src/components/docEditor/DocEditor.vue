<template>
    <div class="doc-editor relative w-full h-full overflow-y-auto" @click="focusEnd">
        <div v-if="!synced" class="absolute inset-0 flex items-center justify-center text-sm text-(--text2) gap-3">
            <span class="w-5 h-5 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
            Ouverture du document…
        </div>

        <!-- Recherche (Ctrl+F) : collée en haut de la zone qui défile, sans pousser le texte. -->
        <div v-if="search.open" class="sticky top-3 z-20 h-0 flex items-start justify-end px-4" @click.stop>
            <div class="doc-floating flex items-center gap-1 p-1" role="search">
                <div class="relative">
                    <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                    <input
                        ref="searchInput"
                        :value="search.query"
                        type="search"
                        placeholder="Rechercher dans le document"
                        aria-label="Rechercher dans le document"
                        class="w-64 h-8 bg-(--bg2)/30 border border-(--text)/10 rounded-md pl-7 pr-2.5 text-sm text-(--text) placeholder:text-(--text2)/60 focus:outline-none focus:border-(--primary)/50"
                        @input="setSearchQuery(($event.target as HTMLInputElement).value)"
                        @keydown.enter.prevent="stepSearch($event.shiftKey ? -1 : 1)"
                        @keydown.esc.prevent.stop="closeSearch"
                    />
                </div>
                <span class="min-w-[4.5rem] text-center text-xs tabular-nums text-(--text2)" aria-live="polite">
                    {{ search.query ? (search.count ? `${search.index + 1} sur ${search.count}${search.count >= MAX_MATCHES ? '+' : ''}` : 'Aucun résultat') : '' }}
                </span>
                <button type="button" class="doc-tool" title="Précédent (Maj+Entrée)" aria-label="Résultat précédent" :disabled="!search.count" @click="stepSearch(-1)">
                    <i class="bi bi-chevron-up" aria-hidden="true" />
                </button>
                <button type="button" class="doc-tool" title="Suivant (Entrée)" aria-label="Résultat suivant" :disabled="!search.count" @click="stepSearch(1)">
                    <i class="bi bi-chevron-down" aria-hidden="true" />
                </button>
                <button type="button" class="doc-tool" title="Fermer (Échap)" aria-label="Fermer la recherche" @click="closeSearch">
                    <i class="bi bi-x-lg" aria-hidden="true" />
                </button>
            </div>
        </div>

        <div class="doc-page mx-auto w-full max-w-[46rem] px-6 sm:px-10 pt-10 pb-[40vh]" :class="{ invisible: !synced }">
            <EditorContent v-if="editor" :editor="editor" @click.stop />
        </div>

        <!-- Poignée et barre restent montées : les démonter sur un éditeur vivant (droits retirés puis rendus) casse leur DOM. -->
        <DragHandle v-if="editor" :editor="editor" :class="editable ? 'doc-drag-handle-wrap' : 'doc-drag-handle-wrap doc-drag-off'">
            <span class="doc-drag-handle" title="Glisser pour déplacer le bloc" aria-hidden="true">
                <i class="bi bi-grip-vertical" />
            </span>
        </DragHandle>

        <BubbleMenu
            v-if="editor"
            :editor="editor"
            :should-show="showBubble"
            :options="{ placement: 'top', offset: 8 }"
        >
            <div class="doc-floating flex items-center gap-0.5 p-1" @mousedown.prevent>
                <template v-if="!linkEditing">
                    <button
                        v-for="b in markButtons"
                        :key="b.mark"
                        type="button"
                        class="doc-tool"
                        :class="{ 'doc-tool-on': editor.isActive(b.mark) }"
                        :title="b.title"
                        :aria-label="b.title"
                        :aria-pressed="editor.isActive(b.mark)"
                        @click="b.run()"
                    >
                        <i class="bi" :class="b.icon" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        class="doc-tool"
                        :class="{ 'doc-tool-on': editor.isActive('link') }"
                        title="Lien (Ctrl+K)"
                        aria-label="Lien"
                        @click="openLinkEditor"
                    >
                        <i class="bi bi-link-45deg" aria-hidden="true" />
                    </button>
                </template>
                <form v-else class="flex items-center gap-1" @submit.prevent="applyLink" @mousedown.stop>
                    <input
                        ref="linkInput"
                        v-model="linkDraft"
                        type="url"
                        inputmode="url"
                        placeholder="https://…"
                        aria-label="Adresse du lien"
                        class="w-64 h-8 bg-(--bg2)/30 border border-(--text)/10 rounded-md px-2.5 text-sm text-(--text) placeholder:text-(--text2)/60 focus:outline-none focus:border-(--primary)/50"
                        @keydown.esc.prevent.stop="closeLinkEditor"
                    />
                    <button type="submit" class="doc-tool" title="Appliquer" aria-label="Appliquer le lien"><i class="bi bi-check-lg" aria-hidden="true" /></button>
                    <button v-if="editor.isActive('link')" type="button" class="doc-tool" title="Retirer le lien" aria-label="Retirer le lien" @click="removeLink">
                        <i class="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </form>
            </div>
        </BubbleMenu>

        <Teleport to="body">
            <div
                v-if="slash.open"
                class="doc-floating fixed w-72 max-h-80 overflow-y-auto overscroll-contain p-1.5"
                :style="slashStyle"
                role="listbox"
                aria-label="Insérer un bloc"
                @mousedown.prevent
            >
                <p v-if="!slash.items.length" class="px-3 py-2 text-sm text-(--text2)">Aucun bloc ne correspond</p>
                <button
                    v-for="(item, i) in slash.items"
                    :key="item.id"
                    :ref="(el) => { if (el) slashButtons[i] = el as HTMLElement; }"
                    type="button"
                    role="option"
                    :aria-selected="i === slash.index"
                    class="w-full flex items-center gap-3 px-3 py-2 text-sm rounded-md text-left text-(--text) transition-colors"
                    :class="i === slash.index ? 'bg-(--primary)/20' : 'hover:bg-(--text)/5'"
                    @mouseenter="slash.index = i"
                    @click="pickSlash(i)"
                >
                    <i class="bi text-base text-(--text2) w-5 text-center shrink-0" :class="item.icon" aria-hidden="true" />
                    <span class="flex-1 min-w-0">
                        <span class="block truncate">{{ item.label }}</span>
                        <span class="block text-xs text-(--text2) truncate">{{ item.hint }}</span>
                    </span>
                </button>
            </div>
        </Teleport>
    </div>
</template>

<script setup lang="ts">
/**
 * Document Markdown lu et modifié au même endroit, façon Notion (Tiptap sur un document Yjs).
 *
 * Sans droit d'écrire, le même rendu en lecture seule. Le fichier est enregistré tout seul (une seconde et demie
 * après la dernière frappe, au plus tard toutes les 10 s pendant une longue saisie) ; à plusieurs, seul
 * l'enregistreur élu écrit le fichier (useDocSession.ts).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { EditorContent, VueNodeViewRenderer, useEditor } from '@tiptap/vue-3';
import { BubbleMenu } from '@tiptap/vue-3/menus';
import { DragHandle } from '@tiptap/extension-drag-handle-vue-3';
import type { AnyExtension, Editor } from '@tiptap/core';
import type { SuggestionProps } from '@tiptap/suggestion';
import { Placeholder } from '@tiptap/extensions';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { DOC_FRAGMENT, docExtensions, isAllowedDocUrl } from '@/services/docEditor/docSchema';
import { Callout } from '@/services/docEditor/docNodes';
import { seedClientId, seedUpdate, yDocToMarkdown } from '@/services/docEditor/docSeed';
import { SlashCommands, type SlashItem } from '@/services/docEditor/slashCommands';
import { DocSearch, MAX_MATCHES, searchKey } from '@/services/docEditor/docSearch';
import { MarkdownPaste } from '@/services/docEditor/docPaste';
import { useDocSession, type DocSession } from '@/composables/useDocSession';
import { avatarColor } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import CalloutView from './CalloutView.vue';

export interface DocEditorStatus {
    synced: boolean;
    canWrite: boolean;
    live: boolean;
    peerCount: number;
    isSaver: boolean;
    saving: boolean;
    dirty: boolean;
}

const props = defineProps<{
    fileId: string;
    userId: string;
    /** Contenu du fichier enregistré, déchiffré. */
    markdown: string;
    canWrite: boolean;
    /** Session en direct possible (fichier de space ou de salon). */
    collaborative: boolean;
    kekAt: (keyVersion: number) => Promise<CryptoKey>;
    keyVersion: () => number;
    displayName: (userId: string) => string;
    /** Chiffre et remplace le fichier ; rejette avec `code: 'file_changed'` s'il a changé ailleurs. */
    saveMarkdown: (markdown: string) => Promise<void>;
}>();

const emit = defineEmits<{
    (e: 'status', status: DocEditorStatus): void;
    /** Le fichier a été enregistré ailleurs entre-temps : nos modifications ne l'ont pas écrasé. */
    (e: 'conflict'): void;
    /** À recharger : la session suit une autre version du fichier. */
    (e: 'reload'): void;
    (e: 'error', message: string): void;
}>();

const toast = useToast();

const doc = new Y.Doc();
const awareness = new Awareness(doc);
const SEED_ORIGIN = Symbol('doc-seed');

const canWrite = ref(props.canWrite);
const saving = ref(false);
const savedMarkdown = ref<string | null>(null);
const currentMarkdown = ref<string | null>(null);
const blocked = ref(false); // conflit : plus d'enregistrement automatique
const session = shallowRef<DocSession | null>(null);

const synced = computed(() => session.value?.synced.value ?? false);
const live = computed(() => session.value?.live.value ?? false);
const isSaver = computed(() => session.value?.isSaver.value ?? true);
const editable = computed(() => synced.value && canWrite.value);
const dirty = computed(() => savedMarkdown.value !== null && currentMarkdown.value !== null && currentMarkdown.value !== savedMarkdown.value);

const fingerprint = (md: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < md.length; i++) h = Math.imul(h ^ md.charCodeAt(i), 0x01000193) >>> 0;
    return `${md.length}:${h.toString(36)}`;
};

// ── Éditeur ──────────────────────────────────────────────────────────────────

const myName = props.displayName(props.userId);

/** Curseur d'un autre participant : nom posé en texte (jamais en HTML). */
const renderCaret = (user: Record<string, any>): HTMLElement => {
    const caret = document.createElement('span');
    caret.className = 'collaboration-carets__caret';
    caret.style.borderColor = String(user.color ?? '#888');
    const label = document.createElement('span');
    label.className = 'collaboration-carets__label';
    label.style.backgroundColor = String(user.color ?? '#888');
    label.textContent = String(user.name ?? 'Membre');
    caret.append(label);
    return caret;
};

// ── Menu « / » ───────────────────────────────────────────────────────────────

const slash = reactive({ open: false, items: [] as SlashItem[], index: 0, rect: null as DOMRect | null, command: null as ((item: SlashItem) => void) | null });
const slashButtons: HTMLElement[] = [];

const takeSlash = (p: SuggestionProps<SlashItem, SlashItem>) => {
    slash.items = p.items;
    slash.index = Math.min(slash.index, Math.max(0, p.items.length - 1));
    slash.rect = p.clientRect?.() ?? null;
    slash.command = p.command;
};

const slashStyle = computed(() => {
    const r = slash.rect;
    if (!r) return { display: 'none' };
    const below = window.innerHeight - r.bottom > 340;
    return {
        left: `${Math.max(8, Math.min(r.left, window.innerWidth - 296))}px`,
        ...(below ? { top: `${r.bottom + 6}px` } : { bottom: `${window.innerHeight - r.top + 6}px` }),
        zIndex: 2700,
    };
});

const pickSlash = (i: number) => {
    const item = slash.items[i];
    if (item && slash.command) slash.command(item);
};

watch(() => slash.index, (i) => slashButtons[i]?.scrollIntoView({ block: 'nearest' }));

const slashBridge = {
    open: (p: SuggestionProps<SlashItem, SlashItem>) => { slash.index = 0; takeSlash(p); slash.open = true; },
    update: takeSlash,
    keydown: ({ event }: { event: KeyboardEvent }) => {
        if (!slash.open) return false;
        const n = slash.items.length;
        if (event.key === 'ArrowDown') { if (n) slash.index = (slash.index + 1) % n; return true; }
        if (event.key === 'ArrowUp') { if (n) slash.index = (slash.index - 1 + n) % n; return true; }
        if (event.key === 'Enter' || event.key === 'Tab') { if (!n) return false; pickSlash(slash.index); return true; }
        if (event.key === 'Escape') { slash.open = false; return true; }
        return false;
    },
    close: () => { slash.open = false; slash.command = null; slashButtons.length = 0; },
};

// ── Construction ─────────────────────────────────────────────────────────────

const extensions: AnyExtension[] = [
    ...docExtensions().map((e) => (e.name === 'callout' ? Callout.extend({ addNodeView: () => VueNodeViewRenderer(CalloutView) }) : e)),
    Placeholder.configure({
        placeholder: ({ editor }) => (editor.isEditable ? 'Tapez « / » pour insérer un bloc' : ''),
        showOnlyCurrent: true,
        includeChildren: false,
    }),
    Collaboration.configure({ document: doc, field: DOC_FRAGMENT }),
    CollaborationCaret.configure({
        provider: { awareness },
        user: { name: myName, color: avatarColor(myName) },
        render: renderCaret,
    }),
    SlashCommands(slashBridge),
    DocSearch,
    MarkdownPaste,
];

/** Lien cliqué : ouvert dans un nouvel onglet en lecture seule, ou avec Ctrl/Cmd en édition. */
/** Clic sur un appel de note : on descend jusqu'à sa définition, brièvement mise en évidence. */
function jumpToFootnote(ref: HTMLElement): boolean {
    const label = ref.getAttribute('data-label');
    const def = label ? editor.value?.view.dom.querySelector<HTMLElement>(`.doc-footnote-def[data-label="${CSS.escape(label)}"]`) : null;
    if (!def) return false;
    def.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // Animation sans toucher aux attributs : ProseMirror redessinerait le nœud et l'effacerait.
    const tint = 'color-mix(in srgb, var(--primary) 18%, transparent)';
    def.animate([{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.3 }, { backgroundColor: 'transparent' }], { duration: 1400, easing: 'ease' });
    return true;
}

const handleClick = (_view: unknown, _pos: number, event: MouseEvent): boolean => {
    const ref = (event.target as HTMLElement | null)?.closest?.('.doc-footnote-ref') as HTMLElement | null;
    if (ref) return jumpToFootnote(ref);
    const a = (event.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return false;
    const href = a.getAttribute('href') ?? '';
    if (!(event.ctrlKey || event.metaKey || !editor.value?.isEditable)) return false;
    event.preventDefault();
    if (isAllowedDocUrl(href) && !href.startsWith('#')) window.open(href, '_blank', 'noopener,noreferrer');
    return true;
};

const editor = useEditor({
    extensions,
    editable: false,
    editorProps: {
        attributes: { class: 'doc-prose', spellcheck: 'true', 'aria-label': 'Contenu du document' },
        handleClick,
        handleKeyDown: (_view, event) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && editor.value?.isEditable) {
                event.preventDefault();
                openLinkEditor();
                return true;
            }
            return false;
        },
    },
});

watch(editable, (v) => editor.value?.setEditable(v, false), { immediate: true });

// ── Recherche (Ctrl+F) ───────────────────────────────────────────────────────

const search = reactive({ open: false, query: '', count: 0, index: -1 });
const searchInput = ref<HTMLInputElement | null>(null);

const syncSearch = () => {
    const st = editor.value ? searchKey.getState(editor.value.state) : undefined;
    search.count = st?.matches.length ?? 0;
    search.index = st?.index ?? -1;
};
watch(editor, (e) => e?.on('transaction', syncSearch), { immediate: true });

const scrollToCurrent = () => nextTick(() => {
    const el = editor.value?.view.dom.querySelector('.doc-search-current');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

function setSearchQuery(q: string) {
    search.query = q;
    const e = editor.value;
    if (!e) return;
    e.view.dispatch(e.state.tr.setMeta(searchKey, { query: q }));
    scrollToCurrent();
}

function stepSearch(delta: number) {
    const e = editor.value;
    if (!e || !search.count) return;
    e.view.dispatch(e.state.tr.setMeta(searchKey, { index: search.index + delta }));
    scrollToCurrent();
}

function openSearch() {
    const e = editor.value;
    if (!e) return;
    // Texte sélectionné (court, sur une ligne) : cherché tout de suite.
    const { from, to } = e.state.selection;
    const picked = from !== to ? e.state.doc.textBetween(from, to, ' ') : '';
    search.open = true;
    if (picked && picked.length <= 100 && !picked.includes('\n')) setSearchQuery(picked);
    else if (search.query) setSearchQuery(search.query);
    void nextTick(() => { searchInput.value?.focus(); searchInput.value?.select(); });
}

/** Fermeture : surlignage retiré ; en édition, le curseur se pose sur le résultat courant. */
function closeSearch() {
    const e = editor.value;
    const current = e ? searchKey.getState(e.state)?.matches[search.index] : undefined;
    search.open = false;
    if (!e) return;
    e.view.dispatch(e.state.tr.setMeta(searchKey, { query: '' }));
    if (current && e.isEditable) e.chain().setTextSelection(current).focus().scrollIntoView().run();
}

const onSearchShortcut = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f' || !synced.value) return;
    event.preventDefault();
    event.stopPropagation();
    openSearch();
};
onMounted(() => window.addEventListener('keydown', onSearchShortcut, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onSearchShortcut, true));
watch(editor, (e) => e?.setEditable(editable.value, false));

/** Un clic sous le texte place le curseur à la fin (comme une page). */
const focusEnd = (event: MouseEvent) => {
    if (!editable.value || (event.target as HTMLElement).closest('.doc-floating')) return;
    editor.value?.commands.focus('end');
};

// ── Barre de sélection ───────────────────────────────────────────────────────

const markButtons = computed(() => {
    const e = editor.value as Editor | undefined;
    if (!e) return [];
    return [
        { mark: 'bold', icon: 'bi-type-bold', title: 'Gras (Ctrl+B)', run: () => e.chain().focus().toggleBold().run() },
        { mark: 'italic', icon: 'bi-type-italic', title: 'Italique (Ctrl+I)', run: () => e.chain().focus().toggleItalic().run() },
        { mark: 'strike', icon: 'bi-type-strikethrough', title: 'Barré', run: () => e.chain().focus().toggleStrike().run() },
        { mark: 'code', icon: 'bi-code', title: 'Code (Ctrl+E)', run: () => e.chain().focus().toggleCode().run() },
    ];
});

const showBubble = ({ editor: e, from, to }: { editor: Editor; from: number; to: number }) => {
    if (!e.isEditable || (from === to && !linkEditing.value)) return false;
    return !e.state.doc.resolve(from).parent.type.spec.code;
};

const linkEditing = ref(false);
const linkDraft = ref('');
const linkInput = ref<HTMLInputElement | null>(null);

function openLinkEditor() {
    const e = editor.value;
    if (!e) return;
    linkDraft.value = (e.getAttributes('link').href as string | undefined) ?? '';
    linkEditing.value = true;
    void nextTick(() => linkInput.value?.focus());
}
const closeLinkEditor = () => {
    linkEditing.value = false;
    editor.value?.commands.focus();
};
const applyLink = () => {
    const e = editor.value;
    if (!e) return;
    const raw = linkDraft.value.trim();
    if (!raw) return removeLink();
    const href = /^[a-z][a-z0-9+.-]*:|^[#/]/i.test(raw) ? raw : `https://${raw}`;
    if (!isAllowedDocUrl(href)) {
        toast.show('Seuls les liens web (https), e-mail ou internes au document sont acceptés.', 'warning');
        return;
    }
    e.chain().focus().extendMarkRange('link').setLink({ href }).run();
    linkEditing.value = false;
};
const removeLink = () => {
    editor.value?.chain().focus().extendMarkRange('link').unsetLink().run();
    linkEditing.value = false;
};

// ── Enregistrement ───────────────────────────────────────────────────────────

let markdownTimer: ReturnType<typeof setTimeout> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirtySince = 0;
const SAVE_IDLE_MS = 1500;
const SAVE_MAX_MS = 10_000;

const refreshMarkdown = () => {
    if (markdownTimer) { clearTimeout(markdownTimer); markdownTimer = null; }
    if (synced.value) currentMarkdown.value = yDocToMarkdown(doc);
};

const onDocChange = () => {
    if (!synced.value) return;
    if (markdownTimer) clearTimeout(markdownTimer);
    markdownTimer = setTimeout(refreshMarkdown, 300);
};
doc.on('update', onDocChange);

watch(synced, (s) => {
    if (!s) return;
    // Référence : le document tel que l'éditeur le réécrit, pas les octets du fichier (sinon une simple
    // ouverture « modifierait » un fichier dont l'écriture diffère : tableaux réalignés, etc.).
    const md = yDocToMarkdown(doc);
    savedMarkdown.value = md;
    currentMarkdown.value = md;
});

const canSave = computed(() => canWrite.value && isSaver.value && !blocked.value);

watch([dirty, currentMarkdown, canSave], () => {
    if (!dirty.value || !canSave.value) {
        if (!dirty.value) dirtySince = 0;
        return;
    }
    dirtySince ||= Date.now();
    if (saveTimer) clearTimeout(saveTimer);
    const wait = Math.max(0, Math.min(SAVE_IDLE_MS, dirtySince + SAVE_MAX_MS - Date.now()));
    saveTimer = setTimeout(() => { saveTimer = null; void save(); }, wait);
});

async function save(): Promise<boolean> {
    if (!synced.value || !canWrite.value || blocked.value) return false;
    if (saving.value) return false;
    refreshMarkdown();
    const md = currentMarkdown.value;
    if (md === null || md === savedMarkdown.value) return true;
    saving.value = true;
    try {
        await props.saveMarkdown(md);
        savedMarkdown.value = md;
        dirtySince = 0;
        void session.value?.announceSaved(fingerprint(md));
        return true;
    } catch (err) {
        if ((err as { code?: unknown } | null)?.code === 'file_changed') {
            blocked.value = true;
            emit('conflict');
        } else {
            console.error('[DocEditor] enregistrement', err);
            toast.show(err instanceof Error && err.message ? err.message : "Le document n'a pas pu être enregistré.", 'error');
        }
        return false;
    } finally {
        saving.value = false;
        // Une frappe pendant l'envoi : nouvel essai au prochain passage du minuteur.
        if (dirty.value && canSave.value && !saveTimer) saveTimer = setTimeout(() => { saveTimer = null; void save(); }, SAVE_IDLE_MS);
    }
}

// ── Session ──────────────────────────────────────────────────────────────────

onMounted(() => {
    const s = useDocSession({
        fileId: props.fileId,
        userId: props.userId,
        doc,
        awareness,
        collaborative: props.collaborative,
        seed: async () => {
            try {
                Y.applyUpdate(doc, await seedUpdate(props.markdown), SEED_ORIGIN);
            } catch (err) {
                console.error('[DocEditor] lecture du Markdown', err);
                emit('error', "Ce fichier Markdown n'a pas pu être lu par l'éditeur.");
                throw err;
            }
            return seedClientId(props.markdown);
        },
        kekAt: props.kekAt,
        keyVersion: props.keyVersion,
        displayName: props.displayName,
        colorOf: (id) => avatarColor(props.displayName(id)),
        // Le serveur fait foi pendant la session (rôle changé, accès au dossier retiré…).
        onCanWrite: (v) => { canWrite.value = v; },
        onEvicted: (reason) => {
            canWrite.value = false;
            toast.show(reason === 'deleted' ? 'Ce document a été supprimé.' : "Vous n'avez plus accès à ce document.", 'warning');
        },
        onFailure: (message) => toast.show(message, 'warning'),
        onDiverged: () => emit('reload'),
        save: async () => { await save(); },
        isDirty: () => { refreshMarkdown(); return dirty.value; },
        onPeerSaved: (fp) => {
            refreshMarkdown();
            if (currentMarkdown.value !== null && fingerprint(currentMarkdown.value) === fp) savedMarkdown.value = currentMarkdown.value;
        },
    });
    session.value = s;
    void s.start().catch(() => undefined);
});

watch(() => props.canWrite, (v) => { if (!session.value?.ready.value) canWrite.value = v; });

watch(
    () => ({ synced: synced.value, canWrite: canWrite.value, live: live.value, peerCount: session.value?.peers.value.size ?? 0, isSaver: isSaver.value, saving: saving.value, dirty: dirty.value }),
    (st) => emit('status', st),
    { immediate: true },
);

/**
 * Fermeture : les dernières modifications partent, puis l'enregistreur écrit le fichier. Rend `true` si rien
 * de ce qu'on a fait ne reste sans enregistrement (ou si un autre participant s'en charge).
 */
async function leave(): Promise<boolean> {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    refreshMarkdown();
    const s = session.value;
    const othersWillSave = !!s?.live.value && !s.isSaver.value;
    if (s) await s.leave();
    if (othersWillSave || !canWrite.value || !dirty.value) return true;
    return save();
}

async function saveNow(): Promise<void> {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!canWrite.value) return;
    if (!isSaver.value) return void toast.show('Le document est enregistré automatiquement par un autre participant.', 'info');
    if (await save()) toast.show('Document enregistré', 'success');
}

/** PDF du document tel qu'il est à l'écran (modifications pas encore enregistrées comprises), fait sur l'appareil. */
async function exportPdf(fileName: string): Promise<void> {
    const e = editor.value;
    if (!e || !synced.value) return;
    try {
        const [{ docToPdfBlob, pdfFileName }, { saveBlob }] = await Promise.all([
            import('@/services/docEditor/docPdf'),
            import('@/assets/utils/downloadFile'),
        ]);
        saveBlob(await docToPdfBlob(e.getJSON(), fileName), pdfFileName(fileName));
    } catch (error) {
        console.error('[Doc] export PDF', error);
        toast.show("L'export PDF a échoué.", 'error');
    }
}

defineExpose({ leave, saveNow, exportPdf });

onBeforeUnmount(() => {
    for (const t of [markdownTimer, saveTimer]) if (t) clearTimeout(t);
    doc.off('update', onDocChange);
    session.value?.stop();
    editor.value?.destroy();
    awareness.destroy();
    doc.destroy();
});
</script>

<style scoped>
.doc-floating {
    background: var(--bg);
    border: 1px solid var(--border-color);
    border-radius: 0.75rem;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.35);
}

.doc-tool {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    border-radius: 0.375rem;
    color: var(--text2);
    font-size: 1rem;
    transition: background-color 0.15s, color 0.15s;
}
.doc-tool:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.doc-tool:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.doc-tool-on { color: var(--primary); background: color-mix(in srgb, var(--primary) 15%, transparent); }

.doc-drag-off {
    display: none !important;
}
.doc-drag-handle {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.5rem;
    border-radius: 0.25rem;
    color: var(--text2);
    cursor: grab;
}
.doc-drag-handle:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }

/* ── Typographie du document ───────────────────────────────────────────────── */

.doc-editor :deep(.doc-prose) {
    outline: none;
    color: var(--text);
    font-size: 1rem;
    line-height: 1.65;
    overflow-wrap: anywhere;
    min-height: 40vh;
}
.doc-editor :deep(.doc-prose > * + *) { margin-top: 0.75rem; }

.doc-editor :deep(.doc-prose h1),
.doc-editor :deep(.doc-prose h2),
.doc-editor :deep(.doc-prose h3),
.doc-editor :deep(.doc-prose h4),
.doc-editor :deep(.doc-prose h5),
.doc-editor :deep(.doc-prose h6) {
    color: var(--text);
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.01em;
}
.doc-editor :deep(.doc-prose h1) { font-size: 1.875rem; font-weight: 800; margin-top: 2rem; }
.doc-editor :deep(.doc-prose h2) { font-size: 1.5rem; margin-top: 1.75rem; }
.doc-editor :deep(.doc-prose h3) { font-size: 1.25rem; margin-top: 1.5rem; }
.doc-editor :deep(.doc-prose h4) { font-size: 1.0625rem; margin-top: 1.25rem; }
.doc-editor :deep(.doc-prose h5),
.doc-editor :deep(.doc-prose h6) { font-size: 1rem; margin-top: 1rem; color: var(--text2); }
.doc-editor :deep(.doc-prose > :first-child) { margin-top: 0; }

.doc-editor :deep(.doc-prose a) { color: var(--primary); text-decoration: underline; text-underline-offset: 2px; }
.doc-editor :deep(.doc-prose strong) { font-weight: 700; }

.doc-editor :deep(.doc-prose code) {
    background: color-mix(in srgb, var(--text) 8%, transparent);
    padding: 0.125rem 0.375rem;
    border-radius: 0.25rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.875em;
}
.doc-editor :deep(.doc-prose pre) {
    background: var(--bg2);
    border: 1px solid var(--border-color);
    border-radius: 0.5rem;
    padding: 0.875rem 1rem;
    overflow-x: auto;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.875rem;
    line-height: 1.55;
}
.doc-editor :deep(.doc-prose pre code) { background: none; padding: 0; font-size: inherit; }

/* En-tête YAML et HTML brut : du texte gardé tel quel, nommé au-dessus. */
.doc-editor :deep(.doc-prose pre.doc-front-matter),
.doc-editor :deep(.doc-prose pre.doc-html-block) { position: relative; padding-top: 2rem; color: var(--text2); }
.doc-editor :deep(.doc-prose pre.doc-front-matter)::before,
.doc-editor :deep(.doc-prose pre.doc-html-block)::before {
    position: absolute;
    top: 0.625rem;
    left: 1rem;
    font-family: var(--font-sans, ui-sans-serif, system-ui, sans-serif);
    font-size: 0.75rem;
    color: var(--text2);
}
.doc-editor :deep(.doc-prose pre.doc-front-matter)::before { content: 'Métadonnées (YAML)'; }
.doc-editor :deep(.doc-prose pre.doc-html-block)::before { content: 'HTML, affiché tel quel'; }

.doc-editor :deep(.doc-prose .doc-footnote-ref) {
    font-size: 0.7em;
    font-weight: 600;
    color: var(--primary);
    padding: 0 0.1em;
    cursor: pointer;
    border-radius: 0.25rem;
}
.doc-editor :deep(.doc-prose .doc-footnote-ref.ProseMirror-selectednode) { background: color-mix(in srgb, var(--primary) 20%, transparent); }
.doc-editor :deep(.doc-prose .doc-footnote-def) {
    position: relative;
    padding-left: 1.75rem;
    font-size: 0.875rem;
    color: var(--text2);
    border-radius: 0.375rem;
}
.doc-editor :deep(.doc-prose .doc-footnote-def)::before {
    content: attr(data-label) '.';
    position: absolute;
    left: 0;
    font-weight: 600;
    color: var(--primary);
}
.doc-editor :deep(.doc-prose :not(.doc-footnote-def) + .doc-footnote-def) {
    margin-top: 1.5rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border-color);
}
.doc-editor :deep(.doc-prose :not(.doc-footnote-def) + .doc-footnote-def)::before { top: 0.75rem; }
.doc-editor :deep(.doc-prose .doc-footnote-def + .doc-footnote-def) { margin-top: 0.25rem; }

.doc-editor :deep(.doc-prose blockquote) {
    border-left: 3px solid var(--border-color);
    padding-left: 1rem;
    color: var(--text2);
}

.doc-editor :deep(.doc-prose ul) { list-style: disc; padding-left: 1.5rem; }
.doc-editor :deep(.doc-prose ol) { list-style: decimal; padding-left: 1.5rem; }
.doc-editor :deep(.doc-prose li > p) { margin: 0; }
.doc-editor :deep(.doc-prose li + li) { margin-top: 0.25rem; }
.doc-editor :deep(.doc-prose ul[data-type='taskList']) { list-style: none; padding-left: 0.25rem; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li) { display: flex; align-items: flex-start; gap: 0.5rem; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > label) { flex-shrink: 0; margin-top: 0.3rem; user-select: none; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > div) { flex: 1; min-width: 0; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] input[type='checkbox']) { width: 1rem; height: 1rem; accent-color: var(--primary); cursor: pointer; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li[data-checked='true'] > div) { color: var(--text2); text-decoration: line-through; }

.doc-editor :deep(.doc-prose hr) { border: none; border-top: 1px solid var(--border-color); margin: 1.5rem 0; }
.doc-editor :deep(.doc-prose hr.ProseMirror-selectednode) { border-top-color: var(--primary); }

.doc-editor :deep(.doc-prose img) { max-width: 100%; height: auto; border-radius: 0.5rem; }
.doc-editor :deep(.doc-prose img.ProseMirror-selectednode) { outline: 2px solid var(--primary); }

.doc-editor :deep(.doc-prose .tableWrapper) { overflow-x: auto; }
.doc-editor :deep(.doc-prose table) { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 0.9375rem; }
.doc-editor :deep(.doc-prose th),
.doc-editor :deep(.doc-prose td) {
    border: 1px solid var(--border-color);
    padding: 0.375rem 0.625rem;
    vertical-align: top;
    text-align: left;
    position: relative;
}
.doc-editor :deep(.doc-prose th) { font-weight: 600; background: color-mix(in srgb, var(--text) 4%, transparent); }
.doc-editor :deep(.doc-prose td p),
.doc-editor :deep(.doc-prose th p) { margin: 0; }
.doc-editor :deep(.doc-prose .selectedCell)::after {
    content: '';
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--primary) 15%, transparent);
    pointer-events: none;
}

/* Encadrés : une teinte par type, sur le fond et l'icône seulement. */
.doc-editor :deep(.doc-callout) {
    --hue: #38bdf8;
    display: flex;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hue) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--hue) 25%, transparent);
}
.doc-editor :deep(.doc-callout[data-kind='tip']) { --hue: var(--primary); }
.doc-editor :deep(.doc-callout[data-kind='important']) { --hue: #e879f9; }
.doc-editor :deep(.doc-callout[data-kind='warning']) { --hue: #f59e0b; }
.doc-editor :deep(.doc-callout[data-kind='caution']) { --hue: #f87171; }
.doc-editor :deep(.doc-callout-icon) {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.625rem;
    border-radius: 0.25rem;
    color: var(--hue);
    font-size: 1.0625rem;
}
.doc-editor :deep(button.doc-callout-icon:hover) { background: color-mix(in srgb, var(--hue) 15%, transparent); }
.doc-editor :deep(.doc-callout-body) { flex: 1; min-width: 0; }
.doc-editor :deep(.doc-callout-body > * + *) { margin-top: 0.5rem; }

/* Résultats de recherche : tous en teinte légère, le courant plus marqué. */
.doc-editor :deep(.doc-search-match) { background: color-mix(in srgb, #facc15 30%, transparent); border-radius: 2px; }
.doc-editor :deep(.doc-search-current) { background: color-mix(in srgb, #facc15 70%, transparent); color: #000; }
.doc-tool:disabled { opacity: 0.4; pointer-events: none; }

/* Texte d'aide sur la ligne vide où se trouve le curseur. */
.doc-editor :deep(.doc-prose .is-empty)::before {
    content: attr(data-placeholder);
    float: left;
    height: 0;
    color: var(--text2);
    opacity: 0.6;
    pointer-events: none;
}

/* Curseurs des autres participants. */
.doc-editor :deep(.collaboration-carets__caret) {
    position: relative;
    margin: 0 -1px;
    border-left: 2px solid;
    border-right: none;
    word-break: normal;
    pointer-events: none;
}
.doc-editor :deep(.collaboration-carets__label) {
    position: absolute;
    top: -1.35em;
    left: -2px;
    padding: 0.0625rem 0.375rem;
    border-radius: 0.25rem 0.25rem 0.25rem 0;
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.4;
    color: #fff;
    white-space: nowrap;
    user-select: none;
}
.doc-editor :deep(.ProseMirror-yjs-selection) { opacity: 0.35; }

.doc-editor :deep(.ProseMirror-gapcursor)::after { border-top-color: var(--text); }
.doc-editor :deep(.ProseMirror-dropcursor) { color: var(--primary); }
</style>
