<template>
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Stockage</h1>
                    <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                </div>

                <!-- Plein ou presque : ce qui demande d'agir, en tête, avec l'action qui libère de la place. -->
                <div v-if="max > 0 && ratio >= 0.9" class="mt-6 px-5 py-4 rounded-2xl border border-red-500/40 bg-red-500/10 flex flex-wrap items-center gap-4" role="alert">
                    <i class="bi bi-hdd-fill text-lg text-red-500" />
                    <p class="flex-1 min-w-60 text-sm text-(--text)">
                        <b class="font-semibold">{{ full ? 'Le stockage est plein' : `Plus que ${bytes(Math.max(0, max - used))} libres` }}</b>
                        <span class="text-(--text2)">{{ full ? " : les nouveaux fichiers sont refusés." : ' : les envois seront refusés une fois plein.' }}</span>
                    </p>
                    <button type="button" class="set-btn" @click="showBiggest">Voir les plus gros fichiers</button>
                </div>

                <div class="mt-6">

                    <!-- ============ Utilisation ============ -->
                    <SettingsSection data-setting="storage-usage" title="Utilisation">
                        <template #desc>
                            La place prise par les fichiers, espace par espace. Un espace mène à ses fichiers.
                            <RouterLink v-if="canSeeRoute('OrgSettingsStatsFiles')" :to="{ name: 'OrgSettingsStatsFiles' }" class="block mt-1.5 font-medium text-(--primary) hover:underline underline-offset-2">Voir l'évolution dans Statistiques</RouterLink>
                        </template>

                        <div class="set-list">
                            <div class="px-5 py-5">
                                <div class="flex flex-wrap items-start justify-between gap-4">
                                    <div>
                                        <p class="st-fig">{{ bytes(used) }}<small v-if="max > 0">sur {{ bytes(max) }}</small></p>
                                        <p class="mt-0.5 text-[13px] text-(--text2) tabular-nums">
                                            <template v-if="max > 0"><b class="font-semibold" :class="full ? 'text-red-500' : 'text-(--text)'">{{ full ? 'Plein' : bytes(Math.max(0, max - used)) }}</b>{{ full ? '' : ' libres' }}</template>
                                            <template v-else>Forfait sans limite de stockage</template>
                                        </p>
                                    </div>
                                    <!-- Forfait : bouton en place, sans facturation ni route d'API pour l'instant. -->
                                    <button v-if="isOwner" data-setting="storage-plan" type="button" class="set-btn" title="Bientôt disponible" @click="planSoon">
                                        <i class="bi bi-arrow-left-right" />Changer de forfait
                                    </button>
                                    <span v-else data-setting="storage-plan" class="set-btn st-lock" :title="`Seul ${orgOwnerName} peut changer le forfait`"><i class="bi bi-lock-fill" />Changer de forfait</span>
                                </div>
                                <!-- La barre, découpée par espace dans la couleur de chacun (celle de son logo, sinon un ton du vert). -->
                                <div v-if="max > 0 || segments.length" class="st-bar" role="img" :aria-label="barLabel">
                                    <span v-for="seg in segments" :key="seg.id" :style="{ width: `${seg.width}%`, background: seg.color }" :title="`${seg.name} : ${bytes(seg.used)}`" />
                                </div>
                            </div>

                            <div data-setting="storage-spaces">
                                <div v-if="spaceRows.length > SPACES_FOLDED" class="px-5 pt-3">
                                    <div class="relative max-w-64">
                                        <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs" />
                                        <label for="storage-space-search" class="sr-only">Rechercher un espace</label>
                                        <input id="storage-space-search" v-model="spaceSearch" type="search" placeholder="Rechercher un espace" class="st-input pl-8" />
                                    </div>
                                </div>
                                <button v-for="row in visibleSpaces" :key="row.id" type="button" class="st-space" :title="`Voir les fichiers de ${row.name}`" @click="showSpace(row.id)">
                                    <span v-if="row.id === '__org__'" class="w-7 h-7 rounded grid place-items-center text-[13px] text-(--text2) bg-(--text)/5"><i class="bi bi-building" /></span>
                                    <SpaceLogo v-else :name="row.name" :logo="row.logo" :size="28" />
                                    <span class="min-w-0 flex items-center gap-2 text-sm font-medium text-(--text)">
                                        <span class="st-swatch" :style="{ background: colorOf(row.id) }" />
                                        <span class="truncate">{{ row.name }}</span>
                                    </span>
                                    <span class="text-sm text-(--text) tabular-nums text-right">{{ bytes(row.used) }}</span>
                                    <span class="text-[13px] text-(--text2) tabular-nums text-right">{{ percent(row.used) }}</span>
                                    <i class="bi bi-chevron-right text-xs text-(--text2)" />
                                </button>
                                <p v-if="!filteredSpaces.length" class="px-5 py-3 text-[13px] text-(--text2)">
                                    {{ spaceSearch ? 'Aucun espace ne correspond.' : "Aucun espace n'utilise de stockage." }}
                                </p>
                                <button v-if="hiddenSpaces > 0" type="button" class="w-full px-5 py-3 text-left text-[13px] text-(--text2) hover:text-(--text) cursor-pointer" @click="showAllSpaces = true">
                                    Afficher les {{ hiddenSpaces }} autres<template v-if="hiddenSpaces <= 3"> ({{ hiddenNames }})</template>
                                </button>
                            </div>
                        </div>
                    </SettingsSection>

                    <!-- ============ Fichiers ============ -->
                    <SettingsSection ref="filesSection" data-setting="storage-files" title="Fichiers" desc="Les plus gros d'abord, pour libérer de la place. Supprimé, un fichier l'est pour tout le monde.">
                        <div class="set-list">
                            <div class="flex flex-wrap items-center gap-2 px-5 py-3">
                                <div class="relative flex-1 basis-48">
                                    <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" />
                                    <label for="storage-file-search" class="sr-only">Rechercher un fichier</label>
                                    <input id="storage-file-search" v-model="searchQuery" type="search" placeholder="Rechercher un fichier" class="st-input h-9 pl-9" />
                                </div>
                                <SelectMenu v-model="typeFilter" :options="typeOptions" aria-label="Filtrer par type" />
                                <SpacePicker v-model="spaceFilter" :spaces="openedOrg?.spaces ?? []" :extras="[{ value: '__org__', label: 'Hors espaces', icon: 'bi-building' }]" aria-label="Filtrer par espace" />
                                <SelectMenu v-model="sortOrder" :options="SORTS" prefix="Trier" align="right" aria-label="Trier" />
                            </div>

                            <p v-if="countLabel" class="px-5 py-2 text-xs text-(--text2) tabular-nums">{{ countLabel }}</p>
                            <p v-if="loadingFiles && !files.length" class="px-5 py-6 text-sm text-(--text2)">Chargement des fichiers…</p>
                            <p v-else-if="loadFailed && !files.length" class="px-5 py-6 text-sm text-(--text2)">
                                La liste des fichiers n'a pas pu être chargée.
                                <button type="button" class="ml-1 underline underline-offset-2 cursor-pointer" @click="reload">Réessayer</button>
                            </p>
                            <p v-else-if="!shownFiles.length && !hasMore" class="px-5 py-6 text-sm text-(--text2)">
                                {{ filtered ? 'Aucun fichier ne correspond.' : "Aucun fichier dans l'organisation." }}
                                <button v-if="filtered" type="button" class="ml-1 underline underline-offset-2 cursor-pointer" @click="resetFilters">Tout afficher</button>
                            </p>

                            <!-- Hauteur bornée ; la suite se charge à l'approche du bas, sans attente visible. -->
                            <ul v-show="shownFiles.length || hasMore" ref="listEl" class="file-list">
                                <li v-for="file in shownFiles" :key="file.id" class="file-row">
                                    <i class="bi text-lg text-center" :class="[getFileIconFor(file.originalName, file.mimeType).icon, getFileIconFor(file.originalName, file.mimeType).color]" />
                                    <span class="min-w-0">
                                        <span class="flex items-center gap-2 min-w-0"><span class="text-sm font-medium text-(--text) truncate" :title="$pf(file.originalName)">{{ $pf(file.originalName) }}</span><DevId :id="file.id" /></span>
                                        <span class="set-sub">
                                            {{ file.place === 'dm' ? 'Message privé' : getSpaceName(file.workspaceId) }} · {{ formatDate(file.createdAt) }}<template v-if="ownerName(file)"> · {{ ownerName(file) }}</template>
                                        </span>
                                    </span>
                                    <span class="text-sm text-(--text) tabular-nums text-right">{{ bytes(Number(file.size)) }}</span>
                                    <span v-if="deleteLock(file)" class="w-8 h-8 grid place-items-center text-xs text-(--text2)" :title="deleteLock(file)">
                                        <i class="bi bi-lock-fill" /><span class="sr-only">{{ deleteLock(file) }}</span>
                                    </span>
                                    <button v-else type="button" class="del-btn" :aria-label="`Supprimer ${$pf(file.originalName)}`" title="Supprimer ce fichier" @click="fileToDelete = file">
                                        <i class="bi bi-trash" />
                                    </button>
                                </li>
                                <li ref="sentinel" aria-hidden="true" class="h-px" />
                            </ul>
                        </div>
                    </SettingsSection>

                </div>
            </div>
        </main>

        <ConfirmDelete
            :show="!!fileToDelete"
            item-type="le fichier"
            :item-name="fileToDelete?.originalName || ''"
            :message="fileToDelete ? `${$pf(fileToDelete.originalName)} sera supprimé pour tout le monde, là où il est partagé. Cela libère ${bytes(Number(fileToDelete.size))}.` : ''"
            @cancel="fileToDelete = null"
            @confirm="deleteFile"
        />

    </div>
