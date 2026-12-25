<template>

    <div ref="rootEl" class="w-full sm:w-96 max-w-full">

        <!-- Lecture du manifeste chiffré : cadre à la taille finale, sans saut de mise en page -->
        <div
            v-if="meta === undefined"
            class="flex items-center gap-2 p-2 rounded-lg border border-(--border-color) bg-(--text)/3"
            title="Déchiffrement…"
        >
            <div class="w-8 h-8 shrink-0 rounded-full bg-(--text)/5" />
            <div class="flex-1 h-7 rounded bg-(--text)/5 animate-pulse" />
            <div class="w-9 h-3.5 shrink-0 rounded bg-(--text)/5" />
        </div>

        <div v-else-if="meta" class="flex flex-col gap-1.5 p-2 rounded-lg border border-(--border-color) bg-(--text)/3">

            <div class="flex items-center gap-2 min-w-0">

                <button
                    type="button"
                    class="shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-(--primary) text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                    :title="playing ? 'Pause' : 'Écouter'"
                    :aria-label="playing ? 'Pause' : 'Écouter le message vocal'"
                    :disabled="state === 'loading'"
                    @click="togglePlayback"
                >
                    <span v-if="state === 'loading'" class="w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    <i v-else class="bi text-base" :class="playing ? 'bi-pause-fill' : 'bi-play-fill'" />
                </button>

                <VoiceWaveform
                    class="flex-1"
                    :peaks="meta.peaks"
                    :progress="progress"
                    seekable
                    :step="meta.durationMs > 0 ? 5000 / meta.durationMs : 0.05"
                    :value-text="`${formatVoiceDuration(position * 1000)} sur ${formatVoiceDuration(meta.durationMs)}`"
                    @seek="seek"
                />

                <span class="shrink-0 text-xs tabular-nums text-(--text2) min-w-9 text-right">
                    {{ formatVoiceDuration(playing || position > 0 ? position * 1000 : meta.durationMs) }}
                </span>

                <button
                    type="button"
                    class="shrink-0 h-6 px-1.5 rounded-md text-xs font-medium tabular-nums text-(--text2) hover:text-(--primary) hover:bg-(--primary)/10 transition-colors"
                    title="Vitesse de lecture"
                    :aria-label="`Vitesse de lecture : ${rateLabel}`"
                    @click="cycleRate"
                >
                    {{ rateLabel }}
                </button>

                <button
                    type="button"
                    class="shrink-0 p-1.5 rounded-md hover:bg-(--primary)/20 text-(--text2) hover:text-(--primary) transition-colors"
                    title="Télécharger"
                    aria-label="Télécharger le message vocal"
                    @click="download"
                >
                    <i class="bi bi-download" />
                </button>

            </div>

            <p v-if="state === 'error'" class="flex items-center gap-1.5 text-[11px] text-red-400">
                <i class="bi bi-exclamation-circle" />
                <span class="truncate">{{ errorMessage }}</span>
                <button type="button" class="ml-auto text-(--text2) hover:text-(--primary) hover:underline" @click="retry">Réessayer</button>
            </p>

            <!-- Transcription locale, à la demande (politique voice_note_transcription) -->
            <template v-if="canTranscribe">
                <p v-if="transcript !== null" class="px-1 text-sm leading-relaxed text-(--text) whitespace-pre-line wrap-break-word">
                    {{ transcript || 'Aucune parole reconnue.' }}
                </p>
                <p v-if="transcribing && partialTranscript" class="px-1 text-sm leading-relaxed text-(--text) whitespace-pre-line wrap-break-word">
                    {{ partialTranscript }}
                </p>
                <div v-if="transcript === null" class="flex items-center gap-2 px-1 min-h-6">
                    <template v-if="transcribing">
                        <span class="w-3 h-3 shrink-0 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
                        <span class="text-xs text-(--text2) truncate">
                            {{ voiceModelProgress !== null && engineWhere === 'device' ? `Téléchargement du modèle de transcription… ${Math.round(voiceModelProgress)} %` : transcribingLabel }}
                        </span>
                    </template>
                    <template v-else>
                        <button
                            type="button"
                            class="flex items-center gap-1.5 text-xs font-medium text-(--text2) hover:text-(--primary) transition-colors"
                            :title="transcribeTitle"
                            @click="transcribe"
                        >
                            <i class="bi bi-text-paragraph" />
                            Transcrire
                        </button>
                        <span v-if="transcriptError" class="text-[11px] text-red-400 truncate">{{ transcriptError }}</span>
                    </template>
                </div>
            </template>

            <audio
                ref="audioEl"
                :src="url ?? undefined"
                preload="auto"
                class="hidden"
                @play="onPlay"
                @pause="playing = false"
                @ended="onEnded"
                @error="onMediaError"
            />

        </div>

    </div>

