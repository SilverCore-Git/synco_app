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
        aria-labelledby="vc-title"
    >
        <div v-if="isLittleScreen" class="flex justify-center pt-2 bg-(--bg2) rounded-t-2xl" aria-hidden="true">
            <span class="w-10 h-1.5 rounded-full bg-(--text)/15" />
        </div>

        <!-- En-tête : 56 px comme celui du salon (ThreadLayout.vue), qu'il prolonge ; même gabarit que la barre des
             membres (UsersBar.vue), dont il reprend aussi le bouton qui referme le panneau. -->
        <header class="shrink-0 h-14 px-4 flex items-center gap-3 border-b border-(--border-color) bg-(--bg2)">
            <div class="flex-1 min-w-0">
                <h2 id="vc-title" class="text-sm font-semibold text-(--text)">Appel en cours</h2>
                <p class="flex items-center gap-1.5 text-xs text-(--text2) tabular-nums">
                    <!-- Point fixe : la pastille en haut de l'appel porte déjà la seule pulsation de l'écran. -->
                    <span v-if="status === 'active'" class="h-2 w-2 shrink-0 rounded-full" :class="transcript?.paused ? 'bg-amber-500' : 'bg-red-500'" aria-hidden="true" />
                    <span class="truncate">{{ statusLine }}</span>
                </p>
            </div>
            <!-- Le groupe ⋯ / Transcription / Membres de l'en-tête du salon passe ici quand le panneau est ouvert : les
                 deux en-têtes forment une seule ligne, les boutons toujours à son extrémité droite. -->
            <VoiceHeaderActions v-if="panelThread" :thread="panelThread" class="shrink-0" />
        </header>

        <div class="shrink-0 flex gap-5 px-4 border-b border-(--border-color)" role="tablist" aria-label="Barre de l'appel">
            <button
                v-for="t in tabs" :key="t.id" type="button" role="tab"
                :id="`vc-tab-${t.id}`" :aria-selected="tab === t.id" :aria-controls="`vc-pane-${t.id}`"
                @click="tab = t.id"
                class="relative h-10 inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
                :class="tab === t.id ? 'text-(--text)' : 'text-(--text2) hover:text-(--text)'"
            >
                <span v-if="t.live" class="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden="true" />
                {{ t.label }}<span v-if="t.count" class="text-(--text2) tabular-nums">{{ t.count }}</span>
                <span v-if="tab === t.id" class="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-(--text)" aria-hidden="true" />
            </button>
        </div>

        <VoiceParticipants v-if="tab === 'people'" id="vc-pane-people" role="tabpanel" aria-labelledby="vc-tab-people" />

        <div v-else-if="tab === 'transcript'" id="vc-pane-transcript" role="tabpanel" aria-labelledby="vc-tab-transcript" class="flex-1 min-h-0 flex flex-col">
            <!-- En cours / Précédentes : un sélecteur discret plutôt qu'un quatrième onglet (la barre fait 320 px). -->
            <div v-if="previous.length" class="shrink-0 flex gap-1 px-3 pt-2" role="group" aria-label="Transcriptions">
                <button
                    v-for="v in TRANSCRIPT_VIEWS" :key="v.id" type="button"
                    @click="transcriptView = v.id"
                    :aria-pressed="transcriptView === v.id"
                    class="h-7 px-2.5 rounded-lg text-xs font-medium transition-colors"
                    :class="transcriptView === v.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:text-(--text)'"
                >
                    {{ v.label }}<span v-if="v.id === 'previous'" class="ml-1 text-(--text2) tabular-nums">{{ previous.length }}</span>
                </button>
            </div>
            <TranscriptLive v-if="transcriptView === 'live'" @show-previous="transcriptView = 'previous'" />
            <TranscriptHistory v-else />
        </div>

        <VoiceCallAi v-else id="vc-pane-ai" role="tabpanel" aria-labelledby="vc-tab-ai" />
    </aside>
    </Transition>
</template>

<script setup lang="ts">
// Barre de l'appel : montée dans OrgLayout à gauche de la barre des membres, son en-tête dans le prolongement de celui
// du salon vocal. Trois onglets : Participants (liste, et actions pour soi ou de modération), Transcription (en cours
// et précédentes) et Synco AI (une conversation qui reçoit le contexte de l'appel).
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { isLittleScreen } from '@/assets/var';
import isDesktopApp from '@/assets/isDesktopApp';
import useLiveKit from '@/composables/useLiveKit';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import TranscriptLive from './transcript/TranscriptLive.vue';
import TranscriptHistory from './transcript/TranscriptHistory.vue';
import VoiceParticipants from './VoiceParticipants.vue';
import VoiceCallAi from './VoiceCallAi.vue';
import VoiceHeaderActions from './VoiceHeaderActions.vue';
import { useVoicePanelHere } from './useVoicePanelHere';

const { transcript, previous, togglePanel } = useCallTranscription();
const { allParticipants } = useLiveKit();
const { animationsEnabled } = useMotion();
const { shown, thread: panelThread } = useVoicePanelHere();

const status = computed(() => transcript.value?.status ?? null);

type Tab = 'people' | 'transcript' | 'ai';
const tab = ref<Tab>('people');
const tabs = computed(() => [
    { id: 'people' as const, label: 'Participants', count: 0, live: false },
    { id: 'transcript' as const, label: 'Transcription', count: 0, live: status.value === 'active' },
    { id: 'ai' as const, label: 'Synco AI', count: 0, live: false },
]);
const TRANSCRIPT_VIEWS = [{ id: 'live', label: 'En cours' }, { id: 'previous', label: 'Précédentes' }] as const;
const transcriptView = ref<'live' | 'previous'>('live');

// Une transcription démarre (ici ou par quelqu'un d'autre) : la barre s'ouvre sur elle (useCallTranscription l'ouvre).
watch(() => transcript.value?.transcriptId, (id) => {
    if (id && status.value === 'active') { tab.value = 'transcript'; transcriptView.value = 'live'; }
});

// --- Durée de la transcription, et ligne d'état de l'en-tête ---------------------------------------------------------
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
    const n = allParticipants.value.length;
    const people = `${n} participant${n > 1 ? 's' : ''}`;
    if (status.value === 'active' && transcript.value!.paused) return `${people} · transcription en pause`;
    if (status.value === 'active') return `${people} · transcription ${clock(now.value - transcript.value!.startedAtMs)}`;
    if (status.value === 'finalizing') return `${people} · enregistrement de la transcription…`;
    return people;
});
</script>

<style scoped>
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
