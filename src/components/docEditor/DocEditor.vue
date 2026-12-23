<template>
  <div class="relative w-full h-full flex">
    <div ref="scroller" class="doc-editor relative flex-1 min-w-0 h-full overflow-y-auto" :class="{ 'doc-a4': pageView }" @click="focusEnd" @scroll.passive="onScroll">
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

        <div
            class="doc-page"
            :class="[{ invisible: !synced }, pageView ? 'doc-a4-sheet' : 'mx-auto w-full max-w-[46rem] px-6 sm:px-10 pt-10 pb-[40vh]']"
            :style="pageView ? sheetStyle : undefined"
        >
            <EditorContent v-if="editor" :editor="editor" @click.stop />
            <!-- Numéro de la dernière page (les autres sont portés par les sauts de page, docPages.ts). -->
            <span v-if="pageView && pageLayout && pageLayout.pages > 1" class="doc-page-number doc-page-number--last" aria-hidden="true">
                {{ pageLayout.pages }} / {{ pageLayout.pages }}
            </span>
        </div>

        <DocTableControls v-if="editor" :editor="editor" :scroller="scroller" :editable="editable" />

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

            <!-- Références @ ! & : la liste des messages, posée au-dessus du curseur. -->
            <div v-if="mention.open" class="doc-floating-anchor fixed" :style="mentionStyle" @mousedown.prevent>
                <MentionsList
                    :is-open="mention.open"
                    :search-query="mention.query"
                    :users="mention.items"
                    :active-index="mention.index"
                    :kind="mention.kind"
                    :loading="mention.loading"
                    @select="pickMention"
                />
            </div>

            <!-- Lien vers un salon ou un espace (menu « / ») -->
            <div
                v-if="picker.open"
                ref="pickerPanel"
                class="doc-floating fixed w-72 p-1.5"
                :style="pickerStyle"
                role="dialog"
                :aria-label="picker.kind === 'space' ? 'Choisir un espace' : 'Choisir un salon'"
            >
                <div class="relative mb-1">
                    <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                    <input
                        ref="pickerInput"
                        v-model="picker.query"
                        type="search"
                        :placeholder="picker.kind === 'space' ? 'Rechercher un espace' : 'Rechercher un salon'"
                        :aria-label="picker.kind === 'space' ? 'Rechercher un espace' : 'Rechercher un salon'"
                        class="w-full h-8 bg-(--bg2)/30 border border-(--text)/10 rounded-md pl-7 pr-2.5 text-sm text-(--text) placeholder:text-(--text2)/60 focus:outline-none focus:border-(--primary)/50"
                        @input="refreshPicker"
                        @keydown="onPickerKey"
                    />
                </div>
                <div class="max-h-64 overflow-y-auto overscroll-contain" role="listbox">
                    <div v-if="picker.loading" class="flex items-center gap-2 px-3 py-3 text-xs text-(--text2)">
                        <span class="w-3.5 h-3.5 border-2 border-(--text2)/30 border-t-(--primary) rounded-full animate-spin shrink-0" />
                        Recherche en cours…
                    </div>
                    <p v-else-if="!picker.items.length" class="px-3 py-2 text-sm text-(--text2)">
                        {{ picker.kind === 'space' ? 'Aucun espace ne correspond' : (picker.query ? 'Aucun salon ne correspond' : 'Commencez à taper pour chercher') }}
                    </p>
                    <button
                        v-for="(item, i) in picker.items"
                        v-else
                        :key="item.id"
                        type="button"
                        role="option"
                        :aria-selected="i === picker.index"
                        class="w-full flex items-center gap-3 px-3 py-2 text-sm rounded-md text-left text-(--text) transition-colors"
                        :class="i === picker.index ? 'bg-(--primary)/20' : 'hover:bg-(--text)/5'"
                        @mouseenter="picker.index = i"
                        @click="pickPicker(i)"
                    >
                        <SpaceLogo v-if="picker.kind === 'space'" :name="$p(item.name)" :logo="item.logo" :size="18" />
                        <i v-else class="bi bi-hash text-base text-(--text2) w-5 text-center shrink-0" aria-hidden="true" />
                        <span class="flex-1 min-w-0">
                            <span class="block truncate">{{ picker.kind === 'space' ? $p(item.name) : item.name }}</span>
                            <span v-if="item.sub" class="block text-xs text-(--text2) truncate">{{ item.sub }}</span>
                        </span>
                    </button>
                </div>
            </div>
        </Teleport>
    </div>

    <!-- Glisse depuis la droite comme les autres barres latérales (sans fondu) ; coupé avec les animations. -->
    <Transition name="doc-panel-slide" :css="animationsEnabled">
    <DocInfoPanel
        v-if="panel && synced"
        :mode="panel"
        :stats="panelData.stats"
        :outline="panelData.outline"
        :active-heading="activeHeading"
        :markdown-bytes="panelData.bytes"
        :participants="(session?.peers.value.size ?? 0) + 1"
        :live="live"
        :collaborative="collaborative"
        :people="people"
        :can-write="canWrite"
        :info="info"
        @update:mode="emit('update:panel', $event)"
        @close="emit('update:panel', null)"
        @go="goToHeading"
        @profile="openPeerProfile"
        @locate="locatePeer"
        @set-access="setPeerAccess"
    />
    </Transition>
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
import type { AnyExtension, Editor, JSONContent } from '@tiptap/core';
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
import { DOC_TRIGGERS, DocMentions, insertDocRef, type DocTriggerChar } from '@/services/docEditor/docRefs';
import { SynRef, type DocRefKind } from '@/services/docEditor/docNodes';
import { RefCards } from '@/services/docEditor/docRefCards';
import { A4, DocPages, setPageView } from '@/services/docEditor/docPages';
import { Extension } from '@tiptap/core';
import { useMentionSource } from '@/composables/mentionSource';
import { docRefLabel, ensureDocRefLabel } from '@/composables/useDocRefLabels';
import type { MentionEntry } from '@/composables/useMentions';
import type { ReferenceKind } from '@/composables/useReferences';
import type { Range } from '@tiptap/core';
import { openedOrg } from '@/assets/var';
import MentionsList from '@/components/common/MentionsList.vue';
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import RefChipView from './RefChipView.vue';
import ImageView from './ImageView.vue';
import CodeBlockView from './CodeBlockView.vue';
import { DocImageUpload, type ImageUploadError } from '@/services/docEditor/docImageUpload';
import { docImageBlob, syncoFileId } from '@/composables/useDocImages';
import { saveBlob } from '@/assets/utils/downloadFile';
import type { PdfImage } from '@/services/docEditor/docPdf';
import { useDocSession, type DocSession } from '@/composables/useDocSession';
import { avatarColor } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import CalloutView from './CalloutView.vue';
import DocTableControls from './DocTableControls.vue';
import DocInfoPanel, { type DocFileInfo, type DocPanelMode, type DocPerson } from './DocInfoPanel.vue';
import { openProfile } from '@/composables/useProfile';
import useMotion from '@/composables/useMotion';
import { AccessError, accessChangeFor, effectiveLevel, fetchItemAccess, saveItemAccess, type AccessLevel, type ItemAccess } from '@/composables/useItemAccess';
import type { User } from '@/types/types';
import { docOutline, docStats, type DocStats, type OutlineItem } from '@/services/docEditor/docStats';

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
    /** Envoie une image comme fichier Synco chiffré à côté du document et rend son identifiant ; absent : pas d'images. */
    uploadImage?: (file: File) => Promise<string>;
    /** Panneau latéral ouvert (plan ou statistiques), piloté par le visionneur. */
    panel?: DocPanelMode | null;
    /** Taille et dates du fichier, pour les statistiques. */
    info?: DocFileInfo;
    /** Affichage en pages A4, aux dimensions de l'export PDF. */
    pageView?: boolean;
    /** Le lecteur peut régler les droits du fichier (propriétaire) : réglage par personne dans Présents. */
    canManageAccess?: boolean;
}>();

