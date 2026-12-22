<template>
    <!-- Une ligne par module actif : son chiffre principal, sa variation, le fait qui compte ; elle mène à sa page. -->
    <section class="om-card" aria-label="Modules">
        <header class="om-head">
            <h2 class="text-sm font-semibold text-(--text)">Modules</h2>
            <span class="ml-auto text-xs text-(--text2)">comparé à la période précédente</span>
        </header>
        <RouterLink v-for="m in rows" :key="m.key" :to="{ name: m.route, params: route.params, query: route.query }" class="om-row">
            <span class="flex items-center gap-3 min-w-0 text-sm font-semibold text-(--text)"><i class="bi text-lg text-(--primary)" :class="m.icon" />{{ m.name }}</span>
            <span class="min-w-0">
                <template v-if="m.state === 'ok'">
                    <span class="text-lg font-semibold tabular-nums text-(--text)">{{ m.big }}</span><span class="ml-1 text-xs text-(--text2)">{{ m.unit }}</span>
                    <span class="block text-xs text-(--text2) tabular-nums truncate"><b v-if="m.change" class="font-semibold text-(--primary)">{{ m.change }}</b>{{ m.change && m.sub ? ' · ' : '' }}{{ m.sub }}</span>
                </template>
                <span v-else-if="m.state === 'loading'" class="block h-5 w-24 rounded bg-(--text)/5" />
                <span v-else class="text-xs text-(--text2)">—</span>
            </span>
            <span class="text-[13px] text-(--text2) truncate" :class="{ 'text-red-500! font-medium': m.alert }">{{ m.state === 'ok' ? m.fact : '' }}</span>
            <i class="bi bi-chevron-right text-(--text2) justify-self-end" />
        </RouterLink>
    </section>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from 'vue';
import { useRoute } from 'vue-router';
import sfetch from '@/assets/utils/sfetch';
import { agendaEnabled, aiEnabled, filesEnabled, todoEnabled, whiteboardEnabled } from '@/assets/var';
import { formatBytes, formatCount, shareWords, signed } from '../../../../components/SpaceStats/statsFormat';
import type {
    AgendaStatsResponse, AiStatsResponse, FileStatsResponse, MessageStatsResponse, TaskStatsResponse, WhiteboardStatsResponse,
} from '../../../../components/SpaceStats/statsTypes';
import { pct } from './statsText';

const props = defineProps<{ params: string; scope: string }>();
const route = useRoute();

interface Row { big: string; unit: string; change?: string; sub: string; fact: string; alert?: boolean }
type Key = 'messages' | 'tasks' | 'files' | 'agenda' | 'ai' | 'whiteboards';

