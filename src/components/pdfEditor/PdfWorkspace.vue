<template>
    <div class="absolute inset-0 flex flex-col">
        <!-- Barre d'outils : sur le fond de la fenêtre, sans filet ; défile seule sur un téléphone. -->
        <div class="pdf-toolbar shrink-0 flex items-center gap-1 px-2 sm:px-3 h-12 overflow-x-auto" role="toolbar" aria-label="Outils du PDF">
            <button
                type="button"
                class="pdf-tool"
                :class="{ 'pdf-tool-on': showThumbs }"
                :title="showThumbs ? 'Masquer les pages' : 'Afficher les pages'"
                :aria-pressed="showThumbs"
                aria-label="Miniatures des pages"
                @click="showThumbs = !showThumbs"
            >
                <i class="bi bi-layout-sidebar" aria-hidden="true" />
            </button>

            <template v-if="canAnnotate">
                <div class="pdf-sep" />
                <button
                    v-for="tool in PDF_TOOLS"
                    :key="tool.id"
                    type="button"
                    class="pdf-tool"
                    :class="{ 'pdf-tool-on': activeToolId === tool.id }"
                    :title="tool.label"
                    :aria-label="tool.label"
                    :aria-pressed="activeToolId === tool.id"
                    @click="pickTool(tool.id)"
                >
                    <i class="bi" :class="tool.icon" aria-hidden="true" />
                </button>

                <template v-if="activeTool?.colorField">
                    <div class="pdf-sep" />
                    <div class="flex items-center gap-1" role="group" :aria-label="`Couleur : ${activeTool.label}`">
                        <button
                            v-for="c in PDF_COLORS"
                            :key="c.value"
                            type="button"
                            class="pdf-swatch"
                            :class="{ 'pdf-swatch-on': toolColor === c.value }"
                            :style="{ background: c.value }"
                            :title="c.label"
                            :aria-label="c.label"
                            :aria-pressed="toolColor === c.value"
                            @click="setToolColor(c.value)"
                        />
                    </div>
                </template>

                <div class="pdf-sep" />
                <button type="button" class="pdf-tool" title="Annuler (Ctrl+Z)" aria-label="Annuler" :disabled="!canUndo" @click="history.undo()">
                    <i class="bi bi-arrow-counterclockwise" aria-hidden="true" />
                </button>
                <button type="button" class="pdf-tool" title="Rétablir (Ctrl+Maj+Z)" aria-label="Rétablir" :disabled="!canRedo" @click="history.redo()">
                    <i class="bi bi-arrow-clockwise" aria-hidden="true" />
                </button>
            </template>

            <!-- Signature : zones (avant toute signature), signer soi-même, demander à quelqu'un. -->
            <template v-if="canSign">
                <div class="pdf-sep" />
                <button
                    v-if="canWrite && !isSigned"
                    type="button"
                    class="pdf-tool"
                    :class="{ 'pdf-tool-on': activeToolId === SIGNATURE_ZONE_TOOL }"
                    title="Placer une zone de signature"
                    aria-label="Placer une zone de signature"
                    :aria-pressed="activeToolId === SIGNATURE_ZONE_TOOL"
                    @click="toggleZoneTool"
                >
                    <i class="bi bi-bounding-box-circles" aria-hidden="true" />
                </button>
                <button
                    type="button"
                    class="pdf-text-tool"
                    :disabled="signBusy"
                    :title="freeZones.length ? 'Signer une zone : cliquez ensuite sur « Signer ici »' : 'Placez d’abord une zone de signature'"
                    @click="openSelfSign()"
                >
                    <i class="bi bi-pen" aria-hidden="true" />Signer
                </button>
                <button
                    v-if="canRequestSignature"
                    type="button"
                    class="pdf-text-tool"
                    :disabled="signBusy"
                    title="Envoyer un lien de signature à quelqu’un"
                    @click="requestSignature"
                >
                    <i class="bi bi-send" aria-hidden="true" /><span class="max-md:hidden">Demander une signature</span>
                </button>
            </template>

            <div class="flex-1 min-w-2" />
            <!-- Les autres personnes sur ce PDF : un clic emmène à leur page. -->
            <PdfPeerAvatars class="mr-2" @go="(i) => stage.goToPage(i)" />

            <button type="button" class="pdf-tool" title="Rechercher (Ctrl+F)" aria-label="Rechercher" :class="{ 'pdf-tool-on': searchOpen }" @click="openSearch">
                <i class="bi bi-search" aria-hidden="true" />
            </button>
            <!-- Sur un téléphone, le pincement zoome : les boutons laissent la place au numéro de page. -->
            <div class="pdf-sep max-sm:hidden" />
            <button type="button" class="pdf-tool max-sm:hidden" title="Zoom arrière" aria-label="Zoom arrière" :disabled="!stage.canZoomOut()" @click="stage.zoomOut()">
                <i class="bi bi-dash-lg" aria-hidden="true" />
            </button>
            <button
                type="button"
                class="max-sm:hidden h-8 min-w-[4.25rem] px-2 rounded-md text-xs tabular-nums text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                :title="zoomMode === 'fit-width' ? 'Zoom ajusté à la largeur' : 'Ajuster à la largeur'"
                aria-label="Ajuster à la largeur"
                @click="stage.fitWidth()"
            >
                {{ formatZoom(zoomLevel) }}
            </button>
            <button type="button" class="pdf-tool max-sm:hidden" title="Zoom avant" aria-label="Zoom avant" :disabled="!stage.canZoomIn()" @click="stage.zoomIn()">
                <i class="bi bi-plus-lg" aria-hidden="true" />
            </button>
            <div class="pdf-sep" />
            <form class="flex items-center gap-1.5 text-xs text-(--text2) tabular-nums" @submit.prevent="goToTypedPage">
                <input
                    v-model="pageInput"
                    type="text"
                    inputmode="numeric"
                    class="w-10 h-8 bg-(--bg2)/30 border border-(--text)/10 rounded-md text-center text-sm text-(--text) focus:outline-none focus:border-(--primary)/50"
                    aria-label="Aller à la page"
                    @focus="($event.target as HTMLInputElement).select()"
                    @blur="pageInput = String(currentPageIndex + 1)"
                />
                <span class="whitespace-nowrap pr-1">/ {{ pageCount }}</span>
            </form>
        </div>

        <SignatureBanner />

        <div class="flex-1 min-h-0 flex">
            <!-- Miniatures : une seconde vue du document, qui ne monte que les pages visibles. -->
            <aside v-show="showThumbs" class="pdf-thumbs shrink-0 w-40 h-full" aria-label="Pages">
                <Stage :token="ThumbsToken" class="w-full h-full">
                    <template #page="{ page }">
                        <button
                            type="button"
                            class="pdf-thumb"
                            :class="{ 'pdf-thumb-on': page.pageIndex === currentPageIndex }"
                            :aria-current="page.pageIndex === currentPageIndex ? 'page' : undefined"
                            :aria-label="`Page ${page.pageIndex + 1}`"
                            @click="stage.goToPage(page.ref)"
                        >
                            <RenderLayer thumbnail />
                        </button>
                    </template>
                    <template #page-chrome="{ page }">
                        <PdfThumbLabel :page-index="page.pageIndex" :current="page.pageIndex === currentPageIndex" />
                    </template>
                </Stage>
            </aside>

            <div ref="well" class="pdf-well relative flex-1 min-w-0 h-full">
                <!-- Recherche (Ctrl+F) : mêmes contrôles que celle des documents. -->
                <div v-if="searchOpen" class="absolute top-3 right-4 z-20" @pointerdown.stop>
                    <div class="pdf-floating flex items-center gap-1 p-1" role="search">
                        <div class="relative">
                            <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                            <input
                                ref="searchInput"
                                v-model="searchQuery"
                                type="search"
                                placeholder="Rechercher dans le PDF"
                                aria-label="Rechercher dans le PDF"
                                class="w-56 sm:w-64 h-8 bg-(--bg2)/30 border border-(--text)/10 rounded-md pl-7 pr-2.5 text-sm text-(--text) placeholder:text-(--text2)/60 focus:outline-none focus:border-(--primary)/50"
                                @keydown.enter.prevent="$event.shiftKey ? search.previousHit() : search.nextHit()"
                                @keydown.esc.prevent.stop="closeSearch"
                            />
                        </div>
                        <span class="min-w-[4.5rem] text-center text-xs tabular-nums text-(--text2)" aria-live="polite">{{ searchLabel }}</span>
                        <button type="button" class="pdf-tool" title="Précédent (Maj+Entrée)" aria-label="Résultat précédent" :disabled="!hitCount" @click="search.previousHit()">
                            <i class="bi bi-chevron-up" aria-hidden="true" />
                        </button>
                        <button type="button" class="pdf-tool" title="Suivant (Entrée)" aria-label="Résultat suivant" :disabled="!hitCount" @click="search.nextHit()">
                            <i class="bi bi-chevron-down" aria-hidden="true" />
                        </button>
                        <button type="button" class="pdf-tool" title="Fermer (Échap)" aria-label="Fermer la recherche" @click="closeSearch">
                            <i class="bi bi-x-lg" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                <Stage class="w-full h-full">
                    <template #page="{ page }">
                        <RenderLayer />
                        <SearchLayer />
                        <SelectionLayer />
                        <AnnotationLayer />
                        <FormLayer :controls="zoneControls" />
                        <PdfCursors :page-index="page.pageIndex" />
                    </template>
                    <template #overlay>
                        <SelectionMenu placement="top">
                            <div class="pdf-floating flex items-center gap-0.5 p-1">
                                <button type="button" class="pdf-menu-item" @click="copyText">
                                    <i class="bi bi-clipboard" aria-hidden="true" />Copier
                                </button>
                                <template v-if="canAnnotate">
                                    <button type="button" class="pdf-menu-item" @click="markSelection('highlight')">
                                        <i class="bi bi-highlighter" aria-hidden="true" />Surligner
                                    </button>
                                    <button type="button" class="pdf-menu-item" @click="markSelection('underline')">
                                        <i class="bi bi-type-underline" aria-hidden="true" />Souligner
                                    </button>
                                    <button type="button" class="pdf-menu-item" @click="markSelection('strikeout')">
                                        <i class="bi bi-type-strikethrough" aria-hidden="true" />Barrer
                                    </button>
                                </template>
                            </div>
                        </SelectionMenu>
                        <AnnotationMenu placement="bottom">
                            <div v-if="canAnnotate || threadTarget" class="pdf-floating flex flex-col">
                                <div v-if="canAnnotate" class="flex items-center gap-1 p-1">
                                    <template v-if="selectionColorField">
                                        <button
                                            v-for="c in PDF_COLORS"
                                            :key="c.value"
                                            type="button"
                                            class="pdf-swatch"
                                            :style="{ background: c.value }"
                                            :title="c.label"
                                            :aria-label="c.label"
                                            @click="recolorSelection(c.value)"
                                        />
                                        <div class="pdf-sep" />
                                    </template>
                                    <button
                                        v-if="selected.length === 1 && !isNoteSelected"
                                        type="button"
                                        class="pdf-tool"
                                        :class="{ 'pdf-tool-on': threadTarget }"
                                        title="Commenter"
                                        aria-label="Commenter l'annotation"
                                        :aria-expanded="!!threadTarget"
                                        @click="commentOpen = !commentOpen"
                                    >
                                        <i class="bi bi-chat-left-text" aria-hidden="true" />
                                    </button>
                                    <button type="button" class="pdf-tool pdf-tool-danger" title="Supprimer (Suppr)" aria-label="Supprimer l'annotation" @click="annotation.selection.delete()">
                                        <i class="bi bi-trash3" aria-hidden="true" />
                                    </button>
                                </div>
                                <PdfCommentThread
                                    v-if="threadTarget"
                                    ref="threadPanel"
                                    :key="threadKey"
                                    :class="{ 'pdf-thread-split': canAnnotate }"
                                    :target="threadTarget"
                                    :can-write="canAnnotate"
                                    :autofocus="isNoteSelected && !threadTarget.contents"
                                />
                            </div>
                        </AnnotationMenu>
                    </template>
                </Stage>
                <SelectionClipboard />
            </div>

            <!-- Barre latérale : signets, annotations, signatures, infos, présents. -->
            <Transition name="presence-slide">
                <PdfSidePanel
                    v-if="panel"
                    :mode="panel"
                    :people="presencePeople.people.value"
                    :collaborative="collaborative"
                    :can-write="canWrite"
                    :can-annotate="canAnnotate"
                    :can-sign="canSign"
                    :can-place-zone="canWrite && !isSigned"
                    :can-request-signature="canRequestSignature"
                    :sign-blocked="signBlocked"
                    :sign-busy="signBusy"
                    :zones="panelZones"
                    :live="liveCount"
                    :info="fileInfo"
                    @update:mode="emit('update:panel', $event)"
                    @close="emit('update:panel', null)"
                    @sign="openSelfSign"
                    @place-zone="placeZone"
                    @request-signature="requestSignature"
                    @profile="presencePeople.openPeerProfile"
                    @locate="locatePeer"
                    @set-access="presencePeople.setAccess"
                />
            </Transition>
        </div>

        <SignDialog
            v-if="signOpen"
            :title="signTarget ? `Signer la zone ${signTarget.number}` : 'Signer ce PDF'"
            :zone-count="1"
            :default-name="signerName"
            name-locked
            :busy="signBusy"
            :error="signError"
            @submit="selfSign"
            @cancel="signOpen = false"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue';
