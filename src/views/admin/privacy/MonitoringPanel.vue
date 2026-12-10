<template>
    <PrivacyPanel id="surveillance" icon="bi-activity" title="Surveillance des purges">
        <SkeletonRows v-if="jobs.loading.value && !jobs.data.value" :rows="4" />
        <div v-if="jobs.error.value" class="px-5 pb-5"><ErrorLine :message="jobs.error.value" /></div>
        <p v-if="jobs.data.value && jobs.data.value.length === 0" class="px-5 py-8 text-center text-sm text-(--text2)">Aucune tâche de purge enregistrée.</p>
        <div v-if="jobs.data.value && jobs.data.value.length > 0" class="overflow-x-auto">
            <table class="w-full">
                <caption class="sr-only">État des tâches de purge</caption>
                <thead>
                    <tr class="bg-(--bg2)/50">
                        <th scope="col" :class="UI.th">Tâche</th>
                        <th scope="col" :class="UI.th + ' hidden sm:table-cell'">Dernier succès</th>
                        <th scope="col" :class="UI.th + ' hidden md:table-cell text-right'">Supprimés</th>
                        <th scope="col" :class="UI.th + ' text-right'">Arriéré</th>
                        <th scope="col" :class="UI.th + ' hidden lg:table-cell'">Prochaine</th>
                        <th scope="col" :class="UI.th">État</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-(--text)/5">
                    <tr v-for="job in jobs.data.value" :key="job.jobId" :class="UI.row">
                        <td :class="UI.td">
                            <span class="font-bold">{{ labelOf(job) }}</span>
                            <p class="mt-0.5 text-xs text-(--text2) sm:hidden">{{ relativePast(job.lastSuccessAt) }}{{ job.consecutiveFailures > 0 ? ` (échec ×${job.consecutiveFailures})` : '' }}</p>
                        </td>
                        <td :class="UI.td + ' hidden sm:table-cell'">
                            {{ relativePast(job.lastSuccessAt) }}
                            <span v-if="job.consecutiveFailures > 0" class="text-red-500"> (échec ×{{ job.consecutiveFailures }})</span>
                        </td>
                        <td :class="UI.td + ' hidden md:table-cell text-right tabular-nums'">{{ formatCount(job.lastDeleted) }}</td>
                        <td :class="UI.td + ' text-right tabular-nums'">{{ formatCount(job.backlog) }}</td>
                        <td :class="UI.td + ' hidden lg:table-cell whitespace-nowrap'">{{ job.running ? '—' : relativeFuture(nextOf(job)) }}</td>
                        <td :class="UI.td"><PrivacyBadge :tone="stateOf(job).tone">{{ stateOf(job).label }}</PrivacyBadge></td>
                    </tr>
                </tbody>
            </table>
        </div>
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { formatCount, relativeFuture, relativePast, useResource, type JobStatus, type PrivacyAlert } from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import PrivacyBadge from './PrivacyBadge.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import SkeletonRows from './SkeletonRows.vue';
import { UI, usePrivacy } from './usePrivacy';

const props = defineProps<{ alerts: PrivacyAlert[] }>();
const { call, catalog } = usePrivacy();
const jobs = useResource(async () => (await call<{ jobs: JobStatus[] }>('/jobs')).jobs);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => { void jobs.load(); timer = setInterval(() => void jobs.load(), 60_000); });
onBeforeUnmount(() => clearInterval(timer));

const labelOf = (job: JobStatus): string => (job.dataTypeId && catalog.data.value?.dataTypes.find((t) => t.id === job.dataTypeId)?.label) || job.jobId;
const nextOf = (job: JobStatus): string | null => (job.lastStartedAt ? new Date(new Date(job.lastStartedAt).getTime() + job.intervalMs).toISOString() : null);

function stateOf(job: JobStatus): { tone: 'ok' | 'warn' | 'bad' | 'info'; label: string } {
    const mine = props.alerts.filter((a) => a.jobId === job.jobId);
    if (mine.some((a) => a.code === 'consecutive_failures' || a.code === 'no_success')) return { tone: 'bad', label: 'bloquée' };
    if (job.running) return { tone: 'info', label: 'en cours' };
    if (mine.some((a) => a.code === 'backlog_growing')) return { tone: 'warn', label: 'arriéré en hausse' };
    if (job.backlog > 0) return { tone: 'warn', label: 'rattrapage' };
    return { tone: 'ok', label: 'à jour' };
}
</script>