const emit = defineEmits<{
    (e: 'status', status: DocEditorStatus): void;
    /** Le fichier a été enregistré ailleurs entre-temps : nos modifications ne l'ont pas écrasé. */
    (e: 'conflict'): void;
    /** À recharger : la session suit une autre version du fichier. */
    (e: 'reload'): void;
    (e: 'error', message: string): void;
    /** Clic sur une référence : ouvrir sa cible (le parent ferme la fenêtre puis navigue). */
    (e: 'open-ref', ref: { kind: DocRefKind; id: string; spaceId?: string | null }): void;
    (e: 'update:panel', panel: DocPanelMode | null): void;
}>();

const toast = useToast();
const { animationsEnabled } = useMotion();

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

/**
 * Curseur d'un autre participant : nom posé en texte (jamais en HTML). Nom, couleur et identifiant sont imposés
 * à la réception d'après l'expéditeur réel (useDocSession → sanitizeAwareness) : un clic ouvre le bon profil.
 */
const renderCaret = (user: Record<string, any>): HTMLElement => {
    const caret = document.createElement('span');
    caret.className = 'collaboration-carets__caret';
    caret.style.borderColor = String(user.color ?? '#888');
    const label = document.createElement('span');
    label.className = 'collaboration-carets__label';
    label.style.backgroundColor = String(user.color ?? '#888');
    label.textContent = String(user.name ?? 'Membre');
    const userId = typeof user.id === 'string' ? user.id : null;
    if (userId) {
        caret.dataset.userId = userId;
        label.classList.add('collaboration-carets__label--link');
        label.title = `Voir le profil de ${label.textContent}`;
        // Sans ça, ProseMirror déplacerait notre propre curseur sous l'étiquette.
        label.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
        label.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPeerProfile(userId, e); });
    }
    caret.append(label);
    return caret;
};

// ── Pages A4 ─────────────────────────────────────────────────────────────────

const pageLayout = shallowRef<{ pages: number; lastFill: number } | null>(null);
/** Feuille A4 : marges de l'export ; en bas, le reste de la dernière page plus sa marge. */
const sheetStyle = computed(() => ({
    width: `${A4.width}px`,
    padding: `${A4.marginTop}px ${A4.marginX}px ${(pageLayout.value?.lastFill ?? 0) + A4.marginBottom}px`,
    '--a4-margin-bottom': `${A4.marginBottom}px`,
    '--a4-gap': `${A4.gap}px`,
}));

// ── Présents ─────────────────────────────────────────────────────────────────

const memberOf = (userId: string) => openedOrg.value?.members?.find((m) => m.userId === userId);

/** Membres dont le curseur est posé dans le texte (état de présence reçu, déjà assaini). */
const cursorOwners = shallowRef<ReadonlySet<string>>(new Set());
const refreshCursorOwners = () => {
    const next = new Set<string>();
    awareness.getStates().forEach((state, clientId) => {
        const id = (state?.user as { id?: unknown } | undefined)?.id;
        if (clientId !== doc.clientID && state?.cursor && typeof id === 'string') next.add(id);
    });
    const prev = cursorOwners.value;
    if (next.size !== prev.size || [...next].some((id) => !prev.has(id))) cursorOwners.value = next;
};
awareness.on('change', refreshCursorOwners);

const people = computed<DocPerson[]>(() => {
    const byUser = new Map<string, DocPerson>();
    const add = (userId: string, write: boolean) => {
        const known = byUser.get(userId);
        if (known) { known.tabs += 1; known.canWrite ||= write; return; }
        const name = props.displayName(userId);
        const row = access.value?.canManage ? access.value.members.find((r) => r.userId === userId) : undefined;
        byUser.set(userId, {
            userId, name, avatarUrl: memberOf(userId)?.user?.avatarUrl, color: avatarColor(name),
            canWrite: write, me: userId === props.userId, tabs: 1, hasCursor: cursorOwners.value.has(userId),
            access: row && !row.locked && userId !== props.userId ? effectiveLevel(row) : undefined,
        });
    };
    add(props.userId, canWrite.value);
    for (const p of session.value?.peers.value.values() ?? []) add(p.userId, p.canWrite);
    return [...byUser.values()].sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name, 'fr'));
});