import { useDocuments, useDocumentsEvent } from '@embedpdf/vue/runtime';
import { Stage, useStage, useStageState } from '@embedpdf/vue/stage';
import { RenderLayer } from '@embedpdf/vue/render';
import { SearchLayer, useSearch, useSearchState } from '@embedpdf/vue/search';
import { SelectionClipboard, SelectionLayer, SelectionMenu, copySelection, useSelection } from '@embedpdf/vue/selection';
import { AnnotationLayer, AnnotationMenu, useAnnotation, useCommentThread, useAnnotationDefaults, useAnnotationEvent, useAnnotationState, useFilePickerProvider } from '@embedpdf/vue/annotation';
import { useInteraction, useInteractionState } from '@embedpdf/vue/interaction';
import { useHistory, useHistoryEvent, useHistoryState } from '@embedpdf/vue/history';
import { useCapability } from '@embedpdf/vue/runtime';
import type { ClientDocumentSync } from '@embedpdf/engine';
import { FormLayer, useFormEvent, useFormState, type FieldControl } from '@embedpdf/vue/form';
import { useSignature, useSignatureState } from '@embedpdf/vue/signature';
import { signatureApi } from '@/services/pdfEditor/signatureApi';
import { sealSigner, signField, signingErrorMessage } from '@/services/pdfEditor/pdfSigning';
import SignatureBanner from './signature/SignatureBanner.vue';
import SignatureZoneControl from './signature/SignatureZoneControl.vue';
import PdfSidePanel, { type PanelZone, type PdfPanelMode } from './PdfSidePanel.vue';
import type { PanelFileInfo } from '@/components/collab/panelFormat';
import { usePresencePeople } from '@/composables/usePresencePeople';
import { usePdfPresence } from './pdfPresence';
import { SignatureZoneKey, sameFieldRef, signatureZonesOf, type WorkspaceZone, type ZoneAction } from './signature/signatureZones';
import SignDialog from './signature/SignDialog.vue';
import { useToast } from '@/composables/useToast';
import PdfCommentThread from './PdfCommentThread.vue';
import PdfCursors from './PdfCursors.vue';
import PdfPeerAvatars from './PdfPeerAvatars.vue';
import { PdfSyncToken } from './pdfSyncPlugin';
import PdfThumbLabel from './PdfThumbLabel.vue';
import { ThumbsToken } from './pdfThumbsToken';
import { PDF_COLORS, PDF_TOOLS, formatZoom, parsePageInput, toolById, type PdfToolId } from './pdfTools';

