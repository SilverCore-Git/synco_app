<template>
    <StatsPage title="Agenda" endpoint="agenda" member-filter :tables="tables">
        <template #subtitle="{ data }">
            <template v-if="!data.kpis.events">Aucun événement sur la période.</template>
            <template v-else>
                {{ formatCount(data.kpis.events) }} événement{{ data.kpis.events > 1 ? 's' : '' }}, {{ hours(data.kpis.meetingHours) }} de réunion<template v-if="data.kpis.invitations"> ; {{ pct(data.kpis.pending, data.kpis.invitations) }} des invitations attendent une réponse</template>.
            </template>
        </template>

        <template #default="{ data }">
            <StatsKpis :cells="[
                { label: 'Événements', value: formatCount(data.kpis.events), change: signed(data.kpis.events - data.kpis.previous), changeTone: 'neutral', note: 'sur la période précédente' },
                { label: 'Heures de réunion', value: num(data.kpis.meetingHours), unit: 'h', note: data.memberCount ? `${num(data.kpis.meetingHours / data.memberCount)} h par membre en moyenne` : '' },
                { label: 'Invitations', value: formatCount(data.kpis.invitations), note: `dont ${formatCount(data.kpis.pending)} sans réponse` },
                ...(data.scope === 'org' ? [{ label: 'Calendriers connectés', value: formatCount(data.connections.total), note: providers(data) }] : []),
            ]" />

            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock :title="`Heures de réunion par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[{ key: 'h', label: 'Heures', slot: 1, values: data.series.map(s => s.hours) }]"
                        :format="n => `${num(n)} h`" aria-label="Heures de réunion par période" />
                </StatsBlock>
                <StatsBlock title="Réponses aux invitations">
                    <SegmentedBar :parts="[
                        { key: 'a', label: 'Acceptées', value: data.kpis.accepted, slot: 1 },
                        { key: 't', label: 'Peut-être', value: data.kpis.tentative, slot: 4 },
                        { key: 'd', label: 'Refusées', value: data.kpis.declined, slot: 8 },
                        { key: 'p', label: 'Sans réponse', value: data.kpis.pending, slot: 9 },
                    ]" aria-label="Réponses aux invitations" />
                    <template v-if="data.pendingUpcoming.length">
                        <p class="mt-5 mb-1 text-xs text-(--text2)">À venir, sans réponse</p>
                        <ul>
                            <li v-for="e in data.pendingUpcoming" :key="e.id" class="flex items-center gap-3 py-2 border-t border-(--border-color) first:border-t-0 text-[13px]">
                                <span class="min-w-0 flex-1">
                                    <span class="block truncate text-(--text)">{{ e.title ?? 'Événement' }}</span>
                                    <span class="block text-xs text-(--text2)">{{ when(e.startAt) }}</span>
                                </span>
                                <span class="font-semibold tabular-nums" :title="`${e.pending} invité${e.pending > 1 ? 's' : ''} sans réponse`">{{ e.pending }}</span>
                            </li>
                        </ul>
                    </template>
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock title="Quand se tiennent les réunions">
                    <HeatmapGrid :grid="data.heatmap" unit="réunions" aria-label="Réunions par jour et par heure" />
                </StatsBlock>
                <StatsBlock :title="data.canSeeMembers ? 'Organisateurs' : 'Vos réunions'">
                    <BarList :rows="data.organizers.map(o => ({ key: o.userId, label: nameOf(data, o.userId), value: o.hours, extra: `${o.events} év.`, avatar: avatarOf(data, o.userId) }))" :format="n => `${num(n)} h`" empty="Aucun événement">
                        <template #label="{ row }">
                            <img :src="row.avatar" alt="" class="w-5 h-5 rounded-full object-cover shrink-0" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
            </div>

            <p class="text-xs text-(--text2) flex items-center gap-2"><i class="bi bi-info-circle" />Événements créés dans Synco ; un événement récurrent compte une fois, les calendriers importés ne sont pas comptés.</p>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import useSettingsItem from '@/composables/useSettingsItem';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import HeatmapGrid from '../../../../components/SpaceStats/HeatmapGrid.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import SegmentedBar from '../../../../components/SpaceStats/SegmentedBar.vue';
import { formatCount, signed } from '../../../../components/SpaceStats/statsFormat';
import { heatmapTable, summary, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { AgendaStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN, pct } from './statsText';

const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const num = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
const hours = (n: number) => `${num(n)} h`;
const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const PROVIDERS: Record<string, string> = { GOOGLE: 'Google', ICS_URL: 'flux ICS', ICS_FILE: 'fichier ICS' };
const providers = (d: AgendaStatsResponse) => Object.entries(d.connections.byProvider).map(([p, n]) => `${PROVIDERS[p] ?? p} ${n}`).join(' · ') || 'aucun';

const userOf = (d: AgendaStatsResponse, id: string) => d.users.find(u => u.id === id);
const nameOf = (d: AgendaStatsResponse, id: string) => priv(userOf(d, id)?.name ?? 'Ancien membre');
const avatarOf = (d: AgendaStatsResponse, id: string) => (!privacyMode.value && userOf(d, id)?.avatarUrl) || defaultAvatar(nameOf(d, id));

const tables = (d: AgendaStatsResponse, filters: string[]): StatsTable[] => [
    summary({ scopeLabel: '', filters, fileBase: '' }, d.period, [
        ['Événements', d.kpis.events], ['Période précédente', d.kpis.previous], ['Heures de réunion', d.kpis.meetingHours],
        ['Invitations', d.kpis.invitations], ['Acceptées', d.kpis.accepted], ['Peut-être', d.kpis.tentative],
        ['Refusées', d.kpis.declined], ['Sans réponse', d.kpis.pending], ['Calendriers connectés', d.connections.total],
    ]),
    { name: 'Par période', columns: ['Tranche', 'Événements', 'Heures'], rows: d.series.map(s => [s.bucket, s.events, s.hours]) },
    { name: 'Organisateurs', columns: ['Membre', 'Événements', 'Heures'], rows: d.organizers.map(o => [nameOf(d, o.userId), o.events, o.hours]) },
    heatmapTable('Jour et heure', d.heatmap),
];
</script>