</template>

<script setup lang="ts">

// Lecteur d'un message vocal dans un message (salon ou MP). L'onde et la durée viennent du manifeste chiffré, lu sans
// télécharger l'audio ; l'audio n'est téléchargé et déchiffré qu'à la première écoute. Un seul vocal joue à la fois.
// Si la pièce jointe n'est finalement pas un vocal (manifeste sans `voice`), `not-voice` : le parent l'affiche en fichier.

import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { StoredFile } from '@/types/types';
import { downloadFile, saveObjectUrl } from '@/assets/utils/downloadFile';
import { MediaPreviewError } from '@/assets/utils/mediaPreview';
import { formatVoiceDuration, type VoiceMeta } from '@/services/voice/voiceFormat';
import { readVoiceMeta, voiceMediaCache } from '@/services/voice/voiceNotes';
import { claimVoicePlayback, releaseVoicePlayback } from '@/services/voice/voicePlayback';
import { cachedTranscript, onVoiceTranscriptPartial, transcribeVoiceNote, voiceEngineTarget, voiceModelProgress, voiceTranscriptionAllowed } from '@/services/voice/voiceTranscription';
import { STT_PROVIDERS, type SttProviderId } from '@/services/transcription/sttProviders';
import { engineErrorMessage, type EngineLocation } from '@/services/transcription/speechEngine';
import { SttEngineError } from '@/services/transcription/remoteEngines';
import { openedOrg } from '@/assets/var';
import VoiceWaveform from './VoiceWaveform.vue';

const props = defineProps<{ file: StoredFile }>();
const emit = defineEmits<{ (e: 'not-voice'): void }>();

type State = 'idle' | 'loading' | 'ready' | 'error';

const RATES = [1, 1.5, 2] as const;
const RATE_KEY = 'synco:voiceNoteRate';

const rootEl = ref<HTMLElement | null>(null);
const audioEl = ref<HTMLAudioElement | null>(null);
/** undefined : manifeste en cours de lecture ; null : pas un vocal. */
const meta = ref<VoiceMeta | null | undefined>(undefined);
const state = ref<State>('idle');
const url = ref<string | null>(null);
const playing = ref(false);
const position = ref(0);
const errorMessage = ref('');
const rate = ref<number>(readRate());
const audioMime = ref('audio/ogg');

let holdsReference = false;
let disposed = false;
let frame = 0;

function readRate(): number {
    const stored = Number(localStorage.getItem(RATE_KEY));
    return (RATES as readonly number[]).includes(stored) ? stored : 1;
}

const rateLabel = computed(() => `${String(rate.value).replace('.', ',')}×`);
const progress = computed(() => {
    const total = (meta.value?.durationMs ?? 0) / 1000;
    return total > 0 ? Math.min(1, position.value / total) : 0;
});

const loadAudioBlob = async (): Promise<string> => {
    if (url.value) return url.value;
    const media = await voiceMediaCache.acquire(props.file.id);
    if (disposed) { voiceMediaCache.release(props.file.id); throw new Error('démonté'); }
    holdsReference = true;
    audioMime.value = media.mimeType;
    url.value = media.url;
    return media.url;
};

const ensureLoaded = async (): Promise<boolean> => {
    if (state.value === 'ready') return true;
    state.value = 'loading';
    try {
        await loadAudioBlob();
        state.value = 'ready';
        // Laisse le temps à l'élément <audio> de prendre la nouvelle source.
        await new Promise((r) => requestAnimationFrame(r));
        return true;
    } catch (e) {
        if (disposed) return false;
        console.error('[VoiceMessage] chargement impossible', e);
        errorMessage.value = e instanceof MediaPreviewError ? e.message : 'Impossible de charger ce message vocal';
        state.value = 'error';
        return false;
    }
};

const tick = () => {
    if (audioEl.value) position.value = audioEl.value.currentTime;
    if (playing.value) frame = requestAnimationFrame(tick);
};

const togglePlayback = async () => {
    if (playing.value) { audioEl.value?.pause(); return; }
    if (!(await ensureLoaded())) return;
    const el = audioEl.value;
    if (!el) return;
    el.playbackRate = rate.value;
    claimVoicePlayback(el);
    try {
        await el.play();
    } catch (e) {
        console.error('[VoiceMessage] lecture impossible', e);
        onMediaError();
    }
};

const onPlay = () => {
    playing.value = true;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(tick);
};

const onEnded = () => {
    playing.value = false;
    position.value = 0;
    rootEl.value?.dispatchEvent(new CustomEvent('voice-note-ended', { bubbles: true, detail: { fileId: props.file.id } }));
};

