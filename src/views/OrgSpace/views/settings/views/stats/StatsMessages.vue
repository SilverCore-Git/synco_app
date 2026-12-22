<template>
    <StatsPage title="Messages" endpoint="messages" member-filter :tables="tables">
        <template #subtitle="{ data }">
            <template v-if="!data.kpis.messages">Aucun message dans les salons sur la période.</template>
            <template v-else>
                {{ formatCount(data.kpis.messages) }} message{{ data.kpis.messages > 1 ? 's' : '' }} dans {{ formatCount(data.kpis.activeChannels) }} salon{{ data.kpis.activeChannels > 1 ? 's' : '' }}<template v-if="leader(data)"> ; {{ leader(data) }}</template>.
            </template>
        </template>

        <template #default="{ data }">
            <StatsKpis :cells="[
                { label: 'Messages', value: formatCount(data.kpis.messages), change: signed(data.kpis.messages - data.kpis.previous), changeTone: 'neutral', note: 'sur la période précédente' },
                { label: 'Auteurs', value: formatCount(data.kpis.authors), unit: `/ ${formatCount(data.memberCount)}`, note: 'membres qui ont écrit' },
                { label: 'Réactions', value: formatCount(data.kpis.reactions), note: data.kpis.messages ? `${perMessage(data.kpis.reactions, data.kpis.messages)} par message` : '—' },
                { label: 'Réponses', value: pct(data.kpis.replies, data.kpis.messages), note: 'des messages répondent à un autre' },
            ]" />

            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock :title="`Messages par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[{ key: 'm', label: 'Messages', slot: 1, values: data.series.map(s => s.messages) }]"
                        aria-label="Messages par période" />
                </StatsBlock>
                <StatsBlock title="Quand">
                    <HeatmapGrid :grid="data.heatmap" unit="messages" aria-label="Messages par jour et par heure" />
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock title="Salons les plus actifs" :aside="`${formatCount(data.kpis.activeChannels)} sur ${formatCount(data.channelCount)} salons`">
                    <BarList :rows="data.channels.map(c => ({ key: c.threadId, label: c.name ? `#${c.name}` : 'Salon privé', value: c.messages, spaceId: c.spaceId }))" empty="Aucun message">
                        <template #label="{ row }">
                            <SpaceLogo v-if="spaceOf(data, row.spaceId)" :name="$p(spaceOf(data, row.spaceId)!.name)" :logo="spaceOf(data, row.spaceId)!.logo" :size="16" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
                <StatsBlock :title="data.canSeeMembers ? 'Qui écrit le plus' : 'Vos messages'" :aside="data.canSeeMembers ? `${formatCount(data.kpis.authors)} auteurs` : undefined">
                    <BarList :rows="data.members.map(m => ({ key: m.userId, label: nameOf(data, m.userId), value: m.messages, avatar: avatarOf(data, m.userId) }))" empty="Aucun message">
                        <template #label="{ row }">
                            <img :src="row.avatar" alt="" class="w-5 h-5 rounded-full object-cover shrink-0" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
            </div>

            <p class="text-xs text-(--text2) flex items-center gap-2">
                <i class="bi bi-lock" />Messages privés exclus.<template v-if="data.kpis.webhookMessages"> Webhooks : {{ formatCount(data.kpis.webhookMessages) }} messages, comptés à part.</template>
            </p>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import useSettingsItem from '@/composables/useSettingsItem';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import HeatmapGrid from '../../../../components/SpaceStats/HeatmapGrid.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import { formatCount, shareWords, signed } from '../../../../components/SpaceStats/statsFormat';
import { heatmapTable, summary, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { MessageStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN, pct, perMessage } from './statsText';

const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);

const spaceOf = (d: MessageStatsResponse, id: string | null) => (id ? d.spacesMeta.find(s => s.id === id) ?? null : null);
const userOf = (d: MessageStatsResponse, id: string) => d.users.find(u => u.id === id);
const nameOf = (d: MessageStatsResponse, id: string) => priv(userOf(d, id)?.name ?? 'Ancien membre');
const avatarOf = (d: MessageStatsResponse, id: string) => (!privacyMode.value && userOf(d, id)?.avatarUrl) || defaultAvatar(nameOf(d, id));

/** « #suivi-chantiers en porte un quart », seulement quand un salon nommé pèse au moins 20 %. */
const leader = (d: MessageStatsResponse) => {
    const c = d.channels[0];
    if (!c?.name || d.kpis.messages < 20 || c.messages / d.kpis.messages < 0.2) return '';
    return `#${c.name} en porte ${shareWords(c.messages, d.kpis.messages)}`;
};

const tables = (d: MessageStatsResponse, filters: string[]): StatsTable[] => [
    summary({ scopeLabel: '', filters, fileBase: '' }, d.period, [
        ['Messages', d.kpis.messages], ['Période précédente', d.kpis.previous], ['Auteurs', d.kpis.authors],
        ['Réactions', d.kpis.reactions], ['Réponses', d.kpis.replies], ['Épinglés', d.kpis.pinned], ['Messages de webhooks', d.kpis.webhookMessages],
    ]),
    { name: 'Par période', columns: ['Tranche', 'Messages'], rows: d.series.map(s => [s.bucket, s.messages]) },
    { name: 'Salons', columns: ['Salon', 'Espace', 'Messages'], rows: d.channels.map(c => [c.name ?? 'Salon privé', spaceOf(d, c.spaceId)?.name ?? '', c.messages]) },
    { name: 'Membres', columns: ['Membre', 'Messages'], rows: d.members.map(m => [nameOf(d, m.userId), m.messages]) },
    heatmapTable('Jour et heure', d.heatmap),
];
</script>
