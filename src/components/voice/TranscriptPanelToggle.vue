<template>
    <Transition name="transcript-toggle" :css="animationsEnabled">
        <button
            v-if="here"
            v-bind="$attrs"
            type="button"
            @click="togglePanel()"
            class="transition-colors"
            :class="panelOpen ? 'text-(--text) hover:text-(--text2)' : 'hover:text-(--text)'"
            :title="panelOpen ? 'Masquer la barre de l\'appel' : 'Afficher la barre de l\'appel'"
            :aria-label="panelOpen ? 'Masquer la barre de l\'appel' : 'Afficher la barre de l\'appel'"
            :aria-pressed="panelOpen"
        >
            <i class="bi bi-layout-sidebar-inset-reverse" />
        </button>
    </Transition>
</template>

<script setup lang="ts">
// Bouton de la barre de l'appel (participants, transcription, Synco AI), au comportement du bouton « Membres »
// (UsersBarToggle.vue / UsersBar.vue) : dans l'en-tête du salon quand la barre est fermée, dans l'en-tête de la barre
// (en clair, il la referme) quand elle est ouverte — c'est tout le groupe de boutons (VoiceHeaderActions.vue) qui passe de l'un à l'autre.
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { useVoicePanelHere } from './useVoicePanelHere';

defineOptions({ inheritAttrs: false });

const { panelOpen, togglePanel } = useCallTranscription();
const { here } = useVoicePanelHere();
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