const seek = async (fraction: number) => {
    const total = (meta.value?.durationMs ?? 0) / 1000;
    if (total <= 0) return;
    position.value = fraction * total;
    if (state.value !== 'ready' && !(await ensureLoaded())) return;
    if (audioEl.value) audioEl.value.currentTime = fraction * total;
};

const cycleRate = () => {
    const i = (RATES as readonly number[]).indexOf(rate.value);
    rate.value = RATES[(i + 1) % RATES.length]!;
    localStorage.setItem(RATE_KEY, String(rate.value));
    if (audioEl.value) audioEl.value.playbackRate = rate.value;
};

const onMediaError = () => {
    if (!url.value) return;
    playing.value = false;
    errorMessage.value = 'Format non lisible sur cet appareil';
    state.value = 'error';
};

const retry = () => {
    state.value = 'idle';
    togglePlayback();
};

const download = async () => {
    try {
        saveObjectUrl(await loadAudioBlob(), `message-vocal.${extensionOf(audioMime.value)}`);
    } catch {
        downloadFile(props.file.id);
    }
};

const extensionOf = (mime: string) => (mime === 'audio/webm' ? 'webm' : mime === 'audio/mp4' ? 'm4a' : 'ogg');

// --- Transcription ----------------------------------------------------------
const canTranscribe = ref(false);
const transcript = ref<string | null>(null);
const transcribing = ref(false);
const transcriptError = ref('');
/** Texte déjà reconnu pendant une transcription en cours (tranche par tranche). */
const partialTranscript = ref('');
let stopPartial: (() => void) | null = null;

/** Où part la voix avec le moteur des vocaux : annoncé sur le bouton, avant de cliquer. */
const engineWhere = ref<EngineLocation>('device');
const engineProvider = ref<SttProviderId>('local');
const transcribeTitle = computed(() => engineWhere.value === 'device'
    ? "Mettre ce vocal en texte, sur cet appareil : rien n'est envoyé"
    : engineWhere.value === 'org'
        ? "Mettre ce vocal en texte : l'audio est envoyé au serveur de transcription de votre organisation"
        : `Mettre ce vocal en texte : l'audio est envoyé à ${STT_PROVIDERS[engineProvider.value].name} (${STT_PROVIDERS[engineProvider.value].origin ?? 'cloud'}) par le serveur de Synco${STT_PROVIDERS[engineProvider.value].outsideEu ? ', hors de l\'Union européenne' : ''}`);
const transcribingLabel = computed(() => (engineWhere.value === 'device' ? 'Transcription sur cet appareil…' : `Transcription par ${STT_PROVIDERS[engineProvider.value].name}…`));

const transcribe = async () => {
    if (transcribing.value) return;
    transcribing.value = true;
    transcriptError.value = '';
    partialTranscript.value = '';
    stopPartial = onVoiceTranscriptPartial(props.file.id, (text) => { partialTranscript.value = text; });
    try {
        const text = await transcribeVoiceNote(props.file.id, async () => {
            const blobUrl = await loadAudioBlob();
            return (await fetch(blobUrl)).blob();
        }, openedOrg.value?.id ?? '');
        if (!disposed) transcript.value = text;
    } catch (e) {
        if (disposed) return;
        console.error('[VoiceMessage] transcription impossible', e);
        transcriptError.value = e instanceof SttEngineError ? engineErrorMessage(e.code)
            : engineWhere.value === 'device' ? 'Transcription impossible sur cet appareil.' : 'Transcription impossible pour le moment.';
    } finally {
        stopPartial?.();
        stopPartial = null;
        transcribing.value = false;
    }
};

/** Autre lecteur qui demande à jouer celui-ci (enchaînement des vocaux). */
const playFromStart = () => {
    position.value = 0;
    if (audioEl.value) audioEl.value.currentTime = 0;
    togglePlayback();
};

defineExpose({ playFromStart });

onMounted(async () => {
    try {
        const voice = await readVoiceMeta(props.file.id);
        if (disposed) return;
        meta.value = voice;
        if (!voice) { emit('not-voice'); return; }
        const [allowed, known, target] = await Promise.all([voiceTranscriptionAllowed(openedOrg.value?.id), cachedTranscript(props.file.id), voiceEngineTarget(openedOrg.value?.id)]);
        if (disposed) return;
        canTranscribe.value = allowed;
        if (target) { engineWhere.value = target.location; engineProvider.value = target.provider; }
        if (known !== undefined) transcript.value = known;
    } catch (e) {
        if (disposed) return;
        console.error('[VoiceMessage] manifeste illisible', e);
        meta.value = null;
        emit('not-voice');
    }
});

onBeforeUnmount(() => {
    disposed = true;
    stopPartial?.();
    cancelAnimationFrame(frame);
    if (audioEl.value) releaseVoicePlayback(audioEl.value);
    if (holdsReference) voiceMediaCache.release(props.file.id);
});

</script>