</template>

<script setup lang="ts">
import usePrivacyMask from '@/composables/usePrivacyMask';
import DevId from '@/components/common/DevId.vue';
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { openedOrg, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { useToast } from '@/composables/useToast';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import SpacePicker from '@/components/common/SpacePicker.vue';
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import { getFileIconFor } from '@/assets/utils/getFileIcon';
import useSettingsItem from '@/composables/useSettingsItem';
import type { StoredFile } from '@/types/types';
import SettingsSection from './components/SettingsSection.vue';
import useSpaceColors from '@/composables/useSpaceColors';
import { useSettingsNav } from '@/composables/useSettingsAccess';

/** `place` : où vit le fichier (synco_api 3760139) ; absent d'une API antérieure, la corbeille reste alors proposée. */
type OrgFile = StoredFile & { place?: 'dm' | 'message' | 'file' };

const toast = useToast();
const fmt = (n: number) => n.toLocaleString('fr-FR');
const PAGE_SIZE = 50;
const SPACES_FOLDED = 4;
// Même règle que $p (main.ts), utilisée hors gabarit.
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const $p = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const { pf } = usePrivacyMask();

/** Unités françaises, base 1024 comme le quota. */
const bytes = (n: number) => {
    if (!n || n < 0) return '0 o';
    const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / 1024 ** i).toLocaleString('fr-FR', { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`;
};
const isOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const planSoon = () => toast.show('Le changement de forfait sera bientôt disponible.', 'info');

const formatDate = (d: string | Date) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

// ---------- Utilisation ----------

// totalStorageUsed : renvoyé par l'API avec les stats de l'org, absent du type OrgStats.
const used = computed(() => Number((openedOrg.value?.stats as { totalStorageUsed?: number } | undefined)?.totalStorageUsed ?? 0));
const max = computed(() => Number(openedOrg.value?.maxStorage ?? 0));
const ratio = computed(() => (max.value > 0 ? used.value / max.value : 0));
const full = computed(() => max.value > 0 && used.value >= max.value);

// Par espace, du plus gros au plus petit ; le reste (salons de l'organisation, messages privés) sur une ligne à part.
const spaceSearch = ref('');
const showAllSpaces = ref(false);
const spaceRows = computed(() => {
    const spaces = (openedOrg.value?.spaces ?? []).map(s => ({
        id: s.id, name: s.name, logo: s.logo as string | undefined, used: Number((s as { stats?: { storageUsed?: number } }).stats?.storageUsed ?? 0),
    }));
    const outside = used.value - spaces.reduce((sum, s) => sum + s.used, 0);
    const rows = outside > 0 ? [...spaces, { id: '__org__', name: 'Hors espaces', logo: undefined, used: outside }] : spaces;
    return rows.filter(r => r.used > 0).sort((a, b) => b.used - a.used);
});
const filteredSpaces = computed(() => {
    const q = spaceSearch.value.trim().toLowerCase();
    return q ? spaceRows.value.filter(r => r.name.toLowerCase().includes(q)) : spaceRows.value;
});
const visibleSpaces = computed(() => (showAllSpaces.value || spaceSearch.value.trim() ? filteredSpaces.value : filteredSpaces.value.slice(0, SPACES_FOLDED)));
const hiddenSpaces = computed(() => filteredSpaces.value.length - visibleSpaces.value.length);
const hiddenNames = computed(() => filteredSpaces.value.slice(visibleSpaces.value.length).map(r => r.name).join(', '));
const percent = (n: number) => `${used.value > 0 ? Math.round((n / used.value) * 100) : 0} %`;

// Couleur de chaque espace : celle de son logo (image, comme dans la SpaceBar), sinon un ton du vert de Synco, du plus
// foncé au plus clair dans l'ordre des espaces sans couleur propre. Chaque espace a son segment dans la barre.
const PRIMARY_STEPS = [100, 72, 52, 36, 24];
const spaceColors = useSpaceColors(computed(() => (openedOrg.value?.spaces ?? []).map(s => ({ id: s.id, logo: s.logo as string | null }))));
const colorTable = computed(() => {
    const table: Record<string, string> = {};
    let step = 0;
    for (const row of spaceRows.value) {
        table[row.id] = spaceColors.value[row.id] ?? `color-mix(in srgb, var(--primary) ${PRIMARY_STEPS[step++ % PRIMARY_STEPS.length]}%, transparent)`;
    }
    return table;
});
const colorOf = (id: string) => colorTable.value[id] ?? 'var(--primary)';
const segments = computed(() => {
    const scale = max.value > 0 ? max.value : Math.max(1, used.value);
    return spaceRows.value.map(r => ({ id: r.id, name: r.name, used: r.used, width: Math.min(100, (r.used / scale) * 100), color: colorOf(r.id) }));
});
const barLabel = computed(() => `${bytes(used.value)}${max.value > 0 ? ` utilisés sur ${bytes(max.value)}` : ' utilisés'} : ${segments.value.map(s => `${s.name} ${bytes(s.used)}`).join(', ')}`);

const headline = computed(() => {
    const top = spaceRows.value[0];
    const base = max.value > 0 ? `${bytes(used.value)} utilisés sur ${bytes(max.value)}` : `${bytes(used.value)} utilisés, sans limite de stockage`;
    if (!top || used.value <= 0) return `${base}.`;
    return `${base} ; ${top.name} en prend ${percent(top.used)}.`;
});
const orgOwnerName = computed(() => {
    const id = openedOrg.value?.ownerId;
    const name = openedOrg.value?.members?.find(m => m.userId === id)?.user?.name;
    return name ? $p(name) : 'le propriétaire';
});

// Navigation : un espace mène à ses fichiers, l'alerte aux plus gros.
const { canSeeRoute } = useSettingsNav(computed(() => openedOrg.value?.id));
const filesSection = ref<{ $el: HTMLElement } | null>(null);
const scrollToFiles = () => { void nextTick(() => filesSection.value?.$el?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };
const showSpace = (id: string) => { spaceFilter.value = id; scrollToFiles(); };
const showBiggest = () => { sortOrder.value = 'size-desc'; scrollToFiles(); };

// ---------- Fichiers ----------

const files = ref<OrgFile[]>([]);
const loadingFiles = ref(true);
const loadFailed = ref(false);
/** API antérieure à synco_api 7f2b228 : toute la liste d'un coup, filtrée et paginée ici. */
const legacy = ref(false);
const next = ref<string | null>(null);
const total = ref<number | null>(null);

const searchQuery = ref('');
const typeFilter = ref('all');
const spaceFilter = ref<string | null>(null);
// Les plus gros d'abord : la page sert à libérer de la place.
const sortOrder = ref<'date' | 'size-desc' | 'size-asc'>('size-desc');

let generation = 0;
const fetchPage = async (cursor?: string) => {
    const orgId = openedOrg.value?.id;
    if (!orgId) return;
    const mine = ++generation;
    loadingFiles.value = true;
    loadFailed.value = false;
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), sort: sortOrder.value });
    if (cursor) params.set('cursor', cursor);
    if (typeFilter.value !== 'all') params.set('type', typeFilter.value);
    if (spaceFilter.value) params.set('space', spaceFilter.value);
    if (searchQuery.value.trim()) params.set('q', searchQuery.value.trim());
    try {
        const res = await sfetch(`/api/orgs/${orgId}/files?${params}`);
        if (mine !== generation) return;
        if (!res.ok) { loadFailed.value = true; return; }
        const body = await res.json() as OrgFile[] | { items: OrgFile[]; next: string | null; total: number | null };
        if (Array.isArray(body)) {
            legacy.value = true;
            files.value = body;
            next.value = null;
        } else {
            legacy.value = false;
            files.value = cursor ? [...files.value, ...body.items] : body.items;
            next.value = body.next;
            if (!cursor) total.value = body.total;
        }
    } catch {
        if (mine === generation) loadFailed.value = true;
    } finally {
        if (mine === generation) loadingFiles.value = false;
    }
    // Une page trop courte (recherche, petits écrans) ne remplit pas le cadre : on enchaîne.
    void nextTick(maybeLoadMore);
};
const reload = () => { next.value = null; legacyShown.value = PAGE_SIZE; listEl.value?.scrollTo({ top: 0 }); return fetchPage(); };

let queryTimer: ReturnType<typeof setTimeout> | undefined;
watch([typeFilter, spaceFilter, sortOrder], () => { if (legacy.value) legacyShown.value = PAGE_SIZE; else void reload(); });
watch(searchQuery, () => {
    if (legacy.value) { legacyShown.value = PAGE_SIZE; return; }
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => { void reload(); }, 300);
});

const FILE_TYPES = [
    { value: 'image', label: 'Images' },
    { value: 'video', label: 'Vidéos' },
    { value: 'audio', label: 'Audio' },
    { value: 'pdf', label: 'PDF' },
    { value: 'archive', label: 'Archives' },
    { value: 'text', label: 'Texte' },
    { value: 'other', label: 'Autres' },
];
const typeOptions = [{ value: 'all', label: 'Tous les types' }, ...FILE_TYPES.map(t => ({ value: t.value, label: t.label }))];
const SORTS: Array<{ value: 'date' | 'size-desc' | 'size-asc'; label: string }> = [
    { value: 'date', label: 'Plus récents' },
    { value: 'size-desc', label: 'Plus gros' },
    { value: 'size-asc', label: 'Plus petits' },
];

/** Même classement que typeWhere (synco_api orgFiles.ts). */
const getFileType = (mime: string) => {
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime.includes('pdf')) return 'pdf';
    if (mime.includes('zip') || mime.includes('rar') || mime.includes('tar')) return 'archive';
    if (mime.startsWith('text/') || mime.includes('json') || mime.includes('xml')) return 'text';
    return 'other';
};

const filtered = computed(() => typeFilter.value !== 'all' || !!spaceFilter.value || !!searchQuery.value.trim());
const resetFilters = () => { typeFilter.value = 'all'; spaceFilter.value = null; searchQuery.value = ''; };

// Repli (ancienne API) : filtres, tri et pagination ici.
const legacyShown = ref(PAGE_SIZE);
const legacyFiltered = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    const result = files.value.filter(f => {
        if (q && !f.originalName.toLowerCase().includes(q)) return false;
        if (typeFilter.value !== 'all' && getFileType(f.mimeType) !== typeFilter.value) return false;
        if (spaceFilter.value === '__org__') return !f.workspaceId;
        if (spaceFilter.value) return f.workspaceId === spaceFilter.value;
        return true;
    });
    if (sortOrder.value === 'size-asc') return [...result].sort((a, b) => Number(a.size) - Number(b.size));
    if (sortOrder.value === 'size-desc') return [...result].sort((a, b) => Number(b.size) - Number(a.size));
    return result;
});
const shownFiles = computed(() => (legacy.value ? legacyFiltered.value.slice(0, legacyShown.value) : files.value));
const hasMore = computed(() => (legacy.value ? legacyShown.value < legacyFiltered.value.length : !!next.value));
const countLabel = computed(() => {
    if (loadFailed.value && !files.value.length) return '';
    if (legacy.value) return filtered.value ? `${fmt(legacyFiltered.value.length)} sur ${fmt(files.value.length)}` : fmt(files.value.length);
    if (total.value !== null) return fmt(total.value);
    return '';
});

// ---------- Défilement progressif ----------

const listEl = ref<HTMLElement | null>(null);
const sentinel = ref<HTMLElement | null>(null);
const maybeLoadMore = () => {
    const box = listEl.value, end = sentinel.value;
    if (!box || !end || !hasMore.value) return;
    if (end.offsetTop - box.scrollTop > box.clientHeight + 300) return;
    if (legacy.value) legacyShown.value += PAGE_SIZE;
    else if (!loadingFiles.value && next.value) void fetchPage(next.value);
};
let observer: IntersectionObserver | null = null;
onMounted(() => {
    if (openedOrg.value) void fetchPage();
    observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) maybeLoadMore(); }, { root: listEl.value, rootMargin: '0px 0px 300px 0px' });
    if (sentinel.value) observer.observe(sentinel.value);
});
onBeforeUnmount(() => { observer?.disconnect(); clearTimeout(queryTimer); });
watch(legacyShown, () => { void nextTick(maybeLoadMore); });

const getSpaceName = (spaceId?: string | null) => {
    if (!spaceId) return 'Hors espaces';
    return openedOrg.value?.spaces?.find(s => s.id === spaceId)?.name || 'Espace supprimé';
};
const ownerName = (f: OrgFile) => {
    if (f.ownerId === user.value?.id) return 'vous';
    const name = openedOrg.value?.members?.find(m => m.userId === f.ownerId)?.user?.name;
    return name ? $p(name) : '';
};
/** Une pièce jointe de message privé ne se supprime que par son auteur (canAccessStoredFile dans l'API). */
const deleteLock = (f: OrgFile) => (f.place === 'dm' && f.ownerId !== user.value?.id ? 'Pièce jointe d\'un message privé : seul son auteur peut la supprimer' : '');

// ---------- Suppression ----------

const fileToDelete = ref<OrgFile | null>(null);
const deleteFile = async () => {
    const file = fileToDelete.value;
    fileToDelete.value = null;
    if (!file) return;
    try {
        const res = await sfetch(`/api/cdn/${file.id}`, { method: 'DELETE' });
        if (res.ok) {
            toast.show(`${pf(file.originalName)} supprimé.`, 'success');
            files.value = files.value.filter(f => f.id !== file.id);
            if (total.value !== null) total.value -= 1;
            const stats = openedOrg.value?.stats as { totalStorageUsed?: number } | undefined;
            if (stats?.totalStorageUsed !== undefined) stats.totalStorageUsed = Number(stats.totalStorageUsed) - Number(file.size);
        } else if (res.status === 403) {
            toast.show("Vous n'avez pas accès à l'endroit où se trouve ce fichier : il n'a pas été supprimé.", 'error', 6000);
        } else {
            toast.show("Le fichier n'a pas pu être supprimé.", 'error');
        }
    } catch {
        toast.show('Erreur de connexion.', 'error');
    }
};
</script>

<style scoped>
.st-fig { font-size: 1.875rem; font-weight: 400; color: var(--text); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; line-height: 1.2; }
.st-fig small { margin-left: 0.375rem; font-size: 0.875rem; color: var(--text2); letter-spacing: 0; }
.st-lock { cursor: default; color: var(--text2); }
.st-bar { display: flex; gap: 2px; height: 0.75rem; margin-top: 0.875rem; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--primary) 12%, transparent); }
.st-bar > span { display: block; height: 100%; min-width: 2px; }
.st-swatch { flex: none; width: 0.5rem; height: 0.5rem; border-radius: 2px; }
.st-space { width: 100%; display: grid; grid-template-columns: 1.75rem minmax(0, 1fr) auto 3.5rem 1rem; align-items: center; gap: 0.75rem; min-height: 2.75rem; padding: 0.375rem 1.25rem; text-align: left; cursor: pointer; transition: background-color 150ms; }
.st-space:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
.st-input { width: 100%; height: 2rem; padding-right: 0.75rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; color: var(--text); outline: none; }
.st-input:focus { border-color: var(--primary); }
.st-input::placeholder { color: var(--text2); }
.file-list { max-height: 30rem; overflow-y: auto; overscroll-behavior: contain; }
.file-row { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto 2rem; align-items: center; gap: 0.875rem; min-height: 3.75rem; padding: 0.5rem 1rem 0.5rem 1.25rem; border-top: 1px solid var(--border-color); }
.del-btn { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); cursor: pointer; transition: color 150ms, background-color 150ms; }
.del-btn:hover { color: #ef4444; background: rgb(239 68 68 / 0.1); }
</style>
