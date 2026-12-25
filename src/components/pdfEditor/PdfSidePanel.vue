<template>
    <SidePanel :tabs="tabs" :mode="shownMode" label="Informations du PDF" @update:mode="onMode" @close="emit('close')">
        <!-- Signets : la table des matières que porte le PDF ; un clic emmène à sa destination. -->
        <template #outline>
            <nav aria-label="Signets du PDF">
                <div
                    v-for="row in outlineRows"
                    :key="keyOf(row.item.ref)"
                    class="flex items-center rounded-md transition-colors"
                    :class="isCurrent(row.item.ref) ? 'bg-(--primary)/10' : 'hover:bg-(--text)/5'"
                    :style="{ paddingLeft: `${Math.min(row.depth, 6) * 0.875}rem` }"
                >
                    <button
                        v-if="row.hasChildren"
                        type="button"
                        class="shrink-0 w-6 h-7 flex items-center justify-center text-(--text2) hover:text-(--text)"
                        :aria-label="row.expanded ? `Replier « ${row.item.title} »` : `Déplier « ${row.item.title} »`"
                        :aria-expanded="row.expanded"
                        @click="outline.toggle(row.item.ref)"
                    >
                        <i class="bi text-xs" :class="row.expanded ? 'bi-chevron-down' : 'bi-chevron-right'" aria-hidden="true" />
                    </button>
                    <span v-else class="shrink-0 w-6" aria-hidden="true" />
                    <button
                        type="button"
                        class="flex-1 min-w-0 text-left truncate py-1.5 pr-2 disabled:opacity-50"
                        :class="[
                            isCurrent(row.item.ref) ? 'text-(--primary) font-medium' : 'text-(--text)',
                            { 'font-semibold': row.item.bold && !isCurrent(row.item.ref), italic: row.item.italic },
                        ]"
                        :disabled="!destinationOf(row.item)"
                        :title="row.item.title"
                        :aria-current="isCurrent(row.item.ref) ? 'location' : undefined"
                        @click="goToItem(row.item)"
                    >{{ row.item.title || 'Sans titre' }}</button>
                </div>
            </nav>
            <p v-if="outlineIncomplete" class="px-2 pt-3 text-xs text-(--text2)">Une partie des signets n'a pas pu être lue.</p>
        </template>

        <!-- Annotations : tous les fils du document, par page ; aller à l'annotation, marquer comme résolu. -->
        <template #annotations>
            <div v-if="threads.length" class="flex flex-wrap items-center gap-1 px-1 pb-3">
                <button
                    v-for="f in FILTERS"
                    :key="f.id"
                    type="button"
                    class="px-2 py-1 rounded-md text-xs font-medium transition-colors"
                    :class="filter === f.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:bg-(--text)/5 hover:text-(--text)'"
                    :aria-pressed="filter === f.id"
                    @click="filter = f.id"
                >
                    {{ f.label }} <span class="tabular-nums opacity-70">{{ counts[f.id] }}</span>
                </button>
                <select
                    v-if="authors.length > 1"
                    v-model="author"
                    class="ml-auto max-w-[8rem] h-7 rounded-md border border-(--text)/10 bg-(--bg2)/30 px-1.5 text-xs text-(--text) focus:outline-none focus:border-(--primary)/50"
                    aria-label="Filtrer par auteur"
                >
                    <option value="">Tous les auteurs</option>
                    <option v-for="a in authors" :key="a" :value="a">{{ a }}</option>
                </select>
            </div>

            <template v-for="group in threadGroups" :key="group.page">
                <h4 class="px-2 pt-2 pb-1 text-xs font-semibold text-(--text2)">Page {{ group.label }}</h4>
                <ul>
                    <li v-for="t in group.threads" :key="keyOf(t.root.ref)" class="group relative">
                        <button
                            type="button"
                            class="w-full flex gap-2.5 text-left rounded-lg px-2 py-2 hover:bg-(--text)/5 transition-colors"
                            :class="{ 'opacity-60': isResolved(t) }"
                            @click="goToThread(t)"
                        >
                            <span
                                class="shrink-0 mt-0.5 w-6 h-6 rounded-md flex items-center justify-center text-xs"
                                :style="{ backgroundColor: tint(t.root), color: 'var(--text)' }"
                                aria-hidden="true"
                            ><i class="bi" :class="SUBTYPES[t.root.subtype]?.icon ?? 'bi-asterisk'" /></span>
                            <span class="flex-1 min-w-0">
                                <span class="flex items-baseline gap-1.5 text-xs text-(--text2)">
                                    <span class="truncate font-medium text-(--text)">{{ t.root.author?.trim() || 'Anonyme' }}</span>
                                    <span class="shrink-0">· {{ SUBTYPES[t.root.subtype]?.label ?? 'Annotation' }}</span>
                                </span>
                                <span v-if="t.root.contents" class="block mt-0.5 text-(--text) line-clamp-2 break-words">{{ t.root.contents }}</span>
                                <span class="flex items-center gap-2 mt-0.5 text-xs text-(--text2)">
                                    <span v-if="dateOf(t.root)">{{ dateOf(t.root) }}</span>
                                    <span v-if="t.replies.length"><i class="bi bi-chat-left-text" aria-hidden="true" /> {{ plural(t.replies.length, 'réponse', 'réponses') }}</span>
                                    <span v-if="isResolved(t)" class="text-(--primary)"><i class="bi bi-check2-circle" aria-hidden="true" /> Résolu</span>
                                </span>
                            </span>
                        </button>
                        <button
                            v-if="canResolve(t)"
                            type="button"
                            class="absolute top-2 right-1.5 p-1 rounded-md text-(--text2) hover:bg-(--primary)/10 hover:text-(--primary) opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                            :title="isResolved(t) ? 'Rouvrir' : 'Marquer comme résolu'"
                            :aria-label="isResolved(t) ? 'Rouvrir le fil' : 'Marquer le fil comme résolu'"
                            @click="toggleResolved(t)"
                        >
                            <i class="bi" :class="isResolved(t) ? 'bi-arrow-counterclockwise' : 'bi-check2-circle'" aria-hidden="true" />
                        </button>
                    </li>
                </ul>
            </template>

            <p v-if="!threads.length" class="px-2 py-6 text-(--text2) leading-relaxed">
                Aucune annotation pour l'instant.<template v-if="canAnnotate"> Surlignez du texte, ajoutez une note ou dessinez : chaque annotation et ses commentaires apparaîtront ici.</template>
            </p>
            <p v-else-if="!threadGroups.length" class="px-2 py-6 text-(--text2)">Aucune annotation ne correspond à ce filtre.</p>
        </template>

        <!-- Signatures : qui a signé et ce que vaut chaque signature, l'état de chaque zone. -->
        <template #signatures>
            <section v-if="signatureRows.length" class="mb-4">
                <h4 class="px-2 mb-1 text-xs font-semibold text-(--text2)">Signé</h4>
                <ul>
                    <li v-for="s in signatureRows" :key="s.key" class="flex gap-2.5 px-2 py-2 rounded-lg hover:bg-(--text)/3">
                        <i class="bi shrink-0 mt-0.5" :class="s.icon" :style="{ color: s.color }" aria-hidden="true" />
                        <span class="min-w-0">
                            <span class="block font-medium text-(--text) truncate">{{ s.name }}</span>
                            <span class="block text-xs text-(--text2)">{{ s.date || 'Date inconnue' }}<template v-if="s.timestamped"> · horodaté</template></span>
                            <span class="block text-xs" :style="{ color: s.color }">{{ s.label }}</span>
                        </span>
                    </li>
                </ul>
            </section>

            <section v-if="zones.length" class="mb-4">
                <h4 class="px-2 mb-1 text-xs font-semibold text-(--text2)">Zones de signature</h4>
                <ul>
                    <li v-for="z in zones" :key="z.name" class="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-(--text)/3">
                        <button
                            type="button"
                            class="flex-1 min-w-0 flex items-center gap-2 text-left disabled:cursor-default"
                            :disabled="!z.page"
                            :title="z.page ? `Aller à la zone ${z.number}` : undefined"
                            @click="z.page && stage.goToPage(z.page)"
                        >
                            <span class="shrink-0 w-6 h-6 rounded-md bg-(--bg2)/50 flex items-center justify-center text-xs font-semibold tabular-nums text-(--text)">{{ z.number }}</span>
                            <span class="min-w-0">
                                <span class="block text-(--text)">Zone {{ z.number }}</span>
                                <span class="block text-xs truncate" :class="z.signed ? 'text-(--primary)' : 'text-(--text2)'">
                                    {{ z.signed ? 'Signée' : z.reserved ? `En attente${z.reservedFor ? ` de ${z.reservedFor}` : ''}` : 'Libre' }}
                                </span>
                            </span>
                        </button>
                        <button
                            v-if="!z.signed && !z.reserved && canSign"
                            type="button"
                            class="default !text-xs !px-2 !py-1 gap-1"
                            :disabled="signBusy"
                            @click="emit('sign', z.name)"
                        >
                            <i class="bi bi-pen" aria-hidden="true" />Signer
                        </button>
                    </li>
                </ul>
            </section>

            <p v-if="!zones.length && !signatureRows.length" class="px-2 py-4 text-(--text2) leading-relaxed">
                Ce PDF n'a encore ni signature ni zone de signature.<template v-if="canPlaceZone"> Placez une zone à l'endroit où l'on signera.</template>
            </p>
            <p v-if="signBlocked && canSign" class="px-2 pb-3 text-xs text-(--text2) leading-relaxed">{{ signBlocked }}</p>

            <div v-if="canPlaceZone || canRequestSignature" class="flex flex-col gap-1.5 px-2 pt-1">
                <button v-if="canPlaceZone" type="button" class="default text-xs gap-1.5 justify-center" @click="emit('place-zone')">
                    <i class="bi bi-bounding-box-circles" aria-hidden="true" />Placer une zone de signature
                </button>
                <button v-if="canRequestSignature" type="button" class="default text-xs gap-1.5 justify-center" :disabled="signBusy" @click="emit('request-signature')">
                    <i class="bi bi-send" aria-hidden="true" />Demander une signature
                </button>
            </div>
        </template>

        <template #info>
            <div class="px-2 pt-2 pb-4">
                <p class="text-2xl font-bold text-(--text) tabular-nums">{{ formatNumber(pageCount) }} <span class="text-base font-semibold">{{ pageCount > 1 ? 'pages' : 'page' }}</span></p>
                <p v-if="metadata?.title" class="text-(--text2) mt-0.5 truncate" :title="metadata.title">{{ metadata.title }}</p>
            </div>
            <PanelGroups :groups="infoGroups" />
        </template>

        <template #people>
            <PresenceList
                :people="people"
                :collaborative="collaborative"
                subject="ce PDF"
                locate-icon="bi-cursor"
                @profile="(id, e) => emit('profile', id, e)"
                @locate="(id) => emit('locate', id)"
                @set-access="(id, level) => emit('set-access', id, level)"
            />
        </template>
    </SidePanel>
