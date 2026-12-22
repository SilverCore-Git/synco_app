<template>
    <StatsPage title="Vue d’ensemble" endpoint="overview" member-filter :tables="tables">
        <template #subtitle="{ data }">
            {{ formatCount(data.activeMembers) }} membre{{ data.activeMembers > 1 ? 's' : '' }} sur {{ formatCount(data.memberCount) }} actif{{ data.activeMembers > 1 ? 's' : '' }} sur la période<template v-if="data.previousActiveMembers"> ({{ signed(data.activeMembers - data.previousActiveMembers) }} sur la période précédente)</template>.
        </template>

        <template #default="{ data, scope, params }">
            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock title="Membres actifs" :aside="`par ${GRAIN[data.period.granularity]} · ${formatCount(data.memberCount)} membres`">
                    <LineChart :buckets="data.period.buckets" :granularity="data.period.granularity" :values="data.series.map(s => s.active)" label="Membres actifs" aria-label="Membres actifs par période" />
                </StatsBlock>
                <StatsBlock :title="scope === 'org' ? 'Espaces les plus actifs' : 'Activité de l’espace'" aside="actions">
                    <BarList :rows="data.spaces.map(s => ({ key: s.spaceId, label: spaceOf(data, s.spaceId)?.name ?? 'Espace', value: s.actions, space: spaceOf(data, s.spaceId) }))" empty="Aucune activité">
                        <template #label="{ row }">
                            <SpaceLogo v-if="row.space" :name="$p(row.space.name)" :logo="row.space.logo" :size="16" />
                            <span class="text-(--text) truncate">{{ $p(row.label) }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
            </div>

            <OverviewModules :params="params" :scope="scope" />

            <p class="text-xs text-(--text2) flex items-center gap-2"><i class="bi bi-info-circle" />Actif : au moins un message, une tâche, un fichier, un événement ou une conversation avec Synco AI sur la tranche.</p>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { watch } from 'vue';
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import StatsPage from './StatsPage.vue';
import StatsBlock from './StatsBlock.vue';
import OverviewModules from './OverviewModules.vue';
import LineChart from '../../../../components/SpaceStats/LineChart.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import { formatCount, signed } from '../../../../components/SpaceStats/statsFormat';
import { summary, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { OverviewStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN } from './statsText';

// Ancienne page à onglets : /settings/stats?tab=files menait aux fichiers.
const route = useRoute();
const router = useRouter();
watch(() => route.query.tab, tab => {
    if (tab !== 'tasks' && tab !== 'files') return;
    const { tab: _drop, ...query } = route.query;
    void router.replace({ name: tab === 'files' ? 'OrgSettingsStatsFiles' : 'OrgSettingsStatsTasks', params: route.params, query });
}, { immediate: true });

const spaceOf = (d: OverviewStatsResponse, id: string) => d.spacesMeta.find(s => s.id === id) ?? null;

const tables = (d: OverviewStatsResponse, filters: string[]): StatsTable[] => [
    summary({ scopeLabel: '', filters, fileBase: '' }, d.period, [
        ['Membres actifs', d.activeMembers], ['Période précédente', d.previousActiveMembers], ['Membres', d.memberCount],
    ]),
    { name: 'Membres actifs', columns: ['Tranche', 'Membres actifs'], rows: d.series.map(s => [s.bucket, s.active]) },
    { name: 'Espaces', columns: ['Espace', 'Actions'], rows: d.spaces.map(s => [spaceOf(d, s.spaceId)?.name ?? s.spaceId, s.actions]) },
];
</script>
