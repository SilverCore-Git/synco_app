<template>
    <div class="flex-1 min-h-0 flex flex-col">
        <!-- Rien à suivre : on démarre d'ici, ou on dit pourquoi on ne peut pas. -->
        <div v-if="!hasFeed" class="px-4 py-5 space-y-3">
            <h3 class="text-sm font-medium text-(--text)">Transcrire cet appel</h3>
            <p class="text-xs text-(--text2) leading-relaxed">
                Chaque personne choisit si sa voix est transcrite. Le texte est produit sur chaque appareil, chiffré de bout en bout,
                puis rangé dans les fichiers du salon pour les personnes présentes.
            </p>
            <button v-if="canStart" type="button" @click="start()" :disabled="busy" class="tr-btn tr-btn-primary">
                <i class="bi bi-record-circle" aria-hidden="true" />Démarrer la transcription
            </button>
            <p v-else class="text-xs text-(--text)">{{ cannotStart }}</p>
            <button v-if="previous.length" type="button" @click="emit('show-previous')" class="block text-xs font-medium text-(--primary) hover:underline">
                Voir {{ previous.length > 1 ? `les ${previous.length} transcriptions précédentes` : 'la transcription précédente' }}
            </button>
        </div>

        <template v-else>
            <TranscriptMyVoice v-if="status === 'active'" />
            <div v-if="status === 'active'" class="mt-3 border-t border-(--border-color)">
                <TranscriptPeople />
            </div>
            <TranscriptFeed />

            <!-- Pied : l'action qui correspond à l'état de la transcription. -->
            <footer class="shrink-0 px-4 py-3 border-t border-(--border-color) bg-(--bg2) text-xs">
                <div v-if="status === 'active'" class="flex items-center gap-2">
                    <span class="flex-1 min-w-0 truncate" :class="isPaused ? 'text-(--text)' : 'text-(--text2)'">
                        <template v-if="isPaused"><i class="bi bi-pause-fill text-amber-500" aria-hidden="true" /> En pause</template>
                        <template v-else>Démarrée par {{ nameOf(transcript!.startedBy) }}</template>
                    </span>
                    <template v-if="canStop">
                        <button v-if="isPaused" type="button" @click="resume()" :disabled="busy" class="tr-btn tr-btn-primary" title="Reprendre la même transcription">
                            <i class="bi bi-play-fill" aria-hidden="true" />Reprendre
                        </button>
                        <button v-else type="button" @click="pause()" :disabled="busy" class="tr-btn" title="Mettre en pause pour tout l'appel">
                            <i class="bi bi-pause-fill" aria-hidden="true" />Pause
                        </button>
                        <button type="button" @click="stop()" :disabled="busy" class="tr-btn tr-btn-danger" title="Terminer et enregistrer dans les fichiers">
                            <i class="bi bi-stop-fill" aria-hidden="true" />Terminer
                        </button>
                    </template>
                </div>
                <div v-else-if="status === 'finalizing'" class="flex items-center gap-2">
                    <i
                        class="bi shrink-0"
                        :class="[finalizeStatus === 'error' ? 'bi-exclamation-circle text-amber-500' : 'bi-arrow-repeat text-(--text2)', { 'animate-spin': animationsEnabled && finalizeStatus !== 'error' }]"
                        aria-hidden="true"
                    />
                    <span class="flex-1 min-w-0 text-(--text)">
                        {{ finalizeStatus === 'error' ? "L'enregistrement dans les fichiers a échoué." : 'Enregistrement dans les fichiers…' }}
                    </span>
                    <button v-if="finalizeStatus === 'error'" type="button" @click="retryFinalize()" class="tr-btn">Réessayer</button>
                </div>
                <div v-else class="space-y-2">
                    <div class="flex items-center gap-3">
                        <p class="flex-1 min-w-0 flex items-center gap-1.5 text-(--text) truncate">
                            <i class="bi shrink-0" :class="status === 'lost' ? 'bi-exclamation-circle text-amber-500' : 'bi-check2 text-green-500'" aria-hidden="true" />
                            {{ status === 'lost' ? 'Perdue' : 'Enregistrée' }}
                        </p>
                        <button v-if="canStart" type="button" @click="start()" :disabled="busy" class="tr-btn shrink-0">
                            <i class="bi bi-record-circle" aria-hidden="true" />Nouvelle transcription
                        </button>
                    </div>
                    <div v-if="folderId" class="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <button type="button" @click="openFolder(folderId)" class="tr-link">
                            <i class="bi bi-folder2-open" aria-hidden="true" />Ouvrir
                        </button>
                        <button type="button" @click="summarize(folderId, transcript!.transcriptId)" :disabled="!!summarizing" class="tr-link">
                            <i class="bi bi-robot" aria-hidden="true" />{{ summarizing ? 'Ouverture…' : 'Résumer et extraire les tâches' }}
                        </button>
                    </div>
                </div>
            </footer>
        </template>
    </div>
</template>

<script setup lang="ts">
// Onglet « Transcription » de la barre de l'appel (VoiceCallPanel.vue) : démarrer, suivre le direct (ma voix, les
// participants, le fil), la pause et la reprise, puis l'arrêt, l'enregistrement et les suites (ouvrir, résumer).
import { computed } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import TranscriptMyVoice from './TranscriptMyVoice.vue';
import TranscriptPeople from './TranscriptPeople.vue';
import TranscriptFeed from './TranscriptFeed.vue';
import { useTranscriptActions } from './useTranscriptActions';

const emit = defineEmits<{ (e: 'show-previous'): void }>();

const {
    transcript, lines, previous, canStart, canStop, busy, finalizeStatus, finalizedFolderId,
    callEncrypted, policyAllowed, nameOf, start, stop, pause, resume, retryFinalize, isPaused,
} = useCallTranscription();
const { animationsEnabled } = useMotion();
const { openFolder, summarize, summarizing } = useTranscriptActions();

const status = computed(() => transcript.value?.status ?? null);
/** Un fil à afficher : la transcription en cours, ou celle qui vient de se terminer ici (ses phrases sont encore là). */
const hasFeed = computed(() => status.value === 'active' || status.value === 'finalizing' || (!!transcript.value && lines.value.length > 0));
const folderId = computed(() => (status.value === 'done' ? finalizedFolderId.value ?? transcript.value?.folderId ?? null : null));

/** Pourquoi on ne peut pas démarrer, dit simplement. */
const cannotStart = computed(() => {
    if (status.value === 'finalizing') return "La transcription précédente s'enregistre ; vous pourrez en démarrer une autre dans un instant.";
    if (!callEncrypted.value) return "Cet appel n'est pas chiffré de bout en bout : il ne peut pas être transcrit.";
    if (!policyAllowed.value) return "Votre organisation n'autorise pas la transcription des appels.";
    return 'La transcription ne peut pas démarrer pour le moment.';
});
</script>

<style scoped>
@reference "@/style.css";

.tr-btn {
    @apply inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors disabled:opacity-50;
}
.tr-btn-primary { @apply bg-(--primary) text-white hover:bg-(--primary)/90; }
.tr-btn-danger { @apply text-red-500 bg-red-500/10 hover:bg-red-500/20; }
.tr-link {
    @apply inline-flex items-center gap-1.5 text-xs font-medium text-(--text) hover:text-(--primary) transition-colors disabled:opacity-50;
}
</style>