</template>

<script setup lang="ts">
/**
 * Barre latérale du PDF : signets, annotations, signatures, informations, présents. Montée dans le contexte
 * d'EmbedPDF (PdfWorkspace) : elle lit le document ouvert, sans rien envoyer nulle part.
 */
import { computed, ref } from 'vue';
import { useStage, useStageState, type StageCapability } from '@embedpdf/vue/stage';
import { useOutline, useOutlineState, type OutlineItem, type OutlineItemRef } from '@embedpdf/vue/outline';
import { useMetadataState } from '@embedpdf/vue/metadata';
import { useAnnotation, useCommentThreads, useComments } from '@embedpdf/vue/annotation';
import type { CommentThreadView } from '@embedpdf/vue/annotation';
import SidePanel, { type SidePanelTab } from '@/components/collab/SidePanel.vue';
import PanelGroups from '@/components/collab/PanelGroups.vue';
import PresenceList from '@/components/collab/PresenceList.vue';
import { fileGroup, formatDate, formatNumber, keepRows, plural, type PanelFileInfo, type PanelGroup } from '@/components/collab/panelFormat';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import { useToast } from '@/composables/useToast';
import type { AccessLevel } from '@/composables/useItemAccess';
import type { PresencePerson } from '@/composables/usePresencePeople';
import { useSignatureRows } from './signature/useSignatureRows';

