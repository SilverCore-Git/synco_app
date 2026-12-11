<template>
    <div class="space-y-6">
        <div class="flex flex-wrap items-start gap-x-8 gap-y-4">
            <div class="w-full sm:w-72">
                <span :class="UI.label">Organisation</span>
                <OrgPicker v-model="org" empty-label="Toutes les organisations" label="Organisation" @update:modelValue="reload" />
            </div>
            <div v-if="overview.data.value" class="flex gap-8 sm:pt-6">
                <div><p class="text-2xl font-black tabular-nums">{{ formatBytes(overview.data.value.totals.fileBytes) }}</p><p :class="UI.muted">Fichiers (CDN)</p></div>
                <div><p class="text-2xl font-black tabular-nums">≈ {{ formatBytes(overview.data.value.totals.estimatedBytes) }}</p><p :class="UI.muted">Bases de données (estimation)</p></div>
            </div>
            <div class="min-w-[18rem] flex-1"><StudyControl :last-study="overview.data.value?.study ?? null" @finished="reload" /></div>
        </div>

        <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <PrivacyPanel class="self-start" icon="bi-database" :title="`Types de données${overview.data.value ? ` (${rows.length}${rows.length !== overview.data.value.items.length ? ` sur ${overview.data.value.items.length}` : ''})` : ''}`">
                <template #action>
                    <div class="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <input v-model="text" :class="UI.input + ' sm:!w-48'" placeholder="Rechercher un type" aria-label="Rechercher un type de donnée" />
                        <select v-model="theme" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par thème">
                            <option value="">Tous les thèmes</option>
                            <option v-for="(label, id) in themes" :key="id" :value="id">{{ label }}</option>
                        </select>
                        <select v-model="personal" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par donnée personnelle">
                            <option value="">Perso : tout</option><option value="direct">Directe</option><option value="pseudonymous">Pseudonyme</option><option value="none">Aucune</option>
                        </select>
                        <select v-model="protection" :class="UI.input + ' sm:!w-auto'" aria-label="Filtrer par protection">
                            <option value="">Protection : toutes</option>
                            <option v-for="(label, id) in PROTECTION_LABEL" :key="id" :value="id">{{ label }}</option>
                        </select>
                    </div>
                </template>
                <SkeletonRows v-if="overview.loading.value && !overview.data.value" :rows="8" />
                <div v-if="overview.error.value" class="px-5 pb-5"><ErrorLine :message="overview.error.value" /></div>
                <template v-if="overview.data.value">
                    <p v-if="rows.length === 0" class="px-5 py-8 text-center text-sm text-(--text2)">Aucun type ne correspond à ces filtres.</p>
                    <div v-else class="max-h-[70vh] overflow-auto">
                        <table class="w-full">
                            <caption class="sr-only">Données conservées par type{{ org ? `, organisation ${org.name}` : '' }}</caption>
                            <thead class="sticky top-0 z-10 bg-(--bg2)">
                                <tr>
                                    <th scope="col" :class="UI.th">Type</th>
                                    <th scope="col" :class="UI.th + ' text-right'">Éléments</th>
                                    <th scope="col" :class="UI.th + ' hidden sm:table-cell text-right'">Taille</th>
                                    <th scope="col" :class="UI.th + ' hidden md:table-cell'">Durée</th>
                                    <th scope="col" :class="UI.th + ' hidden lg:table-cell'">Prochaine purge</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-(--text)/5">
                                <tr v-for="item in rows" :key="item.dataTypeId" :class="[UI.row, selected === item.dataTypeId ? 'bg-(--primary)/10' : '']">
                                    <td :class="UI.td">
                                        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <button type="button" class="text-left font-bold hover:text-(--primary)" :aria-pressed="selected === item.dataTypeId" @click="selected = item.dataTypeId">{{ item.label }}</button>
                                            <PrivacyBadge v-if="item.protection.includes('e2ee')" tone="info">E2EE</PrivacyBadge>
                                            <PrivacyBadge v-if="byId.get(item.dataTypeId)?.personal === 'direct'">perso</PrivacyBadge>
                                            <PrivacyBadge v-if="scoped && (item.orgRows === null || item.orgRows === undefined)">non rattaché aux orgs</PrivacyBadge>
                                        </div>
                                        <p class="mt-1 line-clamp-1 text-xs text-(--text2) md:hidden">{{ sizeCell(item) }} · {{ durationCell(item) }}</p>
                                    </td>
                                    <td :class="UI.td + ' text-right tabular-nums'">{{ rowsCell(item) }}</td>
                                    <td :class="UI.td + ' hidden sm:table-cell whitespace-nowrap text-right tabular-nums'">{{ sizeCell(item) }}</td>
                                    <td :class="UI.td + ' hidden md:table-cell'"><span class="line-clamp-2 max-w-[15rem]" :title="durationCell(item)">{{ durationCell(item) }}</span></td>
                                    <td :class="UI.td + ' hidden lg:table-cell whitespace-nowrap'">{{ item.purgeStatus === 'running' ? relativeFuture(item.nextDeletionAt) : '—' }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </template>
            </PrivacyPanel>

            <div class="xl:sticky xl:top-0 xl:self-start">
                <TypeDetail v-if="selectedEntry && selectedItem" :key="`${selectedEntry.id}:${org?.id ?? ''}`" :entry="selectedEntry" :item="selectedItem" :scope-org="org"
                    :processors="catalog.data.value?.processors ?? []" :can-act="access.referent" @changed="reload" />
                <PrivacyPanel v-else><p class="px-5 py-8 text-center text-sm text-(--text2)">Choisissez un type pour voir à quoi il sert, sa durée et ses réglages.</p></PrivacyPanel>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
    PROTECTION_LABEL, THEME_LABEL, formatBytes, formatCount, formatDays, relativeFuture, useResource,
    type Overview as OverviewData, type OverviewItem,
} from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import OrgPicker, { type OrgChoice } from './OrgPicker.vue';
import PrivacyBadge from './PrivacyBadge.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import SkeletonRows from './SkeletonRows.vue';
import StudyControl from './StudyControl.vue';
import TypeDetail from './TypeDetail.vue';
import { UI, usePrivacy } from './usePrivacy';

