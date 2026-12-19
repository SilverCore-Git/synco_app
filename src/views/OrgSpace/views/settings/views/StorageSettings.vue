<template>
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-3xl space-y-6">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Stockage</h1>
                    <p class="mt-2 text-sm text-(--text2)">La place prise par les fichiers de {{ openedOrg?.name || "l'organisation" }}, et où elle part.</p>
                </div>

                <!-- ============ Utilisation, puis répartition par espace ============ -->
                <section data-setting="storage-usage" class="st-card">
                    <div class="px-5 py-4 space-y-2.5">
                        <div class="flex items-baseline justify-between gap-4 text-sm">
                            <p class="text-(--text2)">
                                <span class="text-xl font-bold text-(--text) tabular-nums">{{ bytes(used) }}</span>
                                <template v-if="max > 0"> utilisés sur {{ bytes(max) }}</template>
                                <template v-else> utilisés</template>
                            </p>
                            <p v-if="max > 0" class="tabular-nums" :class="full ? 'text-red-500 font-medium' : 'text-(--text2)'">
                                {{ full ? 'Plein' : `${bytes(Math.max(0, max - used))} libres` }}
                            </p>
                        </div>
                        <div v-if="max > 0" class="h-2 rounded-full bg-(--text)/10 overflow-hidden" role="img" :aria-label="`${bytes(used)} utilisés sur ${bytes(max)}`">
                            <span class="block h-full" :class="ratio >= 0.9 ? 'bg-red-500' : 'bg-(--primary)'" :style="{ width: `${Math.min(100, ratio * 100)}%` }" />
                        </div>
                    </div>

                    <!-- Forfait : boutons en place, sans facturation ni route d'API pour l'instant (comme l'ajout de module). -->
                    <div data-setting="storage-plan" class="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-(--border-color)">
                        <p class="text-[13px] text-(--text2)">
                            <template v-if="max > 0">Forfait de <b class="font-semibold text-(--text)">{{ bytes(max) }}</b></template>
                            <template v-else>Forfait sans limite de stockage</template>
                        </p>
                        <div v-if="isOwner" class="flex flex-wrap gap-2">
                            <button type="button" class="plan-btn" title="Bientôt disponible" @click="planSoon('L\'ajout d\'espace')"><i class="bi bi-plus-lg" />Plus d'espace</button>
                            <button type="button" class="plan-btn" title="Bientôt disponible" @click="planSoon('La réduction d\'espace')"><i class="bi bi-dash-lg" />Moins d'espace</button>
                            <button type="button" class="plan-btn" title="Bientôt disponible" @click="planSoon('Le changement de forfait')"><i class="bi bi-arrow-left-right" />Changer de forfait</button>
                        </div>
                        <span v-else class="plan-lock" title="Seul le propriétaire peut changer le forfait"><i class="bi bi-lock-fill" />Réservé au propriétaire</span>
                    </div>

                    <div data-setting="storage-spaces" class="border-t border-(--border-color)">
                        <div class="flex items-center justify-between gap-3 px-5 pt-3.5 pb-1">
                            <h2 class="text-xs font-semibold text-(--text2)">Par espace</h2>
                            <div v-if="spaceRows.length > SPACES_FOLDED" class="relative w-48">
                                <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-(--text2) text-[11px]" />
                                <label for="storage-space-search" class="sr-only">Rechercher un espace</label>
                                <input id="storage-space-search" v-model="spaceSearch" type="search" placeholder="Rechercher un espace"
                                    class="w-full h-7 bg-(--bg) border border-(--border-color) rounded-lg pl-7 pr-2 text-xs text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)" />
                            </div>
                        </div>
                        <ul class="px-5 pb-3">
                            <li v-for="row in visibleSpaces" :key="row.id" class="space-row">
                                <span class="space-logo">
                                    <img v-if="row.logo?.includes('data:')" :src="row.logo" alt="" class="w-full h-full object-cover" />
                                    <i v-else-if="row.logo" class="bi" :class="row.logo" />
                                    <i v-else-if="row.id === '__org__'" class="bi bi-building" />
                                    <span v-else class="text-[10px] font-bold">{{ row.name.substring(0, 2).toUpperCase() }}</span>
                                </span>
                                <span class="flex-1 min-w-0">
                                    <span class="flex items-baseline justify-between gap-3">
                                        <span class="text-[13px] font-medium text-(--text) truncate">{{ row.name }}</span>
                                        <span class="text-xs text-(--text2) tabular-nums shrink-0">{{ bytes(row.used) }}</span>
                                    </span>
                                    <span class="mt-1.5 block h-[3px] rounded-full bg-(--text)/8 overflow-hidden">
                                        <span class="block h-full bg-(--primary)/70" :style="{ width: `${share(row.used)}%` }" />
                                    </span>
                                </span>
                            </li>
                            <li v-if="!filteredSpaces.length" class="py-3 text-[13px] text-(--text2)">
                                {{ spaceSearch ? 'Aucun espace ne correspond.' : "Aucun espace n'utilise de stockage." }}
                            </li>
                        </ul>
                        <button v-if="hiddenSpaces > 0" type="button" class="w-full px-5 py-2.5 border-t border-(--border-color) text-left text-[13px] text-(--text2) hover:text-(--text) cursor-pointer" @click="showAllSpaces = true">
                            Afficher les {{ hiddenSpaces }} autres espaces
                        </button>
                    </div>
                </section>

                <!-- ============ Fichiers ============ -->
                <section data-setting="storage-files" class="st-card">
                    <header class="st-head">
                        Fichiers
                        <span class="text-xs font-normal text-(--text2) tabular-nums">{{ countLabel }}</span>
                    </header>

                    <div class="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-(--border-color)">
                        <div class="relative flex-1 basis-52">
                            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" />
                            <label for="storage-file-search" class="sr-only">Rechercher un fichier</label>
                            <input id="storage-file-search" v-model="searchQuery" type="search" placeholder="Rechercher un fichier"
                                class="w-full h-9 bg-(--bg) border border-(--border-color) rounded-xl pl-9 pr-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)" />
                        </div>
                        <SelectMenu v-model="typeFilter" :options="typeOptions" aria-label="Filtrer par type" />
                        <SelectMenu v-model="spaceFilter" :options="spaceOptions" aria-label="Filtrer par espace" />
                        <SelectMenu v-model="sortOrder" :options="SORTS" align="right" aria-label="Trier" />
                    </div>

                    <p v-if="loadingFiles && !files.length" class="px-5 py-8 text-center text-sm text-(--text2)">Chargement des fichiers…</p>
                    <p v-else-if="loadFailed && !files.length" class="px-5 py-8 text-center text-sm text-(--text2)">
                        La liste des fichiers n'a pas pu être chargée.
                        <button type="button" class="ml-1 underline underline-offset-2 cursor-pointer" @click="reload">Réessayer</button>
                    </p>
                    <p v-else-if="!shownFiles.length && !hasMore" class="px-5 py-8 text-center text-sm text-(--text2)">
                        {{ filtered ? 'Aucun fichier ne correspond.' : "Aucun fichier dans l'organisation." }}
                        <button v-if="filtered" type="button" class="ml-1 underline underline-offset-2 cursor-pointer" @click="resetFilters">Tout afficher</button>
                    </p>

                    <!-- Hauteur bornée ; la suite se charge à l'approche du bas, sans attente visible. -->
                    <ul v-show="shownFiles.length || hasMore" ref="listEl" class="file-list">
                        <li v-for="file in shownFiles" :key="file.id" class="file-row">
                            <span class="w-9 h-9 rounded-[10px] bg-(--bg) border border-(--border-color) flex items-center justify-center text-(--text2) shrink-0">
                                <i class="bi" :class="getFileIcon(file.mimeType)" />
                            </span>
                            <span class="flex-1 min-w-0">
                                <span class="block text-sm font-medium text-(--text) truncate" :title="file.originalName">{{ file.originalName }}</span>
                                <span class="block mt-0.5 text-xs text-(--text2) truncate">
                                    {{ getSpaceName(file.workspaceId) }} · {{ formatDate(file.createdAt) }}<template v-if="ownerName(file)"> · {{ ownerName(file) }}</template>
                                </span>
                            </span>
                            <span class="text-[13px] text-(--text) tabular-nums shrink-0">{{ bytes(Number(file.size)) }}</span>
                            <span class="w-8 shrink-0 flex justify-end">
                                <span v-if="deleteLock(file)" class="w-8 h-8 grid place-items-center text-xs text-(--text2) opacity-70" :title="deleteLock(file)">
                                    <i class="bi bi-lock-fill" /><span class="sr-only">{{ deleteLock(file) }}</span>
                                </span>
                                <button v-else type="button" class="del-btn" :aria-label="`Supprimer ${file.originalName}`" title="Supprimer ce fichier" @click="fileToDelete = file">
                                    <i class="bi bi-trash" />
                                </button>
                            </span>
                        </li>
                        <li ref="sentinel" aria-hidden="true" class="h-px" />
                    </ul>
                </section>

            </div>
        </main>

        <ConfirmDelete
            :show="!!fileToDelete"
            item-type="le fichier"
            :item-name="fileToDelete?.originalName || ''"
            :message="fileToDelete ? `${fileToDelete.originalName} sera supprimé pour tout le monde, là où il est partagé. Cela libère ${bytes(Number(fileToDelete.size))}.` : ''"
            @cancel="fileToDelete = null"
            @confirm="deleteFile"
        />

    </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import { openedOrg, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { useToast } from '@/composables/useToast';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import useSettingsItem from '@/composables/useSettingsItem';
import type { StoredFile } from '@/types/types';

/** `place` : où vit le fichier (synco_api 3760139) ; absent d'une API antérieure, la corbeille reste alors proposée. */
type OrgFile = StoredFile & { place?: 'dm' | 'message' | 'file' };

const toast = useToast();
const fmt = (n: number) => n.toLocaleString('fr-FR');
const PAGE_SIZE = 50;
const SPACES_FOLDED = 5;
// Même règle que $p (main.ts), utilisée hors gabarit.
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const $p = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);

/** Unités françaises, base 1024 comme le quota. */
const bytes = (n: number) => {
    if (!n || n < 0) return '0 o';
    const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / 1024 ** i).toLocaleString('fr-FR', { maximumFractionDigits: i ? 1 : 0 })} ${units[i]}`;
};
const isOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const planSoon = (what: string) => toast.show(`${what} sera bientôt disponible.`, 'info');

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
const biggestSpace = computed(() => Math.max(1, ...spaceRows.value.map(r => r.used)));
const share = (n: number) => Math.round((n / biggestSpace.value) * 100);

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
const spaceFilter = ref('all');
const sortOrder = ref<'date' | 'size-desc' | 'size-asc'>('date');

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
    if (spaceFilter.value !== 'all') params.set('space', spaceFilter.value);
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
    { value: 'image', label: 'Images', icon: 'bi-file-image' },
    { value: 'video', label: 'Vidéos', icon: 'bi-file-play' },
    { value: 'audio', label: 'Audio', icon: 'bi-file-music' },
    { value: 'pdf', label: 'PDF', icon: 'bi-file-pdf' },
    { value: 'archive', label: 'Archives', icon: 'bi-file-zip' },
    { value: 'text', label: 'Texte', icon: 'bi-file-text' },
    { value: 'other', label: 'Autres', icon: 'bi-file-earmark' },
];
const typeOptions = [{ value: 'all', label: 'Tous les types' }, ...FILE_TYPES.map(t => ({ value: t.value, label: t.label }))];
const spaceOptions = computed(() => [
    { value: 'all', label: 'Tous les espaces' },
    { value: '__org__', label: 'Hors espaces' },
    ...(openedOrg.value?.spaces ?? []).map(sp => ({ value: sp.id, label: sp.name })),
]);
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
const getFileIcon = (mime: string) => FILE_TYPES.find(t => t.value === getFileType(mime))?.icon ?? 'bi-file-earmark';

const filtered = computed(() => typeFilter.value !== 'all' || spaceFilter.value !== 'all' || !!searchQuery.value.trim());
const resetFilters = () => { typeFilter.value = 'all'; spaceFilter.value = 'all'; searchQuery.value = ''; };

// Repli (ancienne API) : filtres, tri et pagination ici.
const legacyShown = ref(PAGE_SIZE);
const legacyFiltered = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    const result = files.value.filter(f => {
        if (q && !f.originalName.toLowerCase().includes(q)) return false;
        if (typeFilter.value !== 'all' && getFileType(f.mimeType) !== typeFilter.value) return false;
        if (spaceFilter.value === '__org__') return !f.workspaceId;
        if (spaceFilter.value !== 'all') return f.workspaceId === spaceFilter.value;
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
            toast.show(`${file.originalName} supprimé.`, 'success');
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
/* Même surface que les autres cartes des paramètres (dash-card de l'accueil). */
.st-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); }
.st-head { min-height: 3rem; padding: 0 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; border-bottom: 1px solid var(--border-color); font-size: 0.875rem; font-weight: 600; }
.space-row { display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 0; }
.space-logo { width: 1.75rem; height: 1.75rem; border-radius: 0.5rem; display: grid; place-items: center; overflow: hidden; flex-shrink: 0; font-size: 0.8125rem; background: color-mix(in srgb, var(--primary) 10%, transparent); color: var(--primary); }
.file-list { max-height: 30rem; overflow-y: auto; overscroll-behavior: contain; }
.plan-btn { display: inline-flex; align-items: center; gap: 0.375rem; height: 2rem; padding: 0 0.75rem; border-radius: 0.625rem; border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); font-size: 0.8125rem; font-weight: 500; color: var(--text); cursor: pointer; }
.plan-btn:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.plan-lock { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.625rem; padding: 0 0.625rem; border-radius: 999px; font-size: 0.75rem; font-weight: 500; color: var(--text2); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); }
.file-row { display: flex; align-items: center; gap: 0.875rem; min-height: 3.75rem; padding: 0.625rem 1.25rem; }
.file-row + .file-row { border-top: 1px solid var(--border-color); }
.del-btn { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); cursor: pointer; transition: color 150ms, background-color 150ms; }
.del-btn:hover { color: #ef4444; background: rgb(239 68 68 / 0.1); }
</style>