const props = defineProps<{
    canWrite: boolean;
    /** Peut signer (et demander une signature) même quand le PDF est verrouillé par une demande. */
    canSign: boolean;
    /** Zones réservées à une demande en attente : nom de champ → pour qui. */
    reservedZones: ReadonlyMap<string, string | null>;
    userId: string;
    /** Session en direct possible pour ce fichier. */
    collaborative: boolean;
    /** Barre latérale ouverte, sur cet onglet (pilotée par la fenêtre), ou null. */
    panel: PdfPanelMode | null;
    canManageAccess: boolean;
    /** Ce que la fenêtre sait du fichier : taille, dates. */
    fileInfo?: PanelFileInfo;
    displayName: (userId: string) => string;
    fileId: string;
    /** Nom du compte : celui que porte une signature faite ici. */
    signerName: string;
    /** Pourquoi signer est impossible maintenant (session à plusieurs…), ou null. */
    signBlocked: string | null;
    canRequestSignature: boolean;
}>();
const emit = defineEmits<{
    change: [];
    /** Une signature vient d'entrer dans le document : à enregistrer tout de suite. */
    signed: [];
    requestSignature: [];
    /** Les zones de signature du document, à chaque changement. */
    zones: [zones: WorkspaceZone[]];
    'update:panel': [panel: PdfPanelMode | null];
    /** Le document est ouvert : sa synchronisation (mode client) pour la session en direct. */
    ready: [sync: ClientDocumentSync | null];
}>();