const { call, access, catalog } = usePrivacy();
const org = ref<OrgChoice | null>(null);
const selected = ref<string | null>(null);
const text = ref('');
const theme = ref('');
const personal = ref('');
const protection = ref('');

const overview = useResource(() => call<OverviewData>('/overview', { query: { orgId: org.value?.id } }));
const reload = () => { void overview.load(); };
onMounted(reload);

const themes = computed<Record<string, string>>(() => catalog.data.value?.themes ?? THEME_LABEL);
const byId = computed(() => new Map((catalog.data.value?.dataTypes ?? []).map((entry) => [entry.id, entry])));
const scoped = computed(() => org.value !== null);

const rows = computed(() => {
    const needle = text.value.trim().toLowerCase();
    return (overview.data.value?.items ?? []).filter((item) => {
        if (needle && !item.label.toLowerCase().includes(needle)) return false;
        if (theme.value && item.theme !== theme.value) return false;
        if (protection.value && !item.protection.includes(protection.value)) return false;
        if (personal.value && byId.value.get(item.dataTypeId)?.personal !== personal.value) return false;
        return true;
    });
});
const selectedEntry = computed(() => (selected.value ? byId.value.get(selected.value) ?? null : null));
const selectedItem = computed(() => (selected.value ? overview.data.value?.items.find((i) => i.dataTypeId === selected.value) ?? null : null));

function sizeCell(item: OverviewItem): string {
    if (scoped.value) return item.orgEstimatedBytes === null || item.orgEstimatedBytes === undefined ? '—' : `≈ ${formatBytes(item.orgEstimatedBytes)}`;
    if (item.preciseBytes !== undefined) return `${formatBytes(item.preciseBytes)}${item.preciseExact ? ' (exact)' : ' (étude)'}`;
    return item.estimatedBytes === null ? '—' : `≈ ${formatBytes(item.estimatedBytes)}`;
}
const rowsCell = (item: OverviewItem): string => (scoped.value ? formatCount(item.orgRows) : formatCount(item.preciseRows ?? item.rows));
function durationCell(item: OverviewItem): string {
    if (item.effectiveDays === null) return item.retention;
    const days = byId.value.get(item.dataTypeId)?.retention.days;
    return days !== undefined && days !== item.effectiveDays ? `${formatDays(item.effectiveDays)} (catalogue ${formatDays(days)})` : formatDays(item.effectiveDays);
}
</script>
