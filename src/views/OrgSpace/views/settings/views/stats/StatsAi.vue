<template>
    <StatsPage title="Synco AI" endpoint="ai" org-only :tables="tables">
        <template #subtitle="{ data }">
            <template v-if="!data.kpis.requests && !data.kpis.conversations">Synco AI n’a pas servi sur la période.</template>
            <template v-else>
                {{ formatCount(data.kpis.requests) }} requête{{ data.kpis.requests > 1 ? 's' : '' }} {{ monthsWords(data.usageMonths) }} pour {{ formatCount(data.kpis.users) }} membre{{ data.kpis.users > 1 ? 's' : '' }}<template v-if="decided(data)"> ; {{ formatCount(data.plans.done) }} action{{ data.plans.done > 1 ? 's' : '' }} exécutée{{ data.plans.done > 1 ? 's' : '' }} sur {{ formatCount(decided(data)) }} proposée{{ decided(data) > 1 ? 's' : '' }}</template>.
            </template>
        </template>

        <template #default="{ data }">
            <StatsKpis :cells="[
                { label: 'Requêtes', value: formatCount(data.kpis.requests), note: monthsWords(data.usageMonths) },
                { label: 'Jetons', value: tokens(data.kpis.inputTokens + data.kpis.outputTokens), note: `${tokens(data.kpis.inputTokens)} en entrée · ${tokens(data.kpis.outputTokens)} en sortie` },
                { label: 'Membres qui l’utilisent', value: formatCount(data.kpis.users), unit: `/ ${formatCount(data.memberCount)}`, note: 'au moins une conversation' },
                { label: 'Conversations', value: formatCount(data.kpis.conversations), change: signed(data.kpis.conversations - data.kpis.previousConversations), changeTone: 'neutral', note: 'sur la période précédente' },
            ]" />

            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock title="Requêtes par mois" aside="12 derniers mois">
                    <ColumnsChart :buckets="data.months.map(m => m.month)" granularity="month"
                        :series="[{ key: 'r', label: 'Requêtes', slot: 1, values: data.months.map(m => m.requests) }]"
                        aria-label="Requêtes de Synco AI par mois" />
                </StatsBlock>
                <StatsBlock title="Par fournisseur" :aside="monthsWords(data.usageMonths)">
                    <BarList :rows="data.providers.map(p => ({ key: p.provider, label: providerName(p.provider), value: p.requests, extra: tokens(p.tokens) }))" empty="Aucune requête" />
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock :title="`Conversations ouvertes par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[{ key: 'c', label: 'Conversations', slot: 1, values: data.series.map(s => s.conversations) }]"
                        aria-label="Conversations ouvertes par période" />
                </StatsBlock>
                <StatsBlock title="Actions proposées par Synco AI" :aside="`${formatCount(data.plans.total)} sur la période`">
                    <SegmentedBar :parts="[
                        { key: 'd', label: 'Exécutées', value: data.plans.done, slot: 1 },
                        { key: 'r', label: 'Refusées', value: data.plans.rejected, slot: 8 },
                        { key: 'e', label: 'Expirées sans réponse', value: data.plans.expired, slot: 9 },
                        { key: 'o', label: 'En attente', value: data.plans.open, slot: 4 },
                        { key: 'x', label: 'Interrompues', value: data.plans.other, slot: 2 },
                    ].filter(p => p.value || ['d', 'r', 'e'].includes(p.key))" aria-label="Actions proposées par Synco AI" />
                </StatsBlock>
            </div>

            <p class="text-xs text-(--text2) flex items-center gap-2"><i class="bi bi-lock" />Rien par personne : les conversations restent privées. Requêtes et jetons comptés par mois.</p>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import SegmentedBar from '../../../../components/SpaceStats/SegmentedBar.vue';
import { formatCount, signed } from '../../../../components/SpaceStats/statsFormat';
import { summary, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { AiStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN } from './statsText';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const monthName = (m: string) => MONTHS[Number(m.split('-')[1]) - 1] ?? m;
/** Les compteurs n'existent que par mois : « en novembre », « d’octobre à novembre ». */
const monthsWords = (months: string[]) => {
    if (!months.length) return '';
    if (months.length === 1) return `en ${monthName(months[0]!)}`;
    const first = monthName(months[0]!);
    return `${/^[aeiouy]/.test(first) ? 'd’' : 'de '}${first} à ${monthName(months[months.length - 1]!)}`;
};
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString('fr-FR')} k` : String(n));
const PROVIDERS: Record<string, string> = { anthropic: 'Anthropic', mistral: 'Mistral', openai: 'OpenAI', google: 'Google', local: 'Local (WebGPU)', runtime: 'Runtime' };
const providerName = (p: string) => PROVIDERS[p.toLowerCase()] ?? p;
const decided = (d: AiStatsResponse) => d.plans.total - d.plans.open;

const tables = (d: AiStatsResponse, filters: string[]): StatsTable[] => [
    summary({ scopeLabel: '', filters, fileBase: '' }, d.period, [
        ['Requêtes (mois de la période)', d.kpis.requests], ['Jetons en entrée', d.kpis.inputTokens], ['Jetons en sortie', d.kpis.outputTokens],
        ['Membres qui l’utilisent', d.kpis.users], ['Conversations ouvertes', d.kpis.conversations],
        ['Actions exécutées', d.plans.done], ['Actions refusées', d.plans.rejected], ['Actions expirées', d.plans.expired],
    ]),
    { name: 'Par mois', columns: ['Mois', 'Requêtes', 'Jetons'], rows: d.months.map(m => [m.month, m.requests, m.tokens]) },
    { name: 'Fournisseurs', columns: ['Fournisseur', 'Requêtes', 'Jetons'], rows: d.providers.map(p => [providerName(p.provider), p.requests, p.tokens]) },
    { name: 'Conversations', columns: ['Tranche', 'Conversations'], rows: d.series.map(s => [s.bucket, s.conversations]) },
];
</script>
