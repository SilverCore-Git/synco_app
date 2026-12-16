<template>
    <Transition name="voice-pill" :css="animationsEnabled" mode="out-in">
    <span
        v-if="status"
        :key="status"
        class="inline-flex items-center gap-1 px-1.5 h-4 rounded-full text-[9px] font-medium leading-none whitespace-nowrap"
        :class="CLASS[status]"
        :title="TITLE[status]"
    >
        <i class="bi text-[9px]" :class="ICON[status]" aria-hidden="true" />
        {{ LABEL[status] }}
    </span>
    </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { voiceStatusOf, type VoiceStatus } from '@/services/callTranscript/types';

const props = defineProps<{ userId: string }>();
const { transcript, participants } = useCallTranscription();
const { animationsEnabled } = useMotion();

const LABEL: Record<VoiceStatus, string> = { transcribed: 'transcrit', refused: 'non transcrit', pending: 'en attente', device_unable: 'non transcrit (appareil)' };
const TITLE: Record<VoiceStatus, string> = {
    transcribed: 'Sa voix est transcrite sur son appareil', refused: "Sa voix n'est pas transcrite (refus ou pause)", pending: "N'a pas encore répondu",
    device_unable: 'Son appareil ne peut pas transcrire sa voix',
};
const ICON: Record<VoiceStatus, string> = { transcribed: 'bi-check2', refused: 'bi-mic-mute', pending: 'bi-hourglass-split', device_unable: 'bi-cpu' };
const CLASS: Record<VoiceStatus, string> = {
    transcribed: 'bg-green-500/15 text-green-400', refused: 'bg-(--text)/15 text-(--text2)',
    pending: 'bg-amber-500/15 text-amber-400', device_unable: 'bg-(--text)/15 text-(--text2)',
};

const status = computed<VoiceStatus | null>(() => {
    const t = transcript.value;
    // En pause, personne n'est transcrit : pas de pastille.
    if (!t || t.status !== 'active' || t.paused) return null;
    return voiceStatusOf(participants.value[props.userId]);
});
</script>

<style scoped>
.voice-pill-enter-active { transition: opacity 0.18s ease-out, transform 0.18s ease-out; }
.voice-pill-leave-active { transition: opacity 0.12s ease-out, transform 0.12s ease-out; }
.voice-pill-enter-from, .voice-pill-leave-to { opacity: 0; transform: scale(0.85); }
</style>
