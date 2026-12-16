<template>
    <Transition name="transcript-toggle" :css="animationsEnabled">
        <button
            v-if="here"
            v-bind="$attrs"
            type="button"
            @click="togglePanel()"
            class="transition-colors"
            :class="panelOpen ? 'text-(--text) hover:text-(--text2)' : 'hover:text-(--text)'"
            :title="panelOpen ? 'Masquer la transcription' : 'Afficher la transcription'"
            :aria-label="panelOpen ? 'Masquer la transcription' : 'Afficher la transcription'"
            :aria-pressed="panelOpen"
        >
            <i class="bi bi-layout-sidebar-inset-reverse" />
        </button>
    </Transition>
</template>

<script setup lang="ts">
// Bouton « Transcription », au comportement du bouton « Membres » (UsersBarToggle.vue / UsersBar.vue) : il est dans
// l'en-tête du salon quand le panneau est fermé, et dans l'en-tête du panneau (en clair, il le referme) quand il est
// ouvert — c'est tout le groupe de boutons (VoiceHeaderActions.vue) qui passe de l'un à l'autre.
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { useTranscriptPanelHere } from './transcript/useTranscriptPanelHere';

defineOptions({ inheritAttrs: false });

const { panelOpen, togglePanel } = useCallTranscription();
const { here } = useTranscriptPanelHere();
const { animationsEnabled } = useMotion();
</script>

<style scoped>
/* Même entrée que le bouton « Membres » (UsersBarToggle.vue). */
.transcript-toggle-enter-active {
    transition: opacity 220ms var(--reveal-ease, ease), transform 220ms var(--reveal-ease, ease);
}
.transcript-toggle-enter-from {
    opacity: 0;
    transform: translateX(10px);
}
</style>
