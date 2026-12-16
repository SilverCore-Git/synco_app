<template>
    <div class="flex items-center gap-4 text-(--text2)">
        <VoiceCallMenu :thread="thread" />
        <TranscriptPanelToggle />
        <UsersBarToggle />
    </div>
</template>

<script setup lang="ts">
// Boutons de droite de l'en-tête d'un salon vocal, de gauche à droite : ⋯ (actions du salon), Transcription,
// Membres. Un seul groupe, rendu soit dans l'en-tête du salon (ThreadLayout.vue), soit — panneau de transcription
// ouvert — dans l'en-tête du panneau (CallTranscriptPanel.vue), qui prolonge le premier : les deux en-têtes se lisent
// comme une seule ligne, les boutons toujours à son extrémité droite.
import type { Thread } from '@/types/types';
import VoiceCallMenu from '@/views/OrgSpace/components/dropdown/VoiceCallMenu.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';
import TranscriptPanelToggle from './TranscriptPanelToggle.vue';

defineProps<{ thread: Thread }>();
</script>