const toast = useToast();
const documents = useDocuments();
const stage = useStage();
const thumbs = useStage(ThumbsToken);
const { zoomLevel, zoomMode, currentPageIndex, pageCount } = useStageState();
const search = useSearch();
const { hitCount, activeHitIndex, status: searchStatus } = useSearchState();
const selection = useSelection();
const annotation = useAnnotation();
const { selected, editing } = useAnnotationState();
const interaction = useInteraction();
const { activeToolId } = useInteractionState();
const history = useHistory();
const { canUndo, canRedo } = useHistoryState();

// L'outil « Image » demande un fichier après le clic : boîte de dialogue du navigateur.
useFilePickerProvider();

// ── Modifications ───────────────────────────────────────────────────────────
useDocumentsEvent((d) => d.onUnsavedChangesChanged, ({ hasUnsavedChanges }) => { if (hasUnsavedChanges) emit('change'); });
useAnnotationEvent((a) => a.onCreated, () => emit('change'));
useAnnotationEvent((a) => a.onUpdated, () => emit('change'));
useAnnotationEvent((a) => a.onDeleted, () => emit('change'));

// ── Session en direct ───────────────────────────────────────────────────────
const pdfSync = useCapability(PdfSyncToken);
onMounted(() => emit('ready', pdfSync.sync()));

