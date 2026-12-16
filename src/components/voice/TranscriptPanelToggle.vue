<template>
    <Transition name="transcript-toggle" :css="animationsEnabled">
        <button
            v-if="shown"
            v-bind="$attrs"
            type="button"
            @click="togglePanel()"
            class="hover:text-(--text) transition-colors"
            title="Afficher la transcription"
            aria-label="Afficher la transcription"
        >
            <i class="bi bi-layout-sidebar-inset-reverse" />
        </button>
    </Transition>
</template>

<script setup lang="ts">
// Bouton « Transcription » de l'en-tête du salon vocal, au comportement de UsersBarToggle.vue : visible seulement
// quand le panneau est fermé. Panneau ouvert, le bouton vit dans son propre en-tête (CallTranscriptPanel.vue) et sert
// à le refermer ; il « revient » ici quand le panneau se ferme.
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';

defineOptions({ inheritAttrs: false });

const route = useRoute();
const { panelOpen, panelAvailable, threadId, togglePanel } = useCallTranscription();
const { animationsEnabled } = useMotion();

// Seulement dans le salon de l'appel en cours : c'est lui que le panneau transcrit.
const shown = computed(() => !panelOpen.value && panelAvailable.value && !!threadId.value && route.params.threadId === threadId.value);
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