/** Droits du fichier, chargés à l'ouverture de Présents quand le lecteur peut les régler. */
const access = shallowRef<ItemAccess | null>(null);
let accessSeq = 0;
async function refreshAccess(): Promise<void> {
    if (!props.canManageAccess) { access.value = null; return; }
    const seq = ++accessSeq;
    try {
        const a = await fetchItemAccess('file', props.fileId);
        if (seq === accessSeq) access.value = a;
    } catch {
        if (seq === accessSeq) access.value = null;
    }
}
watch(() => props.panel === 'people' && !!props.canManageAccess, (on) => { if (on) void refreshAccess(); }, { immediate: true });

const ACCESS_LABEL: Record<AccessLevel, string> = { none: 'aucun accès', read: 'lecture seule', write: 'peut modifier' };

/** Réglage depuis Présents : appliqué tout de suite ; le serveur met à jour (ou exclut) la personne dans la session. */
async function setPeerAccess(userId: string, level: AccessLevel) {
    const current = access.value;
    const row = current?.members.find((r) => r.userId === userId);
    if (!current || !row || row.locked || effectiveLevel(row) === level) return;
    const change = accessChangeFor(row, level);
    access.value = { ...current, members: current.members.map((r) => (r.userId === userId ? { ...r, override: change.level === 'inherit' ? null : change.level } : r)) };
    try {
        await saveItemAccess('file', props.fileId, [change]);
        toast.show(`${props.displayName(userId)} : ${ACCESS_LABEL[level]}.`, 'success');
    } catch (e) {
        toast.show(e instanceof AccessError ? e.message : 'Erreur de sauvegarde', 'error');
    } finally {
        void refreshAccess();
    }
}

function openPeerProfile(userId: string, event?: MouseEvent) {
    const user = memberOf(userId)?.user as User | undefined;
    if (!user) return void toast.show("Ce profil n'est pas disponible.", 'warning');
    openProfile(user, event);
}

/** Descend jusqu'au curseur d'un participant et fait ressortir son étiquette. */
function locatePeer(userId: string) {
    const caret = editor.value?.view.dom.querySelector<HTMLElement>(`.collaboration-carets__caret[data-user-id="${CSS.escape(userId)}"]`);
    if (!caret) return void toast.show("Son curseur n'est plus dans le texte.", 'info');
    caret.scrollIntoView({ block: 'center', behavior: 'smooth' });
    caret.querySelector('.collaboration-carets__label')?.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.2)', offset: 0.3 }, { transform: 'scale(1)' }],
        { duration: 700, easing: 'ease' },
    );
}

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

// ── Références : @ personnes, ! tâches, & fichiers (comme les messages) ─────

const mentionSource = useMentionSource();
const mention = reactive({
    open: false, kind: 'user' as ReferenceKind, query: '', items: [] as MentionEntry[], index: 0, loading: false,
    rect: null as DOMRect | null, range: null as Range | null,
});
let mentionTimer: ReturnType<typeof setTimeout> | null = null;
let mentionSeq = 0;

function refreshMention() {
    if (mention.kind === 'user') {
        // Même filtre que MentionsList (sinon l'index clavier ne correspond plus) ; pas de @everyone dans un document.
        const q = mention.query.toLowerCase();
        mention.items = mentionSource.entries.value
            .filter((e) => !e.special && (!q || e.name.toLowerCase().includes(q) || (e.pseudo?.toLowerCase().includes(q) ?? false)))
            .slice(0, 50);
        mention.loading = false;
        mention.index = Math.min(mention.index, Math.max(0, mention.items.length - 1));
        return;
    }
    // Noms chiffrés côté serveur : recherche distante, débouncée, la dernière réponse gagne.
    mention.loading = true;
    if (mentionTimer) clearTimeout(mentionTimer);
    const seq = ++mentionSeq;
    const { kind, query } = mention;
    mentionTimer = setTimeout(async () => {
        const found = await (mentionSource.search?.(kind, query) ?? Promise.resolve([])).catch(() => []);
        if (seq !== mentionSeq) return;
        mention.items = found.slice(0, 50);
        mention.index = 0;
        mention.loading = false;
    }, 200);
}

const takeMention = (char: DocTriggerChar, p: SuggestionProps<null, null>) => {
    const kind = DOC_TRIGGERS[char];
    const changed = kind !== mention.kind || p.query !== mention.query;
    mention.kind = kind;
    mention.query = p.query;
    mention.range = p.range;
    mention.rect = p.clientRect?.() ?? null;
    if (changed || !mention.open) refreshMention();
};

const pickMention = (entry: MentionEntry | undefined) => {
    const e = editor.value;
    if (!entry || !e || !mention.range) return;
    const kind: DocRefKind = entry.kind === 'role' ? 'role' : entry.kind === 'folder' ? 'folder' : mention.kind;
    ensureDocRefLabel(kind, entry.id, entry.name);
    insertDocRef(e, mention.range, kind, entry.id);
};

const mentionStyle = computed(() => {
    const r = mention.rect;
    return r ? { left: `${Math.max(8, Math.min(r.left, window.innerWidth - 336))}px`, top: `${r.top - 4}px`, zIndex: 2700 } : { display: 'none' };
});

const mentionBridge = {
    open: (char: DocTriggerChar, p: SuggestionProps<null, null>) => { mention.index = 0; mention.items = []; mention.open = true; takeMention(char, p); refreshMention(); },
    update: takeMention,
    keydown: ({ event }: { event: KeyboardEvent }) => {
        if (!mention.open) return false;
        const n = mention.items.length;
        if (event.key === 'ArrowDown') { if (n) mention.index = (mention.index + 1) % n; return true; }
        if (event.key === 'ArrowUp') { if (n) mention.index = (mention.index - 1 + n) % n; return true; }
        if (event.key === 'Enter' || event.key === 'Tab') { if (!n) return false; pickMention(mention.items[mention.index]); return true; }
        if (event.key === 'Escape') { mention.open = false; return true; }
        return false;
    },
    close: () => { mention.open = false; mention.range = null; if (mentionTimer) clearTimeout(mentionTimer); mentionSeq++; },
};

// ── Sélecteur de salon ou d'espace (menu « / ») ─────────────────────────────

