<script setup lang="ts">

import { ref } from 'vue';
import type { Thread } from '@/types/types';
import DropDown from '@/components/DropDown.vue';
import VoiceInviteModal from '../popup/VoiceInviteModal.vue';
import InviteLinkModal from '../popup/InviteLinkModal.vue';
import ThreadEncryptionInfo from '@/components/common/ThreadEncryptionInfo.vue';
import { useCallTranscription } from '@/composables/useCallTranscription';

// Actions ponctuelles du salon vocal (inviter, liens d'invitation, transcrire, chiffrement), rangées dans l'en-tête du salon
// pour que la barre de contrôles ne garde que ce qui sert en continu (micro, caméra, écran…).
const props = defineProps<{ thread: Thread }>();

// « Transcrire l'appel » seulement dans le salon de l'appel en cours : c'est lui que l'on transcrirait.
const { canStart, busy, start, threadId } = useCallTranscription();

// Les pop-ups vivent HORS du contenu du menu : montées dedans, elles seraient
// démontées avec lui au premier clic (cf. ThreadBarDropDown.vue).
const inviteModal = ref<InstanceType<typeof VoiceInviteModal> | null>(null);
const linksModal = ref<InstanceType<typeof InviteLinkModal> | null>(null);
const encryptionOpen = ref(false);

</script>

<template>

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
                v-if="canStart && threadId === props.thread.id"
                @click="start()"
                :disabled="busy"
                class="dropdown-item-annimate dropdown-item-style disabled:opacity-50 disabled:pointer-events-none"
            >
                <i class="bi bi-journal-text mr-2" /> Transcrire l'appel
            </button>

            <button
                @click="encryptionOpen = true"
                class="dropdown-item-annimate dropdown-item-style"
            >
                <i class="bi bi-shield-lock-fill mr-2 text-green-500" /> Chiffrement de bout en bout
            </button>

        </template>

    </DropDown>

    <VoiceInviteModal ref="inviteModal" :thread="props.thread" />
    <InviteLinkModal ref="linksModal" :thread="props.thread" />
    <ThreadEncryptionInfo v-model:open="encryptionOpen" :thread="props.thread" />

</template>