type PageDestination = Parameters<StageCapability['goToDestination']>[0];
export type PageRef = Exclude<Parameters<StageCapability['goToPage']>[0], number>;

export type PdfPanelMode = 'outline' | 'annotations' | 'signatures' | 'info' | 'people';

/** Une zone de signature, telle que la montre la barre. */
export interface PanelZone {
    name: string;
    number: number;
    signed: boolean;
    /** Réservée par une demande en attente. */
    reserved: boolean;
    reservedFor: string | null;
    /** Page de la zone (pour s'y rendre), si elle est posée. */
    page: PageRef | null;
}

const props = defineProps<{
    mode: PdfPanelMode;
    people: PresencePerson[];
    collaborative: boolean;
    canWrite: boolean;
    /** Annoter est possible (écriture, et PDF pas encore signé). */
    canAnnotate: boolean;
    canSign: boolean;
    canPlaceZone: boolean;
    canRequestSignature: boolean;
    signBlocked: string | null;
    signBusy: boolean;
    zones: readonly PanelZone[];
    /** Personnes en direct, soi compris (0 : pas de session). */
    live: number;
    info?: PanelFileInfo;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: PdfPanelMode): void;
    (e: 'close'): void;
    (e: 'sign', zoneName: string): void;
    (e: 'place-zone'): void;
    (e: 'request-signature'): void;
    (e: 'profile', userId: string, event: MouseEvent): void;
    (e: 'locate', userId: string): void;
    (e: 'set-access', userId: string, level: AccessLevel): void;
}>();

