<template>
    <StatsPage title="Tâches" endpoint="tasks" member-filter :tables="tables">
        <template #subtitle="{ data }">
            {{ formatCount(data.kpis.completed) }} tâche{{ data.kpis.completed > 1 ? 's' : '' }} terminée{{ data.kpis.completed > 1 ? 's' : '' }} sur la période<template v-if="data.kpis.overdue"> ; {{ formatCount(data.kpis.overdue) }} {{ data.kpis.overdue > 1 ? 'sont' : 'est' }} en retard<template v-if="worstSpace(data)">, dont {{ worstSpace(data) }}</template></template>.
        </template>

        <template #default="{ data }">
            <StatsKpis :cells="[
                { label: 'Ouvertes', value: formatCount(data.kpis.todo + data.kpis.inProgress), note: `dont ${formatCount(data.kpis.unassigned)} sans responsable` },
                { label: 'Terminées', value: formatCount(data.kpis.completed), change: signed(data.kpis.completed - data.kpis.previous.completed), changeTone: data.kpis.completed >= data.kpis.previous.completed ? 'good' : 'neutral', note: 'sur la période précédente' },
                { label: 'En retard', value: formatCount(data.kpis.overdue), tone: data.kpis.overdue ? 'critical' : undefined, note: `${formatCount(data.kpis.dueSoon)} à échéance sous 7 j` },
                { label: 'Délai de résolution', value: formatHours(data.kpis.leadTime.medianHours), note: data.kpis.leadTime.sample ? `médiane, 90 % en moins de ${formatHours(data.kpis.leadTime.p90Hours)}` : 'aucune tâche terminée' },
            ]" />

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock :title="`Créées et terminées par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[
                            { key: 'done', label: 'Terminées', slot: 1, values: data.flow.map(f => f.completed) },
                            { key: 'new', label: 'Créées', slot: 9, values: data.flow.map(f => f.created) },
                        ]" aria-label="Tâches créées et terminées par période" />
                </StatsBlock>
                <StatsBlock title="Tâches ouvertes" aside="en fin de tranche">
                    <LineChart :buckets="data.period.buckets" :granularity="data.period.granularity" :values="data.flow.map(f => f.open)" label="Ouvertes" aria-label="Évolution des tâches ouvertes" />
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-[1.2fr_1fr] items-start">
                <StatsBlock title="En retard" :aside="data.kpis.overdue ? `${formatCount(data.kpis.overdue)} au total` : undefined">
                    <p v-if="!data.overdueTasks.length" class="py-4 text-center text-xs text-(--text2)">Aucune tâche en retard.</p>
                    <ul v-else>
                        <li v-for="t in data.overdueTasks" :key="t.id" class="border-t border-(--border-color) first:border-t-0">
                            <button type="button" class="w-full flex items-center gap-3 py-2 text-left cursor-pointer group" @click="openTask(t)">
                                <span class="min-w-0 flex-1">
                                    <span class="block text-[13px] text-(--text) truncate group-hover:underline underline-offset-2">{{ t.title }}</span>
                                    <span class="block text-xs text-(--text2) truncate">{{ spaceName(data, t.spaceId) }}</span>
                                </span>
                                <span class="flex -space-x-1.5 shrink-0">
                                    <img v-for="id in t.assigneeIds.slice(0, 3)" :key="id" :src="avatarOf(data, id)" :alt="nameOf(data, id)" :title="nameOf(data, id)" class="w-5 h-5 rounded-full object-cover ring-2 ring-(--bg2)" />
                                </span>
                                <span class="w-20 text-right text-xs font-semibold text-red-500 tabular-nums shrink-0">{{ late(t.dueDate) }}</span>
                            </button>
                        </li>
                    </ul>
                </StatsBlock>
                <StatsBlock :title="data.canSeeMembers ? 'Terminées par membre' : 'Vos tâches terminées'">
                    <BarList :rows="data.members.filter(m => m.completed).map(m => ({ key: m.userId, label: nameOf(data, m.userId), value: m.completed, extra: m.overdue ? `${m.overdue} en retard` : undefined, avatar: avatarOf(data, m.userId) }))" empty="Aucune tâche terminée">
                        <template #label="{ row }">
                            <img :src="row.avatar" alt="" class="w-5 h-5 rounded-full object-cover shrink-0" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock v-if="data.scope === 'org'" title="Par espace" aside="tâches actives">
                    <BarList :rows="data.spaces.map(s => ({ key: s.spaceId ?? 'none', label: s.spaceId ? spaceName(data, s.spaceId) : 'Hors espace', value: s.total, extra: s.overdue ? `${s.overdue} en retard` : undefined }))" empty="Aucune tâche" />
                </StatsBlock>
                <StatsBlock v-else title="Par liste">
                    <BarList :rows="data.lists.map(l => ({ key: l.id, label: l.title, value: l.total, extra: `${l.done} terminées` }))" empty="Aucune liste" />
                </StatsBlock>
                <StatsBlock title="Âge des tâches ouvertes" aside="depuis leur création">
                    <BarList :rows="data.age.map(a => ({ key: a.label, label: a.label, value: a.count }))" />
                </StatsBlock>
            </div>

            <StatsBlock title="Quand les tâches sont terminées">
                <HeatmapGrid :grid="data.heatmap.completed" unit="tâches" aria-label="Tâches terminées par jour et par heure" />
            </StatsBlock>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import useSettingsItem from '@/composables/useSettingsItem';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import LineChart from '../../../../components/SpaceStats/LineChart.vue';
import HeatmapGrid from '../../../../components/SpaceStats/HeatmapGrid.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import { formatCount, formatHours, signed } from '../../../../components/SpaceStats/statsFormat';
import { taskTables, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { TaskStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN } from './statsText';

const route = useRoute();
const router = useRouter();
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);

const userOf = (d: TaskStatsResponse, id: string) => d.users.find(u => u.id === id);
const nameOf = (d: TaskStatsResponse, id: string) => priv(userOf(d, id)?.name ?? 'Ancien membre');
const avatarOf = (d: TaskStatsResponse, id: string) => (!privacyMode.value && userOf(d, id)?.avatarUrl) || defaultAvatar(nameOf(d, id));
const spaceName = (d: TaskStatsResponse, id: string | null) => (id ? d.spacesMeta.find(s => s.id === id)?.name ?? 'Espace' : 'Hors espace');

/** « 7 dans Chantiers » : l'espace qui porte le plus de retards, s'il en porte plus d'un. */
const worstSpace = (d: TaskStatsResponse) => {
    const s = [...d.spaces].sort((a, b) => b.overdue - a.overdue)[0];
    return s?.spaceId && s.overdue > 1 && s.overdue < d.kpis.overdue ? `${s.overdue} dans ${spaceName(d, s.spaceId)}` : '';
};

const late = (iso: string) => {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
    return days < 1 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} j`;
};

const openTask = (t: { id: string; spaceId: string | null }) => {
    const query = { showView: '1', select: t.id };
    if (t.spaceId) void router.push({ name: 'TasksSpace', params: { orgId: route.params.orgId, spaceId: t.spaceId }, query });
    else void router.push({ name: 'TasksGlobal', params: { orgId: route.params.orgId }, query });
};

const tables = (d: TaskStatsResponse, filters: string[]): StatsTable[] => taskTables(d, { scopeLabel: '', filters, fileBase: '' });
</script>
