<template>
    <section class="flex-1 min-h-0 overflow-y-auto" aria-label="Transcriptions précédentes">
        <!-- Chargement : la mise en page finale, chaque valeur remplacée par une barre grise à sa taille. -->
        <ul v-if="previousLoading && !previous.length" class="divide-y divide-(--border-color)" aria-busy="true">
            <li v-for="i in 3" :key="i" class="px-4 py-3 space-y-2">
                <div class="flex justify-between"><span class="h-4 w-36 rounded bg-(--text)/8" /><span class="h-4 w-12 rounded bg-(--text)/8" /></div>
                <span class="block h-3 w-28 rounded bg-(--text)/6" />
            </li>
        </ul>

        <p v-else-if="!previous.length" class="px-4 py-6 text-xs text-(--text2)">
            Aucune transcription de ce salon à laquelle vous avez participé.
        </p>

        <template v-else>
            <p class="px-4 pt-3 pb-1 text-[11px] text-(--text2)">
                {{ previous.length }} transcription{{ previous.length > 1 ? 's' : '' }} · réservées aux personnes présentes
            </p>
            <ul class="divide-y divide-(--border-color)">
                <li v-for="p in previous" :key="p.transcriptId" class="px-4 py-3">
                    <div class="flex items-baseline gap-2">
                        <p class="flex-1 min-w-0 truncate text-sm font-medium text-(--text)">{{ dayOf(p.startedAtMs) }}</p>
                        <span class="shrink-0 text-xs text-(--text2) tabular-nums">{{ durationOf(p) }}</span>
                    </div>
                    <p class="mt-0.5 text-xs text-(--text2)">
                        <template v-if="p.lost">
                            <span class="inline-flex items-center gap-1 px-1.5 h-[18px] mr-1 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-500 whitespace-nowrap">
                                <i class="bi bi-exclamation-circle" aria-hidden="true" />Perdue
                            </span>
                            Aucun appareil n'est revenu l'enregistrer ; les phrases ont été supprimées après 30 jours.
                        </template>
                        <template v-else>Démarrée par {{ nameOf(p.startedBy) }}</template>
                    </p>
                    <div v-if="!p.lost && p.folderId" class="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                        <button type="button" @click="openFolder(p.folderId!)" class="tr-link">
                            <i class="bi bi-folder2-open" aria-hidden="true" />Ouvrir
                        </button>
                        <button type="button" @click="summarize(p.folderId!, p.transcriptId)" :disabled="!!summarizing" class="tr-link">
                            <i class="bi bi-robot" aria-hidden="true" />{{ summarizing === p.transcriptId ? 'Ouverture…' : 'Résumer et extraire les tâches' }}
                        </button>
                    </div>
                </li>
            </ul>
        </template>
    </section>
</template>

<script setup lang="ts">
import { useCallTranscription } from '@/composables/useCallTranscription';
import { formatClock, formatDuration } from '@/services/callTranscript/markdown';
import type { TranscriptListItem } from '@/services/callTranscript/api';
import { useTranscriptActions } from './useTranscriptActions';

const { previous, previousLoading, nameOf } = useCallTranscription();
const { openFolder, summarize, summarizing } = useTranscriptActions();

/** « Aujourd'hui, 14:02 », « Hier, 09:30 », sinon « 12 décembre, 16:45 » (l'année si ce n'est pas celle-ci). */
function dayOf(ms: number): string {
    const d = new Date(ms);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const that = new Date(d); that.setHours(0, 0, 0, 0);
    const days = Math.round((today.getTime() - that.getTime()) / 86_400_000);
    const hour = formatClock(ms, false);
    if (days === 0) return `Aujourd'hui, ${hour}`;
    if (days === 1) return `Hier, ${hour}`;
    const sameYear = d.getFullYear() === today.getFullYear();
    return `${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })}, ${hour}`;
}
const durationOf = (p: TranscriptListItem): string => (p.endedAtMs ? formatDuration(p.endedAtMs - p.startedAtMs) : '—');
</script>

<style scoped>
@reference "@/style.css";

.tr-link {
    @apply inline-flex items-center gap-1.5 text-xs font-medium text-(--text) hover:text-(--primary) transition-colors disabled:opacity-50;
}
</style>
