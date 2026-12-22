<template>
    <div class="stats-root flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="mx-auto max-w-5xl flex flex-col gap-4">

                <!-- La question de la page, et sa réponse chiffrée quand les données sont là. -->
                <div>
                    <h1 class="text-2xl font-bold text-(--text)">{{ title }}</h1>
                    <p class="mt-2 text-sm text-(--text2) min-h-5">
                        <slot v-if="data" name="subtitle" :data="data" />
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <div class="sp-seg" role="group" aria-label="Période">
                        <button
                            v-for="r in RANGES" :key="r.key" type="button"
                            :class="{ 'sp-seg-on': range === r.key }" :aria-pressed="range === r.key"
                            @click="setQuery({ range: r.key === DEFAULT_RANGE ? undefined : r.key })"
                        >{{ r.label }}</button>
                    </div>
                    <SpacePicker
                        v-if="!orgOnly && (scopes?.spaces.length ?? 0) > 0"
                        :model-value="scope === 'org' ? null : scope"
                        :spaces="scopes?.spaces ?? []"
                        all-label="Toute l’organisation"
                        aria-label="Portée"
                        @update:model-value="pickScope"
                    />
                    <TaskUserFilter
                        v-if="memberFilter && data?.canSeeMembers !== false"
                        :model-value="memberId"
                        :members="scopeMembers"
                        :current-user-id="user?.id || null"
                        :me="user"
                        all-label="Tous les membres"
                        mine-label="Moi"
                        @update:model-value="v => setQuery({ member: v ?? undefined })"
                    />
                    <span class="flex-1" />
                    <span v-if="periodLabel" class="text-xs text-(--text2) tabular-nums hidden sm:inline">{{ periodLabel }}</span>
                    <DropDown v-if="data" align="right" content-iner-t-w="min-w-[240px]">
                        <template #trigger>
                            <button type="button" class="default sp-export" :class="{ loader: exporting }" :disabled="exporting">
                                <i class="bi bi-download" /><span class="hidden sm:inline">Exporter</span>
                            </button>
                        </template>
                        <template #content>
                            <button v-for="f in FORMATS" :key="f.key" type="button" class="dropdown-item-style !items-start gap-2.5" @click="runExport(f.key)">
                                <i class="bi mt-0.5" :class="f.icon" />
                                <span class="flex flex-col text-left"><span class="font-medium">{{ f.label }}</span><span class="text-xs text-(--text2)">{{ f.hint }}</span></span>
                            </button>
                        </template>
                    </DropDown>
                </div>

                <p v-if="blocked" class="sp-state"><i class="bi bi-lock" />{{ blocked }}</p>
                <p v-else-if="error" class="sp-state">
                    {{ error }} <button type="button" class="underline underline-offset-2 cursor-pointer" @click="load">Réessayer</button>
                </p>
                <div v-else-if="!data" class="flex flex-col gap-4" aria-busy="true">
                    <div class="h-28 rounded-2xl bg-(--bg2) border border-(--border-color)" />
                    <div class="h-72 rounded-2xl bg-(--bg2) border border-(--border-color)" />
                </div>
                <div v-else class="flex flex-col gap-4 transition-opacity" :class="{ 'opacity-60': loading }">
                    <slot :data="data" :scope="scope" :params="params" />
                    <p v-if="data.truncated" class="text-xs text-(--text2)"><i class="bi bi-info-circle mr-1.5" />Période très chargée : les chiffres portent sur les 300 000 premières lignes.</p>
                </div>
            </div>
        </main>
    </div>
</template>

