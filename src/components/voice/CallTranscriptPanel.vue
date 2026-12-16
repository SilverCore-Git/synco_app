<template>
    <Transition name="fade">
        <div
            v-if="shown && isLittleScreen"
            @click="togglePanel()"
            class="fixed inset-0 z-[51] bg-black/60 backdrop-blur-sm"
            aria-hidden="true"
        />
    </Transition>

    <Transition :name="isLittleScreen ? 'call-panel-sheet' : 'call-panel-side'" :css="animationsEnabled">
    <aside
        v-if="shown"
        class="flex flex-col bg-(--bg3) text-(--text) border-(--border-color)"
        :class="isLittleScreen
            ? 'fixed inset-x-0 bottom-0 z-[52] h-[75vh] rounded-t-2xl border-t shadow-2xl'
            : ['relative h-full w-80 xl:w-96 shrink-0 border-l', isDesktopApp() ? 'border-t' : '']"
        aria-labelledby="tr-title"
    >
        <div v-if="isLittleScreen" class="flex justify-center pt-2 bg-(--bg2) rounded-t-2xl" aria-hidden="true">
            <span class="w-10 h-1.5 rounded-full bg-(--text)/15" />
        </div>

        <!-- En-tête : 56 px comme celui du salon (ThreadLayout.vue), qu'il prolonge ; même gabarit que la barre des
             membres (UsersBar.vue), dont il reprend aussi le bouton qui referme le panneau. -->
        <header class="shrink-0 h-14 px-4 flex items-center gap-3 border-b border-(--border-color) bg-(--bg2)">
            <div class="flex-1 min-w-0">
                <h2 id="tr-title" class="text-sm font-semibold text-(--text)">Transcription</h2>
                <p class="flex items-center gap-1.5 text-xs text-(--text2) tabular-nums">
                    <!-- Point fixe : la pastille en haut de l'appel porte déjà la seule pulsation de l'écran. -->
                    <span v-if="status === 'active'" class="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
                    <span class="truncate">{{ statusLine }}</span>
                </p>
            </div>
            <button
                type="button"
                @click="togglePanel()"
                class="shrink-0 text-(--text) hover:text-(--text2) transition-colors"
                title="Masquer la transcription"
                aria-label="Masquer la transcription"
            >
                <i class="bi bi-layout-sidebar-inset-reverse" />
            </button>
        </header>

        <div class="shrink-0 flex gap-5 px-4 border-b border-(--border-color)" role="tablist" aria-label="Transcription">
            <button
                v-for="t in tabs" :key="t.id" type="button" role="tab"
                :id="`tr-tab-${t.id}`" :aria-selected="tab === t.id" :aria-controls="`tr-pane-${t.id}`"
                @click="tab = t.id"
                class="relative h-10 text-xs font-medium transition-colors"
                :class="tab === t.id ? 'text-(--text)' : 'text-(--text2) hover:text-(--text)'"
            >
                {{ t.label }}<span v-if="t.count" class="ml-1.5 text-(--text2) tabular-nums">{{ t.count }}</span>
                <span v-if="tab === t.id" class="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-(--text)" aria-hidden="true" />
            </button>
        </div>

        <!-- Direct -->
        <div v-if="tab === 'live'" id="tr-pane-live" role="tabpanel" aria-labelledby="tr-tab-live" class="flex-1 min-h-0 flex flex-col">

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
                <button v-if="previous.length" type="button" @click="tab = 'previous'" class="block text-xs font-medium text-(--primary) hover:underline">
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
                    <div v-if="status === 'active'" class="flex items-center gap-3">
                        <span class="flex-1 min-w-0 truncate text-(--text2)">Démarrée par {{ nameOf(transcript!.startedBy) }}</span>
                        <button v-if="canStop" type="button" @click="stop()" :disabled="busy" class="tr-btn tr-btn-danger">
                            <i class="bi bi-stop-fill" aria-hidden="true" />Arrêter
                        </button>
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

        <!-- Précédentes -->
        <TranscriptHistory v-else id="tr-pane-previous" role="tabpanel" aria-labelledby="tr-tab-previous" />
    </aside>
    </Transition>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { isLittleScreen } from '@/assets/var';
