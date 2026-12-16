<script setup lang="ts">

import { computed, ref } from 'vue';
import type { Thread } from '@/types/types';
import DropDown from '@/components/DropDown.vue';
import VoiceInviteModal from '../popup/VoiceInviteModal.vue';
import InviteLinkModal from '../popup/InviteLinkModal.vue';
import { useCallTranscription } from '@/composables/useCallTranscription';

// Actions ponctuelles du salon vocal (inviter, liens d'invitation, transcrire), rangées dans l'en-tête du salon
// pour que la barre de contrôles ne garde que ce qui sert en continu (micro, caméra, écran…).
const props = defineProps<{ thread: Thread }>();

const { canStart, busy, start, transcript, previous, panelOpen, togglePanel } = useCallTranscription();
// Panneau de transcription (Direct / Précédentes) : proposé dès qu'il a quelque chose à montrer ou à démarrer
// (même condition que CallTranscriptPanel.vue).
const panelAvailable = computed(() => !!transcript.value || previous.value.length > 0 || canStart.value);

// Les pop-ups vivent HORS du contenu du menu : montées dedans, elles seraient
// démontées avec lui au premier clic (cf. ThreadBarDropDown.vue).
const inviteModal = ref<InstanceType<typeof VoiceInviteModal> | null>(null);
const linksModal = ref<InstanceType<typeof InviteLinkModal> | null>(null);

</script>

<template>

    <button
        v-if="panelAvailable"
        type="button"
        @click="togglePanel()"
        class="p-1 hover:text-(--text) transition-colors"
        :class="panelOpen ? 'text-(--text)' : ''"
        :title="panelOpen ? 'Masquer la transcription' : 'Afficher la transcription'"
        :aria-label="panelOpen ? 'Masquer la transcription' : 'Afficher la transcription'"
        :aria-pressed="panelOpen"
    >
        <i class="bi bi-layout-sidebar-inset-reverse" />
    </button>

    <DropDown align="right" contentInerTW="!w-60">

        <template #trigger>
            <button
                type="button"
                class="p-1 hover:text-(--text) transition-colors"
                title="Actions du salon"
                aria-label="Actions du salon"
            >
                <i class="bi bi-three-dots" />
            </button>
        </template>

        <template #content>

            <button
                @click="inviteModal?.openModal()"
                class="dropdown-item-annimate dropdown-item-style"
            >
                <i class="bi bi-person-plus-fill mr-2" /> Inviter des personnes
            </button>

            <button
                @click="linksModal?.openModal()"
                class="dropdown-item-annimate dropdown-item-style"
            >
                <i class="bi bi-link-45deg mr-2" /> Gérer les liens d'invitation
            </button>

            <button
                v-if="canStart"
                @click="start()"
                :disabled="busy"
                class="dropdown-item-annimate dropdown-item-style disabled:opacity-50 disabled:pointer-events-none"
            >
                <i class="bi bi-journal-text mr-2" /> Transcrire l'appel
            </button>

        </template>

    </DropDown>

    <VoiceInviteModal ref="inviteModal" :thread="props.thread" />
    <InviteLinkModal ref="linksModal" :thread="props.thread" />

</template>