// Annuler ne touche que nos modifications ; ce qu'un autre a changé depuis reste tel quel.
useHistoryEvent((h) => h.onUndone, ({ skipped }) => {
    if (skipped > 0) toast.show("Certaines modifications n'ont pas été annulées : quelqu'un d'autre les a changées depuis.", 'info');
});
useHistoryEvent((h) => h.onUndoFailed, ({ reason }) => {
    toast.show(reason === 'unavailable' ? 'Cette modification ne peut plus être annulée.' : "L'annulation n'a pas pu se faire.", 'warning');
});

// ── Outils et couleurs ──────────────────────────────────────────────────────
const activeTool = computed(() => toolById(activeToolId.value));
const pickTool = (id: PdfToolId) => {
    if (id === 'pointer' || activeToolId.value === id) interaction.activateDefaultTool();
    else interaction.activateTool(id);
};
const toolDefaults = useAnnotationDefaults(() => activeTool.value?.id ?? 'ink');
const toolColor = computed(() => {
    const field = activeTool.value?.colorField;
    return field ? (toolDefaults.value as Record<string, unknown>)[field] : null;
});
const setToolColor = (color: string) => {
    const tool = activeTool.value;
    if (!tool?.colorField) return;
    annotation.tools.updateDefaults(tool.id, { [tool.colorField]: color });
};

/** Champ de couleur commun aux annotations sélectionnées (texte : couleur des lettres). */
const selectionColorField = computed<'color' | 'fontColor' | null>(() => {
    const kinds = new Set(selected.value.map((a) => a.subtype));
    if (!kinds.size) return null;
    if ([...kinds].every((k) => k === 'free-text')) return 'fontColor';
    if ([...kinds].some((k) => k === 'free-text' || k === 'stamp')) return null;
    return 'color';
});
const recolorSelection = (color: string) => {
    const field = selectionColorField.value;
    if (field) void annotation.selection.update({ [field]: color });
};

// ── Commentaires ────────────────────────────────────────────────────────────
// Une note s'ouvre sur son texte ; les autres annotations sur demande, ou d'office si elles en ont un.
const commentOpen = ref(false);
const single = computed(() => (selected.value.length === 1 ? selected.value[0] : null));
const isNoteSelected = computed(() => single.value?.subtype === 'text');
const threadKey = computed(() => (single.value ? JSON.stringify(single.value.ref) : ''));
watch(threadKey, () => { commentOpen.value = false; });
const singleThread = useCommentThread(() => single.value?.ref ?? null);
const threadPanel = ref<InstanceType<typeof PdfCommentThread> | null>(null);
const threadTarget = computed(() => {
    const a = single.value;
    if (!a) return null;
    const thread = singleThread.value;
    const hasContent = !!thread && (!!thread.root.contents || thread.replies.length > 0);
    if (isNoteSelected.value || commentOpen.value || hasContent) return a;
    return null;
});

// ── Saisie dans une zone de texte ───────────────────────────────────────────
// Une zone de texte nouvellement créée reçoit le focus sans curseur (Firefox) : la frappe serait
// ignorée jusqu'au premier clic dedans. On pose le curseur à la fin dès que la saisie commence.
const well = ref<HTMLElement | null>(null);
watch(editing, (box) => {
    if (!box) return;
    requestAnimationFrame(() => {
        const el = well.value?.querySelector<HTMLElement>('[contenteditable="true"]');
        const sel = window.getSelection();
        if (!el || !sel || (sel.rangeCount && el.contains(sel.anchorNode))) return;
        el.focus();
        // Au plus profond du dernier paragraphe, comme un clic : une position à la racine se perd au premier rendu.
        let node: Node = el;
        while (node.lastChild && node.lastChild.nodeName !== 'BR') node = node.lastChild;
        let offset = node.childNodes.length;
        if (node.nodeType === Node.TEXT_NODE) offset = node.textContent?.length ?? 0;
        else if (node.lastChild?.nodeName === 'BR') offset -= 1; // avant le <br> qui tient la ligne vide
        sel.collapse(node, offset);
    });
});

// ── Sélection de texte ──────────────────────────────────────────────────────
const copyText = async () => {
    try {
        await copySelection(selection);
        toast.show('Texte copié', 'success');
    } catch {
        toast.show("Le texte n'a pas pu être copié.", 'error');
    }
};
const markSelection = (tool: 'highlight' | 'underline' | 'strikeout') => {
    void annotation.createFromSelection(tool, { clear: true });
};