interface PickerItem { id: string; name: string; sub?: string; logo?: string | null }
const picker = reactive({
    open: false, kind: 'thread' as 'thread' | 'space', query: '', items: [] as PickerItem[], index: 0, loading: false,
    pos: 0, left: 0, top: 0, below: true,
});
const pickerInput = ref<HTMLInputElement | null>(null);
const pickerPanel = ref<HTMLElement | null>(null);
let pickerTimer: ReturnType<typeof setTimeout> | null = null;
let pickerSeq = 0;

function refreshPicker() {
    const q = picker.query.trim().toLowerCase();
    if (picker.kind === 'space') {
        picker.items = (openedOrg.value?.spaces ?? [])
            .filter((sp) => !q || sp.name.toLowerCase().includes(q))
            .slice(0, 50)
            .map((sp) => ({ id: sp.id, name: sp.name, logo: sp.logo }));
        picker.index = 0;
        return;
    }
    picker.loading = true;
    if (pickerTimer) clearTimeout(pickerTimer);
    const seq = ++pickerSeq;
    const query = picker.query;
    pickerTimer = setTimeout(async () => {
        const found = await (mentionSource.search?.('thread', query) ?? Promise.resolve([])).catch(() => []);
        if (seq !== pickerSeq) return;
        picker.items = found.slice(0, 50).map((e) => ({ id: e.id, name: e.name, sub: e.pseudo }));
        picker.index = 0;
        picker.loading = false;
    }, 200);
}

function openPicker(kind: 'thread' | 'space') {
    const e = editor.value;
    if (!e || !e.isEditable) return;
    picker.kind = kind;
    picker.pos = e.state.selection.from;
    const c = e.view.coordsAtPos(picker.pos);
    picker.below = window.innerHeight - c.bottom > 360;
    picker.left = Math.max(8, Math.min(c.left, window.innerWidth - 296));
    picker.top = picker.below ? c.bottom + 6 : c.top - 6;
    picker.query = '';
    picker.items = [];
    picker.open = true;
    refreshPicker();
    void nextTick(() => pickerInput.value?.focus());
}

function closePicker(refocus = true) {
    if (!picker.open) return;
    picker.open = false;
    pickerSeq++;
    if (pickerTimer) clearTimeout(pickerTimer);
    if (refocus) editor.value?.commands.focus();
}

function pickPicker(i: number) {
    const item = picker.items[i];
    const e = editor.value;
    if (!item || !e) return;
    const pos = Math.min(picker.pos, e.state.doc.content.size);
    ensureDocRefLabel(picker.kind, item.id, item.name);
    picker.open = false;
    insertDocRef(e, { from: pos, to: pos }, picker.kind, item.id);
}

function onPickerKey(event: KeyboardEvent) {
    const n = picker.items.length;
    if (event.key === 'ArrowDown') { event.preventDefault(); if (n) picker.index = (picker.index + 1) % n; }
    else if (event.key === 'ArrowUp') { event.preventDefault(); if (n) picker.index = (picker.index - 1 + n) % n; }
    else if (event.key === 'Enter') { event.preventDefault(); pickPicker(picker.index); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePicker(); }
}

const onPickerOutside = (event: MouseEvent) => {
    if (picker.open && !pickerPanel.value?.contains(event.target as Node)) closePicker(false);
};
onMounted(() => { mentionSource.refresh?.(); window.addEventListener('mousedown', onPickerOutside, true); });
onBeforeUnmount(() => window.removeEventListener('mousedown', onPickerOutside, true));

const pickerStyle = computed(() => ({
    left: `${picker.left}px`,
    ...(picker.below ? { top: `${picker.top}px` } : { bottom: `${window.innerHeight - picker.top}px` }),
    zIndex: 2700,
}));

// ── Images ───────────────────────────────────────────────────────────────────

function onImageError(reason: ImageUploadError, file?: File) {
    const name = file ? `« ${file.name} »` : "L'image";
    const message = {
        unavailable: "Les images s'ajoutent aux documents rangés dans un espace.",
        format: `${name} : format d'image non pris en charge (PNG, JPEG, GIF, WebP, AVIF ou SVG).`,
        size: `${name} dépasse 20 Mo.`,
        upload: `${name} n'a pas pu être envoyée.`,
    }[reason];
    toast.show(message, reason === 'upload' ? 'error' : 'warning');
}

// ── Construction ─────────────────────────────────────────────────────────────

