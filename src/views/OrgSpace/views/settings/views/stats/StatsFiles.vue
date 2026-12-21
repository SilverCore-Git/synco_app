<template>
    <StatsPage title="Fichiers" endpoint="files" member-filter :tables="tables">
        <template #subtitle="{ data }">
            {{ formatCount(data.kpis.added) }} fichier{{ data.kpis.added > 1 ? 's' : '' }} ajouté{{ data.kpis.added > 1 ? 's' : '' }} sur la période ({{ formatBytes(data.kpis.addedBytes) }})<template v-if="data.quota"> ; {{ formatBytes(data.quota.orgUsed) }} utilisés sur {{ formatBytes(data.quota.orgMax) }}</template>.
        </template>

        <template #default="{ data, scope }">
            <StatsKpis :cells="[
                { label: 'Fichiers', value: formatCount(data.kpis.files), note: `dans ${formatCount(data.kpis.folders)} dossiers` },
                { label: 'Volume', value: formatBytes(data.kpis.bytes), note: data.quota ? `sur ${formatBytes(data.quota.orgMax)} du forfait` : 'fichiers présents' },
                { label: 'Ajoutés', value: formatCount(data.kpis.added), change: signed(data.kpis.added - data.kpis.previous.added), changeTone: 'neutral', note: formatBytes(data.kpis.addedBytes) },
                { label: 'Dormants', value: formatCount(data.kpis.dormant.files), note: `pas ouverts depuis 180 j · ${formatBytes(data.kpis.dormant.bytes)}` },
            ]" />

            <div class="grid gap-4 lg:grid-cols-[2fr_1fr] items-start">
                <StatsBlock :title="`Fichiers ajoutés par ${GRAIN[data.period.granularity]}`">
                    <ColumnsChart :buckets="data.period.buckets" :granularity="data.period.granularity"
                        :series="[{ key: 'u', label: 'Fichiers', slot: 1, values: data.series.map(s => s.uploads) }]"
                        aria-label="Fichiers ajoutés par période" />
                </StatsBlock>
                <StatsBlock title="Types" aside="part du volume">
                    <SegmentedBar :parts="data.types.map((t, i) => ({ key: t.family, label: FAMILY_LABELS[t.family].label, value: t.bytes, slot: TYPE_SLOTS[i] ?? 9 }))" :format="formatBytes" aria-label="Volume par type de fichier" />
                    <template v-if="data.quota">
                        <p class="mt-5 flex justify-between text-xs text-(--text2)">Forfait<b class="font-semibold text-(--text) tabular-nums">{{ formatBytes(data.quota.orgUsed) }} / {{ formatBytes(data.quota.orgMax) }}</b></p>
                        <div class="mt-2 h-1.5 rounded-full bg-(--text)/10"><div class="h-full rounded-full bg-(--primary)" :style="{ width: `${Math.min(100, (data.quota.orgUsed / (data.quota.orgMax || 1)) * 100)}%` }" /></div>
                    </template>
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock v-if="scope === 'org'" title="Espaces les plus lourds">
                    <BarList :rows="data.spaces.map(s => ({ key: s.spaceId ?? 'none', label: s.spaceId ? spaceName(data, s.spaceId) : 'Hors espace', value: s.bytes, extra: `${formatCount(s.files)} fichiers` }))" :format="formatBytes" empty="Aucun fichier" />
                </StatsBlock>
                <StatsBlock v-else title="Dossiers les plus lourds" aside="sous-dossiers compris">
                    <BarList :rows="data.folders.map(f => ({ key: f.id ?? 'root', label: f.name, value: f.bytes, extra: `${formatCount(f.files)} fichiers` }))" :format="formatBytes" empty="Aucun fichier" />
                </StatsBlock>
                <StatsBlock title="Plus gros fichiers" aside="candidats au ménage">
                    <BarList :rows="data.largest.map(f => ({ key: f.id, label: f.name, value: f.size, icon: getFileIconFor(f.name, f.mimeType) }))" :format="formatBytes" empty="Aucun fichier">
                        <template #label="{ row }">
                            <i class="bi shrink-0" :class="[row.icon.icon, row.icon.color]" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
            </div>

            <div class="grid gap-4 md:grid-cols-2 items-start">
                <StatsBlock :title="data.canSeeMembers ? 'Par membre' : 'Vos fichiers'" aside="fichiers déposés">
                    <BarList :rows="data.members.filter(m => m.files).map(m => ({ key: m.userId, label: nameOf(data, m.userId), value: m.bytes, extra: `${formatCount(m.files)} fichiers`, avatar: avatarOf(data, m.userId) }))" :format="formatBytes" empty="Aucun fichier">
                        <template #label="{ row }">
                            <img :src="row.avatar" alt="" class="w-5 h-5 rounded-full object-cover shrink-0" />
                            <span class="text-(--text) truncate">{{ row.label }}</span>
                        </template>
                    </BarList>
                </StatsBlock>
                <StatsBlock title="Origine" aside="d’où viennent les fichiers">
                    <SegmentedBar :parts="[
                        { key: 's', label: 'Dossiers des espaces', value: data.origin.space.bytes, slot: 1 },
                        { key: 'm', label: 'Pièces jointes de messages', value: data.origin.messages.bytes, slot: 4 },
                        { key: 't', label: 'Pièces jointes de tâches', value: data.origin.tasks.bytes, slot: 9 },
                    ]" :format="formatBytes" aria-label="Volume par origine" />
                </StatsBlock>
            </div>
        </template>
    </StatsPage>
</template>

<script setup lang="ts">
import useSettingsItem from '@/composables/useSettingsItem';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { getFileIconFor } from '@/assets/utils/getFileIcon';
import StatsPage from './StatsPage.vue';
import StatsKpis from './StatsKpis.vue';
import StatsBlock from './StatsBlock.vue';
import ColumnsChart from '../../../../components/SpaceStats/ColumnsChart.vue';
import BarList from '../../../../components/SpaceStats/BarList.vue';
import SegmentedBar from '../../../../components/SpaceStats/SegmentedBar.vue';
import { FAMILY_LABELS, formatBytes, formatCount, signed } from '../../../../components/SpaceStats/statsFormat';
import { fileTables, type StatsTable } from '../../../../components/SpaceStats/statsExport';
import type { FileStatsResponse } from '../../../../components/SpaceStats/statsTypes';
import { GRAIN } from './statsText';

/** Une seule teinte, en tons dégressifs, pour les types (accent ladder) : pas d'arc-en-ciel. */
const TYPE_SLOTS = [1, 10, 11, 12];

const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const userOf = (d: FileStatsResponse, id: string) => d.users.find(u => u.id === id);
const nameOf = (d: FileStatsResponse, id: string) => priv(userOf(d, id)?.name ?? 'Ancien membre');
const avatarOf = (d: FileStatsResponse, id: string) => (!privacyMode.value && userOf(d, id)?.avatarUrl) || defaultAvatar(nameOf(d, id));
const spaceName = (d: FileStatsResponse, id: string) => d.spacesMeta.find(s => s.id === id)?.name ?? 'Espace';

const tables = (d: FileStatsResponse, filters: string[]): StatsTable[] => fileTables(d, { scopeLabel: '', filters, fileBase: '' });
</script>
