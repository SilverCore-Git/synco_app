<template>

    <div
        ref="rootEl"
        tabindex="-1"
        class="flex items-center gap-2 w-full min-w-0 h-9 outline-none"
        @keydown="onKeydown"
    >

        <button
            type="button"
            class="shrink-0 w-8 h-8 flex items-center justify-center rounded-md text-(--text2) hover:text-red-400 hover:bg-red-400/10 transition-colors disabled:opacity-40"
            title="Supprimer l'enregistrement (Échap)"
            aria-label="Supprimer l'enregistrement"
            :disabled="phase === 'sending'"
            @click="discard"
        >
            <i class="bi bi-trash3" />
        </button>

        <!-- Démarrage du micro -->
        <template v-if="phase === 'starting'">
            <div class="w-4 h-4 shrink-0 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
            <span class="text-sm text-(--text2) truncate">Ouverture du micro…</span>
        </template>

        <!-- Enregistrement en cours ou en pause -->
        <template v-else-if="phase === 'recording' || phase === 'paused'">
            <span
                class="shrink-0 w-2.5 h-2.5 rounded-full"
                :class="phase === 'recording' ? 'bg-red-500 animate-pulse' : 'bg-(--text2)'"
                aria-hidden="true"
            />
            <span class="shrink-0 text-sm tabular-nums text-(--text)" aria-live="off">
                {{ formatVoiceDuration(elapsed) }}<span class="text-(--text2)"> / {{ maxLabel }}</span>
            </span>
            <!-- Piste sur toute la largeur : les niveaux les plus récents à droite, des points en attente à gauche. -->
            <div ref="trackEl" class="flex-1 min-w-0 flex items-center justify-end gap-[2px] h-7 overflow-hidden" aria-hidden="true">
                <span
                    v-for="(level, i) in visibleLevels"
                    :key="i"
                    class="w-[3px] shrink-0 rounded-full"
                    :class="level === null ? 'bg-(--text)/15' : phase === 'recording' ? 'bg-(--primary)' : 'bg-(--text)/25'"
                    :style="{ height: `${level === null ? 12 : Math.max(12, level * 100)}%` }"
                />
            </div>
            <button
                type="button"
                class="shrink-0 w-8 h-8 flex items-center justify-center rounded-md text-(--text2) hover:text-(--primary) hover:bg-(--primary)/10 transition-colors"
                :title="phase === 'recording' ? 'Mettre en pause' : 'Reprendre l\'enregistrement'"
                :aria-label="phase === 'recording' ? 'Mettre en pause' : 'Reprendre l\'enregistrement'"
                @click="togglePause"
            >
                <i class="bi" :class="phase === 'recording' ? 'bi-pause-fill' : 'bi-mic-fill'" />
            </button>
            <button
                type="button"
                class="shrink-0 w-8 h-8 flex items-center justify-center rounded-md text-(--text2) hover:text-(--primary) hover:bg-(--primary)/10 transition-colors"
                title="Arrêter et réécouter (Entrée)"
                aria-label="Arrêter et réécouter"
                @click="finish"
            >
                <i class="bi bi-stop-fill text-lg" />
            </button>
        </template>

        <!-- Réécoute avant l'envoi -->
        <template v-else-if="phase === 'review' || phase === 'sending'">
            <button
                type="button"
                class="shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-(--primary)/15 text-(--primary) hover:bg-(--primary)/25 transition-colors"
                :title="playing ? 'Pause' : 'Réécouter'"
                :aria-label="playing ? 'Pause' : 'Réécouter'"
                @click="togglePlayback"
            >
                <i class="bi" :class="playing ? 'bi-pause-fill' : 'bi-play-fill'" />
            </button>
            <VoiceWaveform
                class="flex-1"
                :peaks="recorded?.peaks ?? []"
                :progress="playProgress"
                seekable
                :step="recorded && recorded.durationMs > 0 ? 5000 / recorded.durationMs : 0.05"
                :value-text="`${formatVoiceDuration(playProgress * (recorded?.durationMs ?? 0))} sur ${formatVoiceDuration(recorded?.durationMs ?? 0)}`"
                @seek="seek"
            />
            <span class="shrink-0 text-sm tabular-nums text-(--text2)">
                {{ formatVoiceDuration(playing || playProgress > 0 ? playProgress * (recorded?.durationMs ?? 0) : (recorded?.durationMs ?? 0)) }}
            </span>
            <button
                type="button"
                class="shrink-0 w-8 h-8 flex items-center justify-center rounded-md text-(--primary) hover:bg-(--primary)/10 transition-colors disabled:opacity-50"
                title="Envoyer le vocal (Entrée)"
                aria-label="Envoyer le vocal"
                :disabled="phase === 'sending'"
                @click="send"
            >
                <i v-if="phase === 'sending'" class="bi bi-arrow-repeat animate-spin" />
                <i v-else class="bi bi-send-fill" />
            </button>
            <audio ref="audioEl" :src="previewUrl ?? undefined" preload="auto" class="hidden" @ended="onEnded" @pause="playing = false" @play="playing = true" />
        </template>

    </div>