const toast = useToast();
const stage = useStage();
const { pageCount } = useStageState();
const keyOf = (ref: unknown) => JSON.stringify(ref);

// ── Signets ─────────────────────────────────────────────────────────────────
const outline = useOutline();
const { rows: outlineRows, current: outlineCurrent, incomplete: outlineIncomplete } = useOutlineState();
const isCurrent = (ref: OutlineItemRef) => !!outlineCurrent.value && keyOf(outlineCurrent.value) === keyOf(ref);
/** Où mène un signet : sa destination, ou celle de son action « aller à ». Les liens vers l'extérieur ne sont pas suivis. */
const destinationOf = (item: OutlineItem): PageDestination | null => {
    if (item.target?.kind === 'goto') return item.target.destination;
    const root = item.action?.root;
    return root?.type === 'goto' ? root.destination : null;
};
const goToItem = (item: OutlineItem) => {
    const destination = destinationOf(item);
    if (destination) stage.goToDestination(destination);
};

// ── Annotations ─────────────────────────────────────────────────────────────
const annotation = useAnnotation();
const comments = useComments();
const threads = useCommentThreads();

type Filter = 'all' | 'open' | 'resolved';
const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Toutes' },
    { id: 'open', label: 'À traiter' },
    { id: 'resolved', label: 'Résolues' },
];
const filter = ref<Filter>('all');
const author = ref('');

const RESOLVED = new Set(['completed', 'accepted']);
const isResolved = (t: CommentThreadView) => RESOLVED.has(t.review.lastChange?.state.toLowerCase() ?? '');
const authorName = (t: CommentThreadView) => t.root.author?.trim() || 'Anonyme';

const authors = computed(() => [...new Set(threads.value.map(authorName))].sort((a, b) => a.localeCompare(b, 'fr')));
const byAuthor = computed(() => (author.value ? threads.value.filter((t) => authorName(t) === author.value) : threads.value));
const counts = computed<Record<Filter, number>>(() => {
    const resolved = byAuthor.value.filter(isResolved).length;
    return { all: byAuthor.value.length, open: byAuthor.value.length - resolved, resolved };
});
const threadGroups = computed(() => {
    const groups: { page: number; label: string; threads: CommentThreadView[] }[] = [];
    for (const t of byAuthor.value) {
        if (t.pageIndex < 0) continue;
        if (filter.value === 'open' && isResolved(t)) continue;
        if (filter.value === 'resolved' && !isResolved(t)) continue;
        const last = groups[groups.length - 1];
        if (last?.page === t.pageIndex) last.threads.push(t);
        else groups.push({ page: t.pageIndex, label: t.pageLabel, threads: [t] });
    }
    return groups;
});

const SUBTYPES: Record<string, { label: string; icon: string }> = {
    text: { label: 'Note', icon: 'bi-sticky' },
    'free-text': { label: 'Texte', icon: 'bi-fonts' },
    highlight: { label: 'Surlignage', icon: 'bi-highlighter' },
    underline: { label: 'Soulignement', icon: 'bi-type-underline' },
    squiggly: { label: 'Soulignement ondulé', icon: 'bi-type-underline' },
    strikeout: { label: 'Texte barré', icon: 'bi-type-strikethrough' },
    ink: { label: 'Dessin', icon: 'bi-pencil' },
    square: { label: 'Rectangle', icon: 'bi-square' },
    circle: { label: 'Ellipse', icon: 'bi-circle' },
    line: { label: 'Ligne', icon: 'bi-slash-lg' },
    polygon: { label: 'Polygone', icon: 'bi-pentagon' },
    polyline: { label: 'Ligne brisée', icon: 'bi-bezier2' },
    stamp: { label: 'Image', icon: 'bi-image' },
    caret: { label: 'Insertion', icon: 'bi-caret-up' },
    'file-attachment': { label: 'Pièce jointe', icon: 'bi-paperclip' },
    redact: { label: 'Masquage', icon: 'bi-eraser' },
};