// ── Pages ───────────────────────────────────────────────────────────────────
const showThumbs = ref(typeof window !== 'undefined' && window.innerWidth >= 1024);
const pageInput = ref('1');
watch(currentPageIndex, (index) => {
    pageInput.value = String(index + 1);
    if (showThumbs.value) thumbs.reveal(index);
});
watch(showThumbs, (shown) => { if (shown) void nextTick(() => thumbs.reveal(currentPageIndex.value)); });
const goToTypedPage = (event: Event) => {
    const index = parsePageInput(pageInput.value, pageCount.value);
    if (index === null) pageInput.value = String(currentPageIndex.value + 1);
    else stage.goToPage(index);
    ((event.target as HTMLFormElement).querySelector('input') as HTMLInputElement | null)?.blur();
};

// ── Recherche ───────────────────────────────────────────────────────────────
const searchOpen = ref(false);
const searchQuery = ref('');
const searchInput = ref<HTMLInputElement | null>(null);
watch(searchQuery, (text) => { void search.search({ text }); });
const searchLabel = computed(() => {
    if (!searchQuery.value) return '';
    if (hitCount.value) return `${activeHitIndex.value + 1} sur ${hitCount.value}`;
    return searchStatus.value === 'searching' ? 'Recherche…' : 'Aucun résultat';
});
const openSearch = () => {
    searchOpen.value = true;
    void nextTick(() => { searchInput.value?.focus(); searchInput.value?.select(); });
};
const closeSearch = () => {
    searchOpen.value = false;
    search.clear();
};

// ── Signature ───────────────────────────────────────────────────────────────
const SIGNATURE_ZONE_TOOL = 'form-signature';
const signature = useSignature();
const { signatures, busy: engineBusy } = useSignatureState();
const { fields } = useFormState();

// Signé : plus aucune annotation (elle invaliderait la signature) ; signer les zones restantes reste permis.
const isSigned = computed(() => signatures.value.some((s) => s.signed && s.kind === 'signature'));
const canAnnotate = computed(() => props.canWrite && !isSigned.value);
const unsignedFields = computed(() => {
    void fields.value;
    void signatures.value;
    return signature.listUnsignedFields();
});

// ── Zones : une zone = un signataire ────────────────────────────────────────
const zones = computed(() => signatureZonesOf(fields.value).map((z) => ({
    ...z,
    signed: !unsignedFields.value.some((ref) => sameFieldRef(ref, z.ref)),
})));
/** Zones encore vides et réservées à personne : celles que l'on peut signer ici ou attribuer. */
const freeZones = computed(() => zones.value.filter((z) => !z.signed && !props.reservedZones.has(z.name)));
watch(zones, (list) => emit('zones', list.map(({ name, number, signed }) => ({ name, number, signed }))), { immediate: true });

const zoneAction = (name: string): ZoneAction => {
    if (props.reservedZones.has(name)) return { kind: 'reserved', label: props.reservedZones.get(name) ?? null };
    return props.canSign ? { kind: 'sign' } : { kind: 'idle' };
};
provide(SignatureZoneKey, {
    zoneOf: (ref) => {
        const zone = zones.value.find((z) => sameFieldRef(z.ref, ref));
        return zone ? { name: zone.name, number: zone.number, action: zoneAction(zone.name) } : null;
    },
    activate: (name) => openSelfSign(name),
});
// Liste fixe (une liste écrite dans le gabarit serait neuve à chaque rendu).
const zoneControls: FieldControl[] = [
    { for: (w) => w.control === 'signature' && !w.signed, component: SignatureZoneControl },
];

/** Les zones telles que les montre la barre latérale : état, demande en attente, page. */
const panelZones = computed<PanelZone[]>(() => zones.value.map((z) => {
    const field = fields.value.find((f) => sameFieldRef(f.ref, z.ref));
    return {
        name: z.name,
        number: z.number,
        signed: z.signed,
        reserved: props.reservedZones.has(z.name),
        reservedFor: props.reservedZones.get(z.name) ?? null,
        page: field?.widgets[0]?.page ?? null,
    };
}));
/** Depuis la barre latérale : l'outil de zone, prêt à poser. */
const placeZone = () => {
    if (activeToolId.value !== SIGNATURE_ZONE_TOOL) interaction.activateTool(SIGNATURE_ZONE_TOOL);
    toast.show('Tracez la zone de signature sur la page.', 'info');
};

const toggleZoneTool = () => {
    if (activeToolId.value === SIGNATURE_ZONE_TOOL) interaction.activateDefaultTool();
    else interaction.activateTool(SIGNATURE_ZONE_TOOL);
};
// Une zone se pose une fois, puis l'outil revient à la sélection (on la déplace, on la redimensionne).
useFormEvent((f) => f.onFieldCreated, () => {
    if (activeToolId.value === SIGNATURE_ZONE_TOOL) interaction.activateDefaultTool();
    emit('change');
});
useFormEvent((f) => f.onFieldDeleted, () => emit('change'));
useFormEvent((f) => f.onFieldUpdated, () => emit('change'));