const MODULES: Array<{ key: Key; name: string; icon: string; route: string; on: () => boolean; orgOnly?: boolean; read: (d: never) => Row }> = [
    { key: 'messages', name: 'Messages', icon: 'bi-chat-dots', route: 'OrgSettingsStatsMessages', on: () => true,
        read: (d: MessageStatsResponse) => ({
            big: formatCount(d.kpis.messages), unit: 'messages', change: signed(d.kpis.messages - d.kpis.previous), sub: `${formatCount(d.kpis.authors)} auteurs`,
            fact: d.channels[0]?.name && d.kpis.messages ? `#${d.channels[0].name} en porte ${shareWords(d.channels[0].messages, d.kpis.messages)}` : `${formatCount(d.kpis.reactions)} réactions`,
        }) },
    { key: 'tasks', name: 'Tâches', icon: 'bi-list-check', route: 'OrgSettingsStatsTasks', on: () => todoEnabled.value,
        read: (d: TaskStatsResponse) => ({
            big: formatCount(d.kpis.completed), unit: 'terminées', change: signed(d.kpis.completed - d.kpis.previous.completed), sub: `${formatCount(d.kpis.created)} créées`,
            fact: d.kpis.overdue ? `${formatCount(d.kpis.overdue)} en retard` : 'Aucune tâche en retard', alert: d.kpis.overdue > 0,
        }) },
    { key: 'files', name: 'Fichiers', icon: 'bi-file-earmark', route: 'OrgSettingsStatsFiles', on: () => filesEnabled.value,
        read: (d: FileStatsResponse) => ({
            big: formatCount(d.kpis.added), unit: 'ajoutés', change: signed(d.kpis.added - d.kpis.previous.added), sub: formatBytes(d.kpis.addedBytes),
            fact: d.quota ? `${formatBytes(d.quota.orgUsed)} utilisés sur ${formatBytes(d.quota.orgMax)}` : `${formatBytes(d.kpis.bytes)} au total`,
        }) },
    { key: 'agenda', name: 'Agenda', icon: 'bi-calendar3', route: 'OrgSettingsStatsAgenda', on: () => agendaEnabled.value,
        read: (d: AgendaStatsResponse) => ({
            big: formatCount(d.kpis.events), unit: 'événements', change: signed(d.kpis.events - d.kpis.previous), sub: `${d.kpis.meetingHours.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} h de réunion`,
            fact: d.kpis.invitations ? `${pct(d.kpis.pending, d.kpis.invitations)} des invitations sans réponse` : 'Aucune invitation',
        }) },
    { key: 'ai', name: 'Synco AI', icon: 'bi-robot', route: 'OrgSettingsStatsAI', on: () => aiEnabled.value, orgOnly: true,
        read: (d: AiStatsResponse) => ({
            big: formatCount(d.kpis.requests), unit: 'requêtes', sub: `${formatCount(d.kpis.users)} membres`,
            fact: d.plans.total ? `${formatCount(d.plans.done)} actions exécutées sur ${formatCount(d.plans.total)}` : `${formatCount(d.kpis.conversations)} conversations`,
        }) },
    { key: 'whiteboards', name: 'Tableaux blancs', icon: 'bi-easel', route: 'OrgSettingsStatsWhiteboards', on: () => whiteboardEnabled.value, orgOnly: true,
        read: (d: WhiteboardStatsResponse) => ({
            big: formatCount(d.kpis.boards), unit: 'tableaux', sub: `${formatCount(d.kpis.updated)} modifiés`, fact: `${formatCount(d.kpis.authors)} auteurs`,
        }) },
];

const visible = computed(() => MODULES.filter(m => m.on() && (!m.orgOnly || props.scope === 'org')));
const results = reactive<Record<string, { state: 'loading' | 'ok' | 'error'; row?: Row }>>({});

let run = 0;
watch(() => [props.params, visible.value.map(m => m.key).join()], () => {
    if (!props.params) return;
    const id = ++run;
    for (const m of visible.value) {
        results[m.key] = { state: 'loading' };
        // Le membre filtre la vue d'ensemble, pas les chiffres des modules qui n'en ont pas (Synco AI, tableaux).
        const q = m.orgOnly ? props.params.replace(/(^|&)members=[^&]*/, '') : props.params;
        sfetch(`/api/orgs/${String(route.params.orgId)}/stats/${m.key}?${q}`)
            .then(async res => {
                if (id !== run) return;
                results[m.key] = res.ok ? { state: 'ok', row: m.read((await res.json()) as never) } : { state: 'error' };
            })
            .catch(() => { if (id === run) results[m.key] = { state: 'error' }; });
    }
}, { immediate: true });

const rows = computed(() => visible.value.map(m => ({ ...m, state: results[m.key]?.state ?? 'loading', ...(results[m.key]?.row ?? { big: '', unit: '', sub: '', fact: '' }) })));
</script>

<style scoped>
.om-card { border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); overflow: hidden; }
.om-head { display: flex; align-items: center; height: 3rem; padding: 0 1.25rem; }
.om-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 1.5rem; gap: 0.25rem 1rem; align-items: center; padding: 0.75rem 1.25rem; border-top: 1px solid var(--border-color); }
.om-row > :nth-child(3) { grid-column: 1 / 3; }
.om-row:hover { background: color-mix(in srgb, var(--text) 3%, transparent); }
@media (min-width: 900px) {
    .om-row { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.4fr) 1.5rem; }
    .om-row > :nth-child(3) { grid-column: auto; }
}
</style>