/** Fond de la pastille : la couleur de l'annotation, adoucie. */
const tint = (a: object) => {
    const field = (name: string): unknown => (name in a ? (a as Record<string, unknown>)[name] : undefined);
    const color = field('color'), fontColor = field('fontColor');
    const c = typeof color === 'string' ? color : typeof fontColor === 'string' ? fontColor : null;
    return c && /^#[0-9a-f]{6}$/i.test(c) ? `${c}40` : 'color-mix(in srgb, var(--text) 8%, transparent)';
};
const dateOf = (a: { modifiedAt?: string | null; createdAt?: string | null }) => {
    const at = a.modifiedAt ?? a.createdAt;
    if (!at) return '';
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? '' : formatRelativeTime(d);
};

/** Aller à l'annotation : sa page, puis sélectionnée (son menu et son fil s'ouvrent). */
const goToThread = (t: CommentThreadView) => {
    stage.goToPage(t.page);
    annotation.selection.select([t.root.ref]);
};
const canResolve = (t: CommentThreadView) => props.canAnnotate && comments.canSetStatus(t.root.ref);
const toggleResolved = async (t: CommentThreadView) => {
    try {
        await comments.setStatus(t.root.ref, isResolved(t) ? 'none' : 'completed');
    } catch {
        toast.show("L'état du fil n'a pas pu être changé.", 'error');
    }
};

// ── Signatures ──────────────────────────────────────────────────────────────
const signatureRows = useSignatureRows();

// ── Informations ────────────────────────────────────────────────────────────
const { metadata } = useMetadataState();
const infoGroups = computed<PanelGroup[]>(() => {
    const m = metadata.value;
    const commented = threads.value.filter((t) => !!t.root.contents || t.replies.length > 0).length;
    const resolved = threads.value.filter(isResolved).length;
    return [
        {
            title: 'Document',
            rows: keepRows([
                ['Auteur', m?.author?.trim()],
                ['Sujet', m?.subject?.trim()],
                ['Mots-clés', m?.keywords?.trim()],
                ['Créé avec', m?.creator?.trim()],
                ['Produit par', m?.producer?.trim()],
                ['Création', formatDate(m?.createdAt)],
                ['Dernière modification', formatDate(m?.modifiedAt)],
                ['Signets', outlineRows.value.length ? 'Oui' : null],
            ]),
        },
        {
            title: 'Révision',
            rows: keepRows([
                ['Annotations', threads.value.length],
                ['Commentées', commented],
                ['Résolues', resolved],
                ['Signatures', signatureRows.value.length],
                ['Zones de signature', props.zones.length],
            ]),
        },
        fileGroup(props.info, { canWrite: props.canWrite, live: props.live }),
    ];
});

// ── Onglets ─────────────────────────────────────────────────────────────────
const hasOutline = computed(() => outlineRows.value.length > 0);
const hasSignatures = computed(() => props.canSign || props.zones.length > 0 || signatureRows.value.length > 0);
const tabs = computed<SidePanelTab<PdfPanelMode>[]>(() => [
    ...(hasOutline.value ? [{ id: 'outline' as const, label: 'Signets', icon: 'bi-bookmark' }] : []),
    { id: 'annotations', label: 'Annotations', icon: 'bi-chat-square-text', badge: counts.value.open },
    ...(hasSignatures.value ? [{ id: 'signatures' as const, label: 'Signatures', icon: 'bi-pen' }] : []),
    { id: 'info', label: 'Infos', icon: 'bi-info-circle' },
    { id: 'people', label: 'Présents', icon: 'bi-people', badge: props.people.length > 1 ? props.people.length : 0 },
]);
// Un onglet qui n'a plus lieu d'être (PDF sans signets) : on montre les annotations.
const shownMode = computed<PdfPanelMode>(() => (tabs.value.some((t) => t.id === props.mode) ? props.mode : 'annotations'));
const onMode = (mode: string) => emit('update:mode', mode as PdfPanelMode);
</script>