const signOpen = ref(false);
const signing = ref(false);
const signError = ref<string | null>(null);
const signBusy = computed(() => signing.value || engineBusy.value);

/** La zone que l'on signe : une seule à la fois, jamais toutes d'un coup. */
const signTarget = ref<{ name: string; number: number } | null>(null);

const openSelfSign = (name?: string) => {
    if (props.signBlocked) return void toast.show(props.signBlocked, 'warning');
    if (!zones.value.length) return void toast.show('Placez d’abord une zone de signature sur la page.', 'info');
    const target = name ? freeZones.value.find((z) => z.name === name) : freeZones.value[0];
    if (!target) {
        const reserved = name && props.reservedZones.has(name);
        return void toast.show(reserved ? 'Cette zone est réservée à un autre signataire.' : 'Toutes les zones sont signées ou réservées.', 'info');
    }
    // Plusieurs zones libres, depuis la barre : on désigne celle que l'on signe sur la page.
    if (!name && freeZones.value.length > 1) {
        return void toast.show('Cliquez sur « Signer ici » dans la zone que vous signez.', 'info');
    }
    signTarget.value = { name: target.name, number: target.number };
    signError.value = null;
    signOpen.value = true;
};

let sealInfo: Promise<{ maxCmsBytes: number }> | null = null;

async function selfSign({ name, png }: { name: string; png: Uint8Array }): Promise<void> {
    if (props.signBlocked) { signError.value = props.signBlocked; return; }
    signing.value = true;
    signError.value = null;
    try {
        await flushPending();
        sealInfo ??= signatureApi.seal();
        const { maxCmsBytes } = await sealInfo.catch((err: unknown) => { sealInfo = null; throw err; });
        const target = zones.value.find((z) => z.name === signTarget.value?.name && !z.signed);
        if (!target) throw new Error('Cette zone est déjà signée.');
        const result = await signField(signature, {
            field: target.ref,
            mark: png,
            signerName: name,
            reason: 'Signé dans Synco',
            signingKey: sealSigner((digest, algorithm) => signatureApi.selfSign(props.fileId, digest, algorithm), maxCmsBytes),
            certify: !isSigned.value,
        });
        signOpen.value = false;
        if (result.validationInfoError) toast.show('Signature faite ; les données de validation à long terme n’ont pas pu être ajoutées.', 'warning');
        emit('signed');
    } catch (err) {
        console.error('[PdfWorkspace] signature', err instanceof Error ? err.message : 'erreur');
        signError.value = signingErrorMessage(err);
    } finally {
        signing.value = false;
    }
}

const requestSignature = () => {
    if (props.signBlocked) return void toast.show(props.signBlocked, 'warning');
    if (!zones.value.length) return void toast.show('Placez d’abord la zone où la personne signera.', 'info');
    if (!freeZones.value.length) return void toast.show('Toutes les zones sont déjà signées ou réservées : placez-en une autre.', 'info');
    emit('requestSignature');
};

// ── Présents ────────────────────────────────────────────────────────────────
const presence = usePdfPresence();
/** Page où se trouve le curseur d'un participant (sa première fenêtre qui en a un). */
const pageOf = (userId: string): number | null => {
    if (!presence) return null;
    for (const [socketId, peer] of presence.peers.value) {
        const page = presence.cursors.value.get(socketId)?.pg;
        if (peer.userId === userId && page !== undefined) return page;
    }
    return null;
};
const presencePeople = usePresencePeople({
    fileId: () => props.fileId,
    userId: () => props.userId,
    canWrite: () => props.canWrite,
    peers: () => presence?.peers.value.values() ?? [],
    displayName: props.displayName,
    canManageAccess: () => props.canManageAccess,
    active: () => props.panel === 'people',
    hasCursor: (userId) => pageOf(userId) !== null,
});
/** Personnes en direct, soi compris (0 sans autre participant). */
const liveCount = computed(() => {
    const n = presence?.peers.value.size ?? 0;
    return n ? n + 1 : 0;
});
const locatePeer = (userId: string) => {
    const page = pageOf(userId);
    if (page === null) return void toast.show("Son curseur n'est plus sur le PDF.", 'info');
    stage.goToPage(page);
};

// ── Clavier ─────────────────────────────────────────────────────────────────
const typing = (target: EventTarget | null) => {
    const el = target as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
};
const onKeydown = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'f') { e.preventDefault(); openSearch(); return; }
    if (mod && (key === '+' || key === '=')) { e.preventDefault(); stage.zoomIn(); return; }
    if (mod && key === '-') { e.preventDefault(); stage.zoomOut(); return; }
    if (mod && key === '0') { e.preventDefault(); stage.fitWidth(); return; }
    if (typing(e.target) || editing.value) return;
    if (!canAnnotate.value) return;
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) history.redo(); else history.undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); history.redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.value.length) { e.preventDefault(); void annotation.selection.delete(); }
};
onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