</template>

<script setup lang="ts">

// Barre d'enregistrement d'un message vocal, à la place du champ de texte (ThreadTextarea, prop `voice`). Elle démarre le
// micro dès son affichage ; Entrée arrête puis envoie, Échap arrête puis supprime. Le parent reçoit un `File` prêt à
// partir comme pièce jointe (createVoiceFile), ou `cancel`.

import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useToast } from '@/composables/useToast';
import { getVoicePrefs } from '@/assets/utils/voicePrefs';
import { VOICE_MAX_DURATION_MS, formatVoiceDuration } from '@/services/voice/voiceFormat';
import { VoiceRecorder, VoiceRecorderError, type RecordedVoice, type VoiceEngine } from '@/services/voice/voiceRecorder';
import { createVoiceFile } from '@/services/voice/voiceNotes';
import VoiceWaveform from './VoiceWaveform.vue';

const props = defineProps<{ engine: VoiceEngine }>();

const emit = defineEmits<{
    (e: 'send', file: File): void;
    (e: 'cancel'): void;
}>();

type Phase = 'starting' | 'recording' | 'paused' | 'review' | 'sending';

/** Pas d'une barre de la piste : 3 px de barre et 2 px d'espace. */
const BAR_PITCH = 5;
/** Niveaux gardés pour la piste (au-delà de ce qu'un écran large affiche). */
const LIVE_HISTORY = 600;
const toast = useToast();
const maxLabel = formatVoiceDuration(VOICE_MAX_DURATION_MS);

const rootEl = ref<HTMLElement | null>(null);
const audioEl = ref<HTMLAudioElement | null>(null);
const trackEl = ref<HTMLElement | null>(null);
const barCount = ref(48);
const phase = ref<Phase>('starting');
const elapsed = ref(0);
const liveLevels = ref<number[]>([]);
const recorded = shallowRef<RecordedVoice | null>(null);
const previewUrl = ref<string | null>(null);
const playing = ref(false);
const playPosition = ref(0);

let recorder: VoiceRecorder | null = null;
let clock: ReturnType<typeof setInterval> | null = null;
let frame = 0;
let disposed = false;

// Autant de barres que la piste en contient ; tant que l'enregistrement est court, des points (null) complètent à gauche.
const visibleLevels = computed<(number | null)[]>(() => {
    const shown = liveLevels.value.slice(-barCount.value);
    return [...new Array<null>(Math.max(0, barCount.value - shown.length)).fill(null), ...shown];
});

let trackObserver: ResizeObserver | null = null;
watch(trackEl, (el) => {
    trackObserver?.disconnect();
    trackObserver = null;
    if (!el) return;
    const measure = () => { barCount.value = Math.max(8, Math.floor((el.clientWidth + 2) / BAR_PITCH)); };
    measure();
    trackObserver = new ResizeObserver(measure);
    trackObserver.observe(el);
});

const playProgress = computed(() => {
    const total = (recorded.value?.durationMs ?? 0) / 1000;
    return total > 0 ? Math.min(1, playPosition.value / total) : 0;
});