const extensions: AnyExtension[] = [
    ...docExtensions().map((e) => {
        if (e.name === 'callout') return Callout.extend({ addNodeView: () => VueNodeViewRenderer(CalloutView) });
        if (e.name === 'synRef') return SynRef.extend({ addNodeView: () => VueNodeViewRenderer(RefChipView), addProseMirrorPlugins: () => [RefCards()] });
        if (e.name === 'image') return e.extend({ addNodeView: () => VueNodeViewRenderer(ImageView) });
        if (e.name === 'codeBlock') return e.extend({ addNodeView: () => VueNodeViewRenderer(CodeBlockView) });
        return e;
    }),
    Placeholder.configure({
        placeholder: ({ editor }) => (editor.isEditable ? 'Tapez « / » pour insérer un bloc' : ''),
        showOnlyCurrent: true,
        includeChildren: false,
    }),
    Collaboration.configure({ document: doc, field: DOC_FRAGMENT }),
    CollaborationCaret.configure({
        provider: { awareness },
        user: { id: props.userId, name: myName, color: avatarColor(myName) },
        render: renderCaret,
    }),
    SlashCommands(slashBridge),
    DocSearch,
    DocImageUpload.configure({ upload: props.uploadImage ?? null, onError: onImageError }),
    MarkdownPaste,
    DocMentions(mentionBridge),
    Extension.create({ name: 'docPages', addProseMirrorPlugins: () => [DocPages((layout) => { pageLayout.value = layout; })] }),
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
watch([() => !!props.pageView, editor], ([on, e]) => { if (e && !e.isDestroyed) setPageView(e.view, on); }, { immediate: true });

// ── Recherche (Ctrl+F) ───────────────────────────────────────────────────────

const search = reactive({ open: false, query: '', count: 0, index: -1 });
const searchInput = ref<HTMLInputElement | null>(null);

const syncSearch = () => {
    const st = editor.value ? searchKey.getState(editor.value.state) : undefined;
    search.count = st?.matches.length ?? 0;
    search.index = st?.index ?? -1;
};
watch(editor, (e) => e?.on('transaction', syncSearch), { immediate: true });
watch(editor, (e) => {
    if (!e) return;
    e.storage.docMentions.openPicker = openPicker;
    e.storage.docMentions.openRef = (ref) => emit('open-ref', ref);
}, { immediate: true });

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

// ── Annuler / rétablir ───────────────────────────────────────────────────────
// Historique de Yjs (extension Collaboration) : chacun n'annule que ses propres changements. Dans le texte, Ctrl+Z,
// Ctrl+Y et Ctrl+Maj+Z sont ceux de l'extension ; ici, les mêmes raccourcis quand le focus a quitté le texte
// pour une commande de l'éditeur (poignée de tableau, langage d'un bloc de code, menu refermé → focus sur <body>).

const undo = (): boolean => !!editable.value && !!editor.value?.chain().focus().undo().run();
const redo = (): boolean => !!editable.value && !!editor.value?.chain().focus().redo().run();
/** État de l'historique, pour griser Annuler / Rétablir dans le menu ⋯ (lu à l'ouverture du menu). */
const historyState = () => ({
    canUndo: !!editable.value && !!editor.value?.can().undo(),
    canRedo: !!editable.value && !!editor.value?.can().redo(),
});

/** Dernier focus « utile » : dans cet éditeur (true) ou ailleurs (false). Le <body> ne compte pas. */
let focusedHere = false;
const onFocusIn = (event: FocusEvent) => {
    const t = event.target as Node | null;
    if (!t || t === document.body) return;
    focusedHere = !!scroller.value?.contains(t);
};
const isTypingField = (el: Element) => el.matches('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
const onHistoryShortcut = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    const wantsUndo = key === 'z' && !event.shiftKey;
    const wantsRedo = key === 'y' || (key === 'z' && event.shiftKey);
    if (!wantsUndo && !wantsRedo) return;
    const target = event.target as Element | null;
    if (!target || editor.value?.view.dom.contains(target)) return; // le texte : raccourcis de l'extension
    const here = target === document.body ? focusedHere : !!scroller.value?.contains(target) && !isTypingField(target);
    if (!here) return;
    if (wantsUndo ? undo() : redo()) event.preventDefault();
};
onMounted(() => {
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onHistoryShortcut);
});
onBeforeUnmount(() => {
    document.removeEventListener('focusin', onFocusIn);
    window.removeEventListener('keydown', onHistoryShortcut);
});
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

/** Images du document lisibles par le PDF (PNG, JPEG), en data: URL, par identifiant de fichier ; les autres restent en libellé. */
async function pdfImages(json: JSONContent): Promise<Record<string, PdfImage>> {
    const ids = new Set<string>();
    const walk = (n: JSONContent) => { const id = n.type === 'image' ? syncoFileId(n.attrs?.src) : null; if (id) ids.add(id); n.content?.forEach(walk); };
    walk(json);
    const out: Record<string, PdfImage> = {};
    await Promise.all([...ids].map(async (id) => {
        try {
            const blob = await docImageBlob(id);
            if (blob.type !== 'image/png' && blob.type !== 'image/jpeg') return;
            const [data, bitmap] = await Promise.all([
                new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(blob); }),
                createImageBitmap(blob),
            ]);
            out[id] = { data, width: bitmap.width, height: bitmap.height };
            bitmap.close();
        } catch { /* inaccessible : libellé dans le PDF */ }
    }));
    return out;
}

/** PDF du document tel qu'il est à l'écran (modifications pas encore enregistrées comprises), fait sur l'appareil. */
async function exportPdf(fileName: string): Promise<void> {
    const e = editor.value;
    if (!e || !synced.value) return;
    try {
        const { docToPdfBlob, pdfFileName } = await import('@/services/docEditor/docPdf');
        // Les chips gardent le libellé affiché ; un libellé inaccessible ne part pas dans le PDF.
        const json = e.getJSON();
        saveBlob(await docToPdfBlob(json, fileName, shownLabel, await pdfImages(json)), pdfFileName(fileName));
    } catch (error) {
        console.error('[Doc] export PDF', error);
        // Module de l'export introuvable : l'onglet tourne sur une ancienne version (mise à jour, serveur de dev reconstruit).
        const stale = error instanceof TypeError && /dynamically imported module|Importing a module script failed/i.test(error.message);
        toast.show(stale ? "Synco a été mis à jour : rechargez la page, puis relancez l'export." : "L'export PDF a échoué.", 'error', stale ? 8000 : 3000);
    }
}

/** Données lisibles des images Synco du document, en data: URL, par identifiant de fichier (inaccessibles : absentes). */
async function imageDataUrls(json: JSONContent): Promise<Record<string, string>> {
    const ids = new Set<string>();
    const walk = (n: JSONContent) => { const id = n.type === 'image' ? syncoFileId(n.attrs?.src) : null; if (id) ids.add(id); n.content?.forEach(walk); };
    walk(json);
    const out: Record<string, string> = {};
    await Promise.all([...ids].map(async (id) => {
        try {
            const blob = await docImageBlob(id);
            out[id] = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
        } catch { /* inaccessible : libellé dans la page */ }
    }));
    return out;
}

const shownLabel = (kind: string, id: string) => { const l = docRefLabel(kind as DocRefKind, id); return l.ok && !l.pending ? l.label : undefined; };

/** Page HTML autonome du document (images intégrées, aucun script), faite sur l'appareil. */
async function exportHtml(fileName: string): Promise<void> {
    const e = editor.value;
    if (!e || !synced.value) return;
    try {
        const { docToHtml, htmlFileName } = await import('@/services/docEditor/docHtml');
        const json = e.getJSON();
        const html = docToHtml(json, fileName, shownLabel, await imageDataUrls(json));
        saveBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), htmlFileName(fileName));
    } catch (error) {
        console.error('[Doc] export HTML', error);
        toast.show("L'export HTML a échoué.", 'error');
    }
}