/** Échap : ferme la recherche, termine une saisie, désélectionne, repose l'outil ; sinon laisse la fenêtre se fermer. */
const consumeEscape = (): boolean => {
    if (searchOpen.value) { closeSearch(); return true; }
    if (editing.value) { void annotation.text.end(); return true; }
    if (selected.value.length) { annotation.selection.clear(); return true; }
    if (selection.hasSelection()) { selection.clear(); return true; }
    if (activeToolId.value && activeToolId.value !== 'pointer') {
        annotation.cancel();
        interaction.activateDefaultTool();
        return true;
    }
    return false;
};

/**
 * Valide ce qui est en cours : un trait de stylo (le moteur attend un instant d'autres traits avant de le
 * créer) et la saisie d'une zone de texte. Avant un enregistrement, pour qu'il contienne ce qu'on voit.
 */
const flushPending = async (): Promise<boolean> => {
    // Sans condition : `draft.get()` ne voit pas un trait de stylo en attente, `finish()` le termine.
    await annotation.draft.finish();
    if (annotation.text.getEditing()) await annotation.text.end();
    // Le texte d'un commentaire en cours de saisie (Ctrl+S sans quitter le champ).
    await threadPanel.value?.flush();
    // Une annotation visible mais pas encore écrite par le moteur : son évènement « créée » viendra après.
    return annotation.list().some((a) => annotation.isPending(a.ref));
};

/** Le PDF avec toutes ses modifications (enregistrement incrémental : les signatures existantes restent valides). */
const download = (): Promise<Uint8Array> => documents.download();

defineExpose({ download, flushPending, openSearch, consumeEscape });
</script>

<style scoped>
.pdf-well {
    background: color-mix(in srgb, var(--bg2) 20%, transparent);
}
.pdf-toolbar,
.pdf-thumbs {
    background: var(--bg);
}

.pdf-sep {
    flex: none;
    width: 1px;
    height: 1.25rem;
    margin: 0 0.25rem;
    background: var(--border-color);
}

/* Boutons d'outil : ceux de la barre de l'éditeur de documents (DocEditor). */
.pdf-tool {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    border-radius: 0.375rem;
    color: var(--text2);
    font-size: 1rem;
    transition: background-color 0.15s, color 0.15s, transform 0.1s;
}
.pdf-tool:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.pdf-tool:active { transform: scale(0.92); }
.pdf-tool:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.pdf-tool:disabled { opacity: 0.4; pointer-events: none; }
.pdf-tool-on { color: var(--primary); background: color-mix(in srgb, var(--primary) 15%, transparent); }
.pdf-tool-danger:hover { color: rgb(239 68 68); background: rgb(239 68 68 / 0.1); }

.pdf-swatch {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 9999px;
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 20%, transparent);
    transition: transform 0.1s;
}
.pdf-swatch:hover { transform: scale(1.1); }
.pdf-swatch:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.pdf-swatch-on { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--primary); }

.pdf-floating {
    background: var(--bg);
    border: 1px solid var(--border-color);
    border-radius: 0.75rem;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.35);
}
.pdf-menu-item {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 2rem;
    padding: 0 0.6rem;
    border-radius: 0.375rem;
    font-size: 0.8125rem;
    color: var(--text);
    white-space: nowrap;
    transition: background-color 0.15s;
}
.pdf-menu-item:hover { background: color-mix(in srgb, var(--text) 6%, transparent); }
.pdf-menu-item:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }

.pdf-text-tool {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 2rem;
    padding: 0 0.6rem;
    border-radius: 0.375rem;
    font-size: 0.8125rem;
    color: var(--text2);
    white-space: nowrap;
    transition: background-color 0.15s, color 0.15s;
}
.pdf-text-tool:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.pdf-text-tool:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.pdf-text-tool:disabled { opacity: 0.4; pointer-events: none; }

.pdf-thread-split { border-top: 1px solid var(--border-color); }

.pdf-thumb {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 2px;
    outline: 2px solid transparent;
    outline-offset: 3px;
    transition: outline-color 0.15s;
}
.pdf-thumb:hover { outline-color: color-mix(in srgb, var(--text) 25%, transparent); }
.pdf-thumb-on, .pdf-thumb-on:hover { outline-color: var(--primary); }
.pdf-thumb:focus-visible { outline-color: var(--primary); }

/* Barre « Présents » : glisse depuis la droite comme le panneau des documents. */
.presence-slide-enter-active,
.presence-slide-leave-active { transition: width 0.34s cubic-bezier(0.32, 0.72, 0, 1); }
.presence-slide-enter-from,
.presence-slide-leave-to { width: 0 !important; }
</style>
