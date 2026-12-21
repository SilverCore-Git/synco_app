<template>
    <StatsPage title="Tableaux blancs" endpoint="whiteboards" org-only :tables="tables">
        <template #subtitle="{ data }">
            <template v-if="!data.kpis.boards">Aucun tableau blanc pour l’instant.</template>
            <template v-else>
                {{ formatCount(data.kpis.boards) }} tableau{{ data.kpis.boards > 1 ? 'x' : '' }} blanc{{ data.kpis.boards > 1 ? 's' : '' }} ; {{ formatCount(data.kpis.updated) }} modifié{{ data.kpis.updated > 1 ? 's' : '' }} sur la période.
            </template>
        </template>

        <template #default="{ data }">
            <StatsKpis :cells="[
                { label: 'Tableaux', value: formatCount(data.kpis.boards), note: `dont ${formatCount(data.kpis.created)} créés sur la période` },
                { label: 'Modifiés', value: formatCount(data.kpis.updated), note: 'sur la période' },
                { label: 'Auteurs', value: formatCount(data.kpis.authors), unit: `/ ${formatCount(data.memberCount)}`, note: 'au moins un tableau' },
                { label: 'Volume', value: formatBytes(data.kpis.bytes), note: 'contenus chiffrés' },
            ]" />

            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock :title="`Tableaux modifiés par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[{ key: 'u', label: 'Modifiés', slot: 1, values: data.series.map(s => s.updated) }]"
                        aria-label="Tableaux modifiés par période" />
                </StatsBlock>
                <StatsBlock title="Dernière modification">
                    <BarList :rows="[
                        { key: 'w', label: 'Cette semaine', value: data.age.week },
                        { key: 'm', label: 'Ce mois-ci', value: data.age.month },
                        { key: 'q', label: '1 à 3 mois', value: data.age.quarter },
                        { key: 'o', label: 'Plus de 3 mois', value: data.age.older },
                    ]" />
                </StatsBlock>
            </div>

            <p class="text-xs text-(--text2) flex items-center gap-2"><i class="bi bi-lock" />Les tableaux sont chiffrés : seuls leur nombre, leurs dates et leur taille sont comptés, jamais par personne.</p>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import { formatBytes, formatCount } from '../../../../components/SpaceStats/statsFormat';
import { summary, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { WhiteboardStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN } from './statsText';

const tables = (d: WhiteboardStatsResponse, filters: string[]): StatsTable[] => [
    summary({ scopeLabel: '', filters, fileBase: '' }, d.period, [
        ['Tableaux', d.kpis.boards], ['Créés', d.kpis.created], ['Modifiés', d.kpis.updated], ['Auteurs', d.kpis.authors], ['Volume (octets)', d.kpis.bytes],
    ]),
    { name: 'Par période', columns: ['Tranche', 'Modifiés'], rows: d.series.map(s => [s.bucket, s.updated]) },
];
</script>