async function copyMarkdown(): Promise<void> {
    if (!synced.value) return;
    try {
        await navigator.clipboard.writeText(yDocToMarkdown(doc));
        toast.show('Markdown copié', 'success');
    } catch {
        toast.show("Impossible d'accéder au presse-papiers.", 'error');
    }
}

// ── Plan et statistiques (panneau latéral) ───────────────────────────────────

const EMPTY_STATS: DocStats = docStats({ type: 'doc' });
const panelData = shallowRef<{ stats: DocStats; outline: OutlineItem[]; bytes: number }>({ stats: EMPTY_STATS, outline: [], bytes: 0 });
const activeHeading = ref(-1);
const scroller = ref<HTMLElement | null>(null);
let panelTimer: ReturnType<typeof setTimeout> | null = null;

const computePanel = () => {
    panelTimer = null;
    const e = editor.value;
    if (!e || !props.panel || !synced.value) return;
    const json = e.getJSON();
    panelData.value = { stats: docStats(json), outline: docOutline(json), bytes: new TextEncoder().encode(yDocToMarkdown(doc)).length };
    updateActiveHeading();
};
const schedulePanel = () => {
    if (!props.panel || panelTimer) return;
    panelTimer = setTimeout(computePanel, 250);
};
watch(editor, (e) => e?.on('update', schedulePanel), { immediate: true });
watch(() => [props.panel, synced.value], () => { if (props.panel) computePanel(); });

/** Éléments DOM des titres, dans l'ordre du plan. */
function headingElements(): HTMLElement[] {
    const e = editor.value;
    if (!e) return [];
    const out: HTMLElement[] = [];
    e.state.doc.descendants((node, pos) => {
        if (node.type.name !== 'heading') return true;
        const dom = e.view.nodeDOM(pos);
        if (dom instanceof HTMLElement) out.push(dom);
        return false;
    });
    return out;
}

/** Titre en cours de lecture : le dernier passé sous le haut de la zone visible. */
function updateActiveHeading() {
    const box = scroller.value?.getBoundingClientRect();
    if (!box) return;
    const els = headingElements();
    let idx = els.length ? 0 : -1;
    els.forEach((el, i) => { if (el.getBoundingClientRect().top <= box.top + 96) idx = i; });
    activeHeading.value = idx;
}
let scrollFrame = 0;
const onScroll = () => {
    if (!props.panel || props.panel !== 'outline' || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; updateActiveHeading(); });
};

function goToHeading(index: number) {
    const el = headingElements()[index];
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    activeHeading.value = index;
    const tint = 'color-mix(in srgb, var(--primary) 14%, transparent)';
    el.animate([{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.3 }, { backgroundColor: 'transparent' }], { duration: 1400, easing: 'ease' });
}

defineExpose({ leave, saveNow, exportPdf, exportHtml, copyMarkdown, openSearch, refreshAccess, undo, redo, historyState });