const start = async () => {
    recorder = new VoiceRecorder(props.engine, {
        onLevel: (level) => {
            const next = liveLevels.value.length >= LIVE_HISTORY ? liveLevels.value.slice(1) : liveLevels.value.slice();
            next.push(level);
            liveLevels.value = next;
        },
        onLimit: () => {
            toast.show(`Durée maximale atteinte (${maxLabel}) : réécoutez puis envoyez.`, 'info', 5000);
            finish();
        },
    });
    try {
        await recorder.start(getVoicePrefs().micDeviceId);
    } catch (e) {
        if (disposed) return;
        toast.show(e instanceof VoiceRecorderError ? e.message : "L'enregistrement n'a pas pu démarrer.", 'error', 6000);
        emit('cancel');
        return;
    }
    if (disposed) { recorder.cancel(); return; }
    phase.value = 'recording';
    clock = setInterval(() => { elapsed.value = recorder?.elapsedMs ?? 0; }, 200);
    await nextTick();
    rootEl.value?.focus();
};

const togglePause = () => {
    if (!recorder) return;
    if (phase.value === 'recording') { recorder.pause(); phase.value = 'paused'; }
    else if (phase.value === 'paused') { recorder.resume(); phase.value = 'recording'; }
    elapsed.value = recorder.elapsedMs;
};

const stopClock = () => {
    if (clock) clearInterval(clock);
    clock = null;
};

/** Arrête l'enregistrement et passe à la réécoute. */
const finish = async () => {
    if (!recorder || (phase.value !== 'recording' && phase.value !== 'paused')) return;
    stopClock();
    try {
        const result = await recorder.stop();
        if (disposed) return;
        if (result.durationMs < 500) {
            toast.show('Enregistrement trop court.', 'warning');
            emit('cancel');
            return;
        }
        recorded.value = result;
        previewUrl.value = URL.createObjectURL(result.blob);
        phase.value = 'review';
        await nextTick();
        rootEl.value?.focus();
    } catch (e) {
        if (disposed) return;
        toast.show(e instanceof VoiceRecorderError ? e.message : "L'enregistrement n'a pas pu être terminé.", 'error', 6000);
        emit('cancel');
    }
};

const tick = () => {
    if (audioEl.value) playPosition.value = audioEl.value.currentTime;
    if (playing.value) frame = requestAnimationFrame(tick);
};

const togglePlayback = async () => {
    const el = audioEl.value;
    if (!el) return;
    if (el.paused) {
        try {
            await el.play();
            frame = requestAnimationFrame(tick);
        } catch {
            toast.show('Lecture impossible sur cet appareil.', 'error');
        }
    } else {
        el.pause();
    }
};

const seek = (fraction: number) => {
    const el = audioEl.value;
    const total = (recorded.value?.durationMs ?? 0) / 1000;
    if (!el || total <= 0) return;
    el.currentTime = fraction * total;
    playPosition.value = el.currentTime;
};

const onEnded = () => {
    playing.value = false;
    playPosition.value = 0;
};

const send = async () => {
    if (!recorded.value || phase.value !== 'review') return;
    audioEl.value?.pause();
    phase.value = 'sending';
    try {
        emit('send', await createVoiceFile(recorded.value));
    } catch (e) {
        console.error('[VoiceRecorderBar] préparation du vocal impossible', e);
        toast.show("Le vocal n'a pas pu être préparé.", 'error');
        phase.value = 'review';
    }
};

const discard = () => {
    recorder?.cancel();
    emit('cancel');
};

const onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (phase.value === 'recording' || phase.value === 'paused') finish();
        else if (phase.value === 'review') send();
    } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        discard();
    } else if (e.key === ' ' && e.target === rootEl.value) {
        e.preventDefault();
        if (phase.value === 'review') togglePlayback();
        else togglePause();
    }
};

onMounted(start);

onBeforeUnmount(() => {
    disposed = true;
    trackObserver?.disconnect();
    stopClock();
    cancelAnimationFrame(frame);
    if (recorder && recorder.state !== 'finished') recorder.cancel();
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
});

</script>