import isDesktopApp from '@/assets/isDesktopApp';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import TranscriptMyVoice from './transcript/TranscriptMyVoice.vue';
import TranscriptPeople from './transcript/TranscriptPeople.vue';
import TranscriptFeed from './transcript/TranscriptFeed.vue';
import TranscriptHistory from './transcript/TranscriptHistory.vue';
import { useTranscriptActions } from './transcript/useTranscriptActions';

const {
    transcript, lines, previous, panelOpen, canStart, canStop, busy, finalizeStatus, finalizedFolderId,
    callEncrypted, policyAllowed, panelAvailable, threadId, nameOf, start, stop, retryFinalize, togglePanel,
} = useCallTranscription();
const route = useRoute();
const { animationsEnabled } = useMotion();
const { openFolder, summarize, summarizing } = useTranscriptActions();

const status = computed(() => transcript.value?.status ?? null);
/**
 * Monté dans OrgLayout, à gauche de la barre des membres : il ne s'affiche que dans le salon de l'appel en cours
 * (c'est lui qu'il transcrit), quand il a quelque chose à montrer.
 */
const shown = computed(() => panelOpen.value && panelAvailable.value && !!threadId.value && route.params.threadId === threadId.value);
/** Un fil à afficher : la transcription en cours, ou celle qui vient de se terminer ici (ses phrases sont encore là). */
const hasFeed = computed(() => status.value === 'active' || status.value === 'finalizing' || (!!transcript.value && lines.value.length > 0));
const folderId = computed(() => (status.value === 'done' ? finalizedFolderId.value ?? transcript.value?.folderId ?? null : null));

type Tab = 'live' | 'previous';
const tab = ref<Tab>('live');
const tabs = computed(() => [
    { id: 'live' as const, label: 'Direct', count: 0 },
    { id: 'previous' as const, label: 'Précédentes', count: previous.value.length },
]);
// À l'ouverture : le direct s'il y a quelque chose à suivre ou à démarrer, sinon l'historique.
watch(panelOpen, (o) => { if (o) tab.value = hasFeed.value || canStart.value ? 'live' : 'previous'; }, { immediate: true });
// Une transcription démarre (ici ou par quelqu'un d'autre) : on la montre.
watch(() => transcript.value?.transcriptId, (id) => { if (id && status.value === 'active') tab.value = 'live'; });

// --- Durée qui défile, et ligne d'état de l'en-tête ------------------------------------------------------------------------
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;
watch(status, (s) => {
    if (s === 'active' && !timer) timer = setInterval(() => { now.value = Date.now(); }, 1000);
    if (s !== 'active' && timer) { clearInterval(timer); timer = null; }
}, { immediate: true });
onBeforeUnmount(() => { if (timer) clearInterval(timer); });

const two = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
const statusLine = computed(() => {
    const t = transcript.value;
    switch (status.value) {
        case 'active': return `En direct · ${clock(now.value - t!.startedAtMs)}`;
        case 'finalizing': return 'Enregistrement…';
        case 'done': return t?.endedAtMs ? `Terminée · ${clock(t.endedAtMs - t.startedAtMs)}` : 'Terminée';
        case 'lost': return 'Perdue';
        default: return canStart.value ? 'Aucune en cours' : 'Indisponible';
    }
});

/** Pourquoi on ne peut pas démarrer, dit simplement. */
const cannotStart = computed(() => {
    if (status.value === 'finalizing') return "La transcription précédente s'enregistre ; vous pourrez en démarrer une autre dans un instant.";
    if (!callEncrypted.value) return "Rejoignez l'appel pour démarrer une transcription.";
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

/* Ordinateur : comme les barres de Synco (threads-bar, barre des membres), la barre glisse vers la droite hors de
   l'écran et la place qu'elle occupait se replie (marge négative = sa largeur) — sans fondu. La rangée d'OrgLayout
   masque le débord. */
.call-panel-side-enter-active, .call-panel-side-leave-active {
    transition: margin-right 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}
.call-panel-side-enter-from, .call-panel-side-leave-to { margin-right: -20rem; }
@media (min-width: 1280px) {
    .call-panel-side-enter-from, .call-panel-side-leave-to { margin-right: -24rem; }
}

/* Écran étroit : la feuille du bas monte et redescend. */
.call-panel-sheet-enter-active, .call-panel-sheet-leave-active {
    transition: translate 0.38s cubic-bezier(0.32, 0.72, 0, 1);
}
.call-panel-sheet-enter-from, .call-panel-sheet-leave-to { translate: 0 100%; }
</style>