onBeforeUnmount(() => {
    for (const t of [markdownTimer, saveTimer, panelTimer]) if (t) clearTimeout(t);
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    doc.off('update', onDocChange);
    awareness.off('change', refreshCursorOwners);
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

/* Bloc de code (CodeBlockView.vue) : langage en haut à droite, coloration highlight.js. */
.doc-editor :deep(.doc-code-block) {
    position: relative;
    background: var(--bg2);
    border: 1px solid var(--border-color);
    border-radius: 0.5rem;
}
.doc-editor :deep(.doc-code-block pre) { background: none; border: 0; border-radius: 0; padding-top: 0.25rem; }
.doc-editor :deep(.doc-code-head) {
    display: flex;
    justify-content: flex-end;
    padding: 0.375rem 0.5rem 0;
    min-height: 0.75rem;
    user-select: none;
}
.doc-editor :deep(.doc-code-lang .select-menu-trigger) {
    height: 1.625rem;
    padding: 0 0.5rem;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-color: transparent;
    background: transparent;
    font-size: 0.75rem;
    opacity: 0.7;
    transition: opacity 150ms, border-color 150ms, background-color 150ms;
}
.doc-editor :deep(.doc-code-block:hover .doc-code-lang .select-menu-trigger),
.doc-editor :deep(.doc-code-lang .select-menu-trigger.select-menu-open),
.doc-editor :deep(.doc-code-lang .select-menu-trigger:focus-visible) {
    opacity: 1;
    border-color: var(--border-color);
    background: var(--bg);
}
.doc-editor :deep(.doc-code-lang-label) { font-size: 0.75rem; color: var(--text2); padding: 0 0.25rem; }

/* Couleurs des jetons : sombre par défaut, clair pour le thème clair et la feuille A4. */
.doc-editor {
    --hl-comment: #8b949e;
    --hl-keyword: #ff7b72;
    --hl-string: #a5d6ff;
    --hl-number: #79c0ff;
    --hl-title: #d2a8ff;
    --hl-type: #ffa657;
    --hl-tag: #7ee787;
    --hl-attr: #79c0ff;
    --hl-add: #aff5b4;
    --hl-add-bg: rgb(46 160 67 / 0.15);
    --hl-del: #ffdcd7;
    --hl-del-bg: rgb(248 81 73 / 0.15);
}
:global(body.light) .doc-editor,
.doc-a4-sheet {
    --hl-comment: #6e7781;
    --hl-keyword: #cf222e;
    --hl-string: #0a3069;
    --hl-number: #0550ae;
    --hl-title: #8250df;
    --hl-type: #953800;
    --hl-tag: #116329;
    --hl-attr: #0550ae;
    --hl-add: #116329;
    --hl-add-bg: #dafbe1;
    --hl-del: #82071e;
    --hl-del-bg: #ffebe9;
}
.doc-editor :deep(.hljs-comment),
.doc-editor :deep(.hljs-quote),
.doc-editor :deep(.hljs-meta) { color: var(--hl-comment); }
.doc-editor :deep(.hljs-comment) { font-style: italic; }
.doc-editor :deep(.hljs-keyword),
.doc-editor :deep(.hljs-selector-tag),
.doc-editor :deep(.hljs-doctag),
.doc-editor :deep(.hljs-template-tag) { color: var(--hl-keyword); }
.doc-editor :deep(.hljs-string),
.doc-editor :deep(.hljs-regexp),
.doc-editor :deep(.hljs-meta .hljs-string) { color: var(--hl-string); }
.doc-editor :deep(.hljs-number),
.doc-editor :deep(.hljs-literal),
.doc-editor :deep(.hljs-symbol),
.doc-editor :deep(.hljs-bullet),
.doc-editor :deep(.hljs-variable.language_),
.doc-editor :deep(.hljs-attr),
.doc-editor :deep(.hljs-attribute),
.doc-editor :deep(.hljs-property),
.doc-editor :deep(.hljs-selector-attr),
.doc-editor :deep(.hljs-selector-class),
.doc-editor :deep(.hljs-selector-id) { color: var(--hl-number); }
.doc-editor :deep(.hljs-title),
.doc-editor :deep(.hljs-title.function_),
.doc-editor :deep(.hljs-section) { color: var(--hl-title); }
.doc-editor :deep(.hljs-type),
.doc-editor :deep(.hljs-built_in),
.doc-editor :deep(.hljs-title.class_),
.doc-editor :deep(.hljs-variable),
.doc-editor :deep(.hljs-template-variable) { color: var(--hl-type); }
.doc-editor :deep(.hljs-name),
.doc-editor :deep(.hljs-tag),
.doc-editor :deep(.hljs-selector-pseudo) { color: var(--hl-tag); }
.doc-editor :deep(.hljs-addition) { color: var(--hl-add); background: var(--hl-add-bg); }
.doc-editor :deep(.hljs-deletion) { color: var(--hl-del); background: var(--hl-del-bg); }
.doc-editor :deep(.hljs-emphasis) { font-style: italic; }
.doc-editor :deep(.hljs-strong) { font-weight: 700; }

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

.doc-editor :deep(.doc-image) { display: inline-block; max-width: 100%; vertical-align: bottom; border-radius: 0.5rem; line-height: 0; }
.doc-editor :deep(.doc-image img) { display: block; max-width: 100%; height: auto; border-radius: 0.5rem; }
.doc-editor :deep(.doc-image--selected) { outline: 2px solid var(--primary); outline-offset: 2px; }
.doc-editor :deep(.doc-image-placeholder) {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    line-height: 1.4;
    font-size: 0.875rem;
    color: var(--text2);
    border: 1px dashed var(--border-color);
    border-radius: 0.5rem;
}
.doc-editor :deep(.doc-image-uploading) {
    display: inline-flex;
    align-items: center;
    padding: 0.25rem 0.625rem;
    margin: 0 0.125rem;
    font-size: 0.8125rem;
    color: var(--text2);
    border: 1px dashed color-mix(in srgb, var(--primary) 50%, transparent);
    border-radius: 0.375rem;
}

.doc-editor :deep(.doc-ref-chip) {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0 0.4rem;
    margin: 0 0.1rem;
    border-radius: 0.375rem;
    font-weight: 600;
    background-color: var(--primary-dark);
    color: var(--text);
    vertical-align: baseline;
}
.doc-editor :deep(.doc-ref-chip--link) { cursor: pointer; transition: filter 0.2s; }
.doc-editor :deep(.doc-ref-chip--link:hover) { filter: brightness(1.2); }
.doc-editor :deep(.doc-ref-chip--restricted) { background-color: color-mix(in srgb, var(--text) 8%, transparent); color: var(--text2); }
.doc-editor :deep(.ProseMirror-selectednode.doc-ref-chip) { outline: 2px solid color-mix(in srgb, var(--primary) 60%, transparent); }
/* Tâche, fichier ou dossier seul sur sa ligne : la carte des messages, à l'abri des styles du texte. */
.doc-editor :deep(.doc-ref-card) { display: block; max-width: 28rem; margin: 0.25rem 0; font-size: 0.875rem; line-height: 1.4; white-space: normal; }
.doc-editor :deep(.doc-ref-card p) { margin: 0; }
.doc-editor :deep(.doc-ref-card .doc-ref-chip) { margin: 0; }
.doc-editor :deep(.ProseMirror-selectednode.doc-ref-card) { outline: 2px solid color-mix(in srgb, var(--primary) 60%, transparent); outline-offset: 2px; border-radius: 0.75rem; }

.doc-editor :deep(.doc-prose blockquote) {
    border-left: 3px solid var(--border-color);
    padding-left: 1rem;
    color: var(--text2);
}

.doc-editor :deep(.doc-prose ul) { list-style: disc; padding-left: 1.5rem; }
.doc-editor :deep(.doc-prose ol) { list-style: decimal; padding-left: 1.5rem; }
.doc-editor :deep(.doc-prose li > p) { margin: 0; }
.doc-editor :deep(.doc-prose li + li) { margin-top: 0.25rem; }
.doc-editor :deep(.doc-prose ul[data-type='taskList']) { list-style: none; padding-left: 0; }
/* La case prend la place de la puce (1,5rem) : le texte s'aligne sur celui des listes à puces. */
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li) { display: flex; align-items: flex-start; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > label) {
    flex: 0 0 1.5rem;
    display: flex;
    align-items: center;
    height: 1.65em; /* repli */
    height: 1lh; /* centrée sur la première ligne, quelle que soit la taille du texte */
    margin: 0;
    user-select: none;
}
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > label > span) { display: none; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > div) { flex: 1; min-width: 0; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li > div > p) { margin: 0; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] input[type='checkbox']) {
    appearance: none;
    flex-shrink: 0;
    width: 1rem;
    height: 1rem;
    margin: 0;
    border: 1.5px solid color-mix(in srgb, var(--text) 35%, transparent);
    border-radius: 0.3rem;
    background: transparent center / 0.75rem no-repeat;
    cursor: pointer;
    transition: background-color 0.15s, border-color 0.15s;
}
.doc-editor :deep(.doc-prose ul[data-type='taskList'] input[type='checkbox']:hover) { border-color: var(--primary); }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] input[type='checkbox']:checked) {
    border-color: var(--primary);
    background-color: var(--primary);
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='white' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3.5 8.5l3 3 6-7'/%3E%3C/svg%3E");
}
.doc-editor :deep(.doc-prose ul[data-type='taskList'] input[type='checkbox']:focus-visible) { outline: 2px solid color-mix(in srgb, var(--primary) 60%, transparent); outline-offset: 2px; }
.doc-editor :deep(.doc-prose ul[data-type='taskList'] li[data-checked='true'] > div) { color: var(--text2); text-decoration: line-through; }