<script setup lang="ts" generic="T extends { period: StatsPeriodInfo; canSeeMembers?: boolean; truncated?: boolean }">
import { computed, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router';
import sfetch from '@/assets/utils/sfetch';
import { openedOrg, user } from '@/assets/var';
import { useSettingsAccess } from '@/composables/useSettingsAccess';
import { useToast } from '@/composables/useToast';
import DropDown from '@/components/DropDown.vue';
import SpacePicker from '@/components/common/SpacePicker.vue';
import TaskUserFilter from '../../../../components/TaskUserFilter.vue';
import { exportTables, type ExportFormat, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { StatsPeriodInfo } from '../../../../components/SpaceStats/statsTypes';
import type { OrgMember } from '@/types/types';
import '../../../../components/SpaceStats/stats.css';

const props = defineProps<{
    title: string;
    /** Route d'API sous /api/orgs/:orgId/stats/. */
    endpoint: string;
    /** Synco AI, tableaux blancs : pas de portée espace. */
    orgOnly?: boolean;
    memberFilter?: boolean;
    /** Tableaux de l'export Excel / CSV. */
    tables: (data: T, filters: string[]) => StatsTable[];
}>();

defineSlots<{
    subtitle(p: { data: T }): unknown;
    /** `params` : la requête de la page (période, portée, membre), pour une page qui lit d'autres statistiques. */
    default(p: { data: T; scope: string; params: string }): unknown;
}>();

type RangeKey = '7d' | '30d' | '90d' | '12m';
const DEFAULT_RANGE: RangeKey = '30d';
const RANGES: Array<{ key: RangeKey; label: string; days: number }> = [
    { key: '7d', label: '7 j', days: 7 },
    { key: '30d', label: '30 j', days: 30 },
    { key: '90d', label: '90 j', days: 90 },
    { key: '12m', label: '12 mois', days: 365 },
];
const FORMATS: Array<{ key: ExportFormat; label: string; hint: string; icon: string }> = [
    { key: 'xlsx', label: 'Excel (.xlsx)', hint: 'Une feuille par tableau', icon: 'bi-file-earmark-spreadsheet' },
    { key: 'csv', label: 'CSV (.zip)', hint: 'Un fichier par tableau', icon: 'bi-filetype-csv' },
    { key: 'json', label: 'JSON', hint: 'Données brutes', icon: 'bi-filetype-json' },
];

const route = useRoute();
const router = useRouter();
const toast = useToast();
const orgId = computed(() => String(route.params.orgId));
const { statsScopes: scopes, refreshStatsScopes } = useSettingsAccess(computed(() => openedOrg.value?.id));
refreshStatsScopes();

// ---------- État dans l'adresse (lien partageable) ----------

const range = computed<RangeKey>(() => RANGES.find(r => r.key === route.query.range)?.key ?? DEFAULT_RANGE);
const memberId = computed(() => (typeof route.query.member === 'string' ? route.query.member : null));
const scope = computed<string>(() => {
    const wanted = typeof route.query.scope === 'string' ? route.query.scope : 'org';
    if (props.orgOnly) return 'org';
    if (wanted !== 'org' && scopes.value?.spaces.some(s => s.id === wanted)) return wanted;
    if (scopes.value?.org) return 'org';
    return scopes.value?.spaces[0]?.id ?? 'org';
});
const setQuery = (patch: Record<string, string | undefined>) => {
    const query: LocationQueryRaw = { ...route.query, ...patch };
    for (const k of Object.keys(query)) if (query[k] === undefined) delete query[k];
    void router.replace({ query });
};
/** « Toute l'organisation » n'est proposée qu'avec ORG_STATS : sans, on reste sur un espace. */
const pickScope = (id: string | null) => {
    if (!id && !scopes.value?.org) return;
    setQuery({ scope: id ?? undefined, member: undefined });
};

const scopeMembers = computed<OrgMember[]>(() => {
    const members = openedOrg.value?.members ?? [];
    if (scope.value === 'org') return members;
    const space = openedOrg.value?.spaces?.find(s => s.id === scope.value);
    return space ? members.filter(m => space.membersId.includes(m.userId) || m.userId === space.ownerId) : [];
});
const scopeLabel = computed(() => (scope.value === 'org'
    ? `${openedOrg.value?.name ?? 'Organisation'} (toute l’organisation)`
    : scopes.value?.spaces.find(s => s.id === scope.value)?.name ?? 'Espace'));

const blocked = computed(() => {
    if (!scopes.value) return null;
    if (props.orgOnly && !scopes.value.org) return 'Ces statistiques couvrent toute l’organisation : elles demandent la permission de voir ses statistiques.';
    if (!scopes.value.org && !scopes.value.spaces.length) return 'Vous n’avez accès aux statistiques d’aucun espace ni de l’organisation.';
    return null;
});

// ---------- Chargement ----------

const data = shallowRef<T | null>(null);
const loading = ref(false);
const params = ref('');
const error = ref<string | null>(null);
let requestId = 0;

async function load() {
    if (!scopes.value || blocked.value) return;
    const id = ++requestId;
    loading.value = true;
    error.value = null;
    const days = RANGES.find(r => r.key === range.value)!.days;
    const to = new Date();
    const query = new URLSearchParams({
        from: new Date(to.getTime() - days * 86_400_000).toISOString(),
        to: to.toISOString(),
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (scope.value !== 'org') query.set('space', scope.value);
    if (props.memberFilter && memberId.value) query.set('members', memberId.value);
    try {
        const res = await sfetch(`/api/orgs/${orgId.value}/stats/${props.endpoint}?${query}`);
        const body = await res.json().catch(() => null);
        if (id !== requestId) return;
        if (!res.ok) {
            // Serveur antérieur à ces statistiques (synco_api d0d6d30) : la route n'existe pas.
            error.value = res.status === 404 ? 'Ces statistiques demandent une mise à jour du serveur.' : body?.error ?? 'Impossible de charger les statistiques.';
            return;
        }
        data.value = body as T;
        params.value = query.toString();
    } catch {
        if (id === requestId) error.value = 'Impossible de charger les statistiques.';
    } finally {
        if (id === requestId) loading.value = false;
    }
}

watch(
    () => [scopes.value, scope.value, range.value, memberId.value, props.endpoint] as const,
    (now, before) => {
        // Autre portée : les chiffres de l'ancienne ne restent pas affichés.
        if (before && now[1] !== before[1]) data.value = null;
        void load();
    },
    { immediate: true },
);

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const periodLabel = computed(() => (data.value ? `${fmtDate(data.value.period.from)} – ${fmtDate(data.value.period.to)}` : ''));

// ---------- Export ----------

const exporting = ref(false);
async function runExport(format: ExportFormat) {
    if (!data.value || exporting.value) return;
    exporting.value = true;
    try {
        const member = memberId.value ? scopeMembers.value.find(m => m.userId === memberId.value)?.user?.name ?? memberId.value : null;
        const filters = [`Période : ${periodLabel.value}`, ...(member ? [`Membre : ${member}`] : [])];
        const day = new Date().toISOString().slice(0, 10);
        await exportTables(format, format === 'json' ? [] : props.tables(data.value, filters), data.value, {
            kind: props.endpoint,
            scopeLabel: scopeLabel.value,
            filters,
            fileBase: `statistiques ${props.title} ${scope.value === 'org' ? openedOrg.value?.name ?? '' : scopeLabel.value} ${day}`,
        });
    } catch (err) {
        console.error('[StatsPage] export', err);
        toast.show('L’export a échoué.', 'error');
    } finally {
        exporting.value = false;
    }
}

defineExpose({ scopeLabel });
</script>

<style scoped>
/* La série principale de chaque graphique prend le vert de Synco (accent ladder) ; le reste de la palette est inchangé. */
.stats-root { --viz-1: var(--primary); --viz-9: color-mix(in srgb, var(--text) 18%, transparent); --viz-10: rgba(var(--primary-rgb), 0.7); --viz-11: rgba(var(--primary-rgb), 0.45); --viz-12: rgba(var(--primary-rgb), 0.25); --viz-heat-rgb: var(--primary-rgb); --viz-heat-0: rgba(var(--primary-rgb), 0.06); }
.sp-seg { display: inline-flex; padding: 0.1875rem; gap: 0.125rem; border-radius: 0.75rem; background: color-mix(in srgb, var(--text) 5%, transparent); }
.sp-seg button { height: 1.875rem; padding: 0 0.75rem; border-radius: 0.5625rem; font-size: 0.8125rem; font-weight: 500; color: var(--text2); cursor: pointer; white-space: nowrap; }
.sp-seg button:hover { color: var(--text); }
.sp-seg .sp-seg-on { background: var(--bg); color: var(--text); }
.sp-export { gap: 0.5rem; height: 2.25rem; padding: 0 0.875rem; border-radius: 0.75rem; font-size: 0.8125rem; }
.sp-state { display: flex; align-items: center; gap: 0.5rem; padding: 2.5rem 1.25rem; justify-content: center; text-align: center; font-size: 0.875rem; color: var(--text2); border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
</style>
