<script setup lang="ts">

import { ref } from 'vue';
import type { Thread } from '@/types/types';
import DropDown from '@/components/DropDown.vue';
import VoiceInviteModal from '../popup/VoiceInviteModal.vue';
import useLiveKit from '@/composables/useLiveKit';
import { useCallTranscription } from '@/composables/useCallTranscription';

// Actions ponctuelles de l'appel (inviter, transcrire), rangées dans l'en-tête du salon
// pour que la barre de contrôles ne garde que ce qui sert en continu (micro, caméra, écran…).
const props = defineProps<{ thread: Thread }>();

const { isConnected } = useLiveKit();
const { canStart, busy, start } = useCallTranscription();

// La pop-up d'invitation vit HORS du contenu du menu : montée dedans, elle serait
// démontée avec lui au premier clic (cf. ThreadBarDropDown.vue).
const inviteModal = ref<InstanceType<typeof VoiceInviteModal> | null>(null);

</script>

<template>

    <DropDown v-if="isConnected" align="right" contentInerTW="!w-60">

        <template #trigger>
            <button
                type="button"
                class="p-1 hover:text-(--text) transition-colors"
                title="Actions de l'appel"
                aria-label="Actions de l'appel"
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

</template>