.doc-editor :deep(.doc-prose hr) { border: none; border-top: 1px solid var(--border-color); margin: 1.5rem 0; }
.doc-editor :deep(.doc-prose hr.ProseMirror-selectednode) { border-top-color: var(--primary); }

.doc-editor :deep(.doc-prose img) { max-width: 100%; height: auto; border-radius: 0.5rem; }
.doc-editor :deep(.doc-prose img.ProseMirror-selectednode) { outline: 2px solid var(--primary); }

/* Place sous le tableau pour la barre « + » d’ajout de ligne, qui ne recouvre plus le bloc suivant. */
.doc-editor :deep(.doc-prose .tableWrapper) { overflow-x: auto; margin-bottom: 1.75rem; }
/* Redimensionnement des colonnes : trait sur le bord droit de la colonne saisie. */
.doc-editor :deep(.doc-prose td),
.doc-editor :deep(.doc-prose th) { position: relative; }
.doc-editor :deep(.doc-prose .column-resize-handle) {
    position: absolute;
    top: 0;
    bottom: -1px;
    right: -2px;
    width: 3px;
    background: var(--primary);
    pointer-events: none;
    z-index: 2;
}
.doc-editor :deep(.doc-prose.resize-cursor),
.doc-editor :deep(.resize-cursor) { cursor: col-resize; }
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
/* Étiquette cliquable : ouvre le profil (le trait du curseur, lui, laisse passer les clics). */
.doc-editor :deep(.collaboration-carets__label--link) {
    pointer-events: auto;
    cursor: pointer;
    transition: filter 0.15s;
}
.doc-editor :deep(.collaboration-carets__label--link:hover) { filter: brightness(1.12); text-decoration: underline; text-underline-offset: 2px; }
.doc-editor :deep(.ProseMirror-yjs-selection) { opacity: 0.35; }

.doc-editor :deep(.ProseMirror-gapcursor)::after { border-top-color: var(--text); }

/* Panneau latéral : seule sa largeur s'anime ; son contenu, de largeur fixe, glisse avec son bord gauche. */
.doc-panel-slide-enter-active,
.doc-panel-slide-leave-active { transition: width 0.34s cubic-bezier(0.32, 0.72, 0, 1); }
.doc-panel-slide-enter-from,
.doc-panel-slide-leave-to { width: 0 !important; }

/* ── Pages A4 : feuilles blanches aux dimensions et tailles de l'export PDF (docPdf.ts, 1 pt = 4/3 px). ── */
.doc-editor.doc-a4 {
    --a4-desk: color-mix(in srgb, var(--text) 5%, var(--bg));
    background: var(--a4-desk);
    overflow-x: auto;
}
.doc-a4-sheet {
    position: relative;
    box-sizing: border-box;
    margin: 24px auto 40vh;
    background: #fff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.25), 0 8px 24px rgb(0 0 0 / 0.12);
    overflow-x: clip; /* coupe la bande entre deux feuilles à la largeur de la page */
    /* Couleurs du papier, comme le PDF, quel que soit le thème. */
    --text: #18181b;
    --text2: #71717a;
    --bg: #ffffff;
    --bg2: #e4e4e7;
    --border-color: #e4e4e7;
    --primary-dark: color-mix(in srgb, var(--primary) 22%, #fff);
    color: var(--text);
}
.doc-editor :deep(.doc-a4-sheet .doc-prose) { font-size: 14px; line-height: 1.3; min-height: 0; }
.doc-editor :deep(.doc-a4-sheet .doc-prose > * + *) { margin-top: 8px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose h1) { font-size: 26.67px; margin-top: 8px; margin-bottom: 10.67px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose h2) { font-size: 20.67px; margin-top: 13.33px; margin-bottom: 8px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose h3) { font-size: 17.33px; margin-top: 10.67px; margin-bottom: 5.33px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose h4) { font-size: 15.33px; margin-top: 8px; margin-bottom: 4px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose h5),
.doc-editor :deep(.doc-a4-sheet .doc-prose h6) { font-size: 14px; margin-top: 8px; margin-bottom: 4px; }
.doc-editor :deep(.doc-a4-sheet .doc-prose pre) { font-size: 11.33px; line-height: 1.25; }

/* Saut de page : fin de la feuille (reste blanc et marge du bas), bande du bureau, haut de la suivante. */
.doc-editor :deep(.doc-page-break) {
    position: relative;
    display: block;
    margin: 0 !important;
    pointer-events: none;
    user-select: none;
    list-style: none;
}
.doc-editor :deep(.doc-page-break)::before {
    content: '';
    position: absolute;
    left: -100vw;
    right: -100vw;
    top: calc(var(--fill) + var(--a4-margin-bottom));
    height: var(--a4-gap);
    background: var(--a4-desk);
    box-shadow: inset 0 6px 6px -6px rgb(0 0 0 / 0.25), inset 0 -6px 6px -6px rgb(0 0 0 / 0.25);
}
.doc-editor :deep(.doc-page-number) {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    font-size: 10.67px;
    line-height: 1;
    color: #71717a;
    white-space: nowrap;
}
.doc-editor :deep(.doc-page-break .doc-page-number) { top: calc(var(--fill) + 32px); }
/* En haut d'une nouvelle feuille, pas de marge avant le premier bloc (comme l'export). */
.doc-editor :deep(.doc-page-break + *) { margin-top: 0 !important; }
.doc-editor .doc-page-number--last { bottom: calc(var(--a4-margin-bottom) - 32px - 10.67px); }
.doc-editor :deep(.ProseMirror-dropcursor) { color: var(--primary); }
</style>
