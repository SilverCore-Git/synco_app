<template>

    <div class="flex flex-col h-full relative overflow-hidden w-full">

        <header
            class="h-14 shrink-0 flex items-center px-4 border-b border-(--border-color) bg-(--bg2) backdrop-blur-md z-10"
        >

            <div v-if="thread && openedOrg" class="flex items-center gap-2">

                <MobileBackBtn />

                <i v-if="thread.type === 'text'" class="bi bi-hash text-2xl text-(--text2)" />
                <i v-else class="bi bi-volume-up-fill text-xl text-(--text2)" />

                <h2 class="font-bold text-(--text) tracking-wide lowercase">
                    {{ thread.name }}
                </h2>

                <!-- Bouclier discret (même traitement que les appels DM et les
                     sessions éphémères) : au clic, explique le chiffrement de
                     ce salon plutôt que d'afficher un badge texte en continu. -->
                <button
                    v-if="!isVoice"
                    @click="showEncryptionInfo = true"
                    class="p-1.5 rounded-lg text-green-500 hover:bg-(--text)/5 transition-colors shrink-0"
                    title="Chiffré de bout en bout (en savoir plus)"
                >
                    <i class="bi bi-shield-lock-fill text-sm" />
                </button>

            </div>
            
            <div class="ml-auto flex items-center gap-4 text-(--text2)">
                <template v-if="isVoice">
                    <!-- Salon vocal : ⋯, Transcription, Membres. Panneau de transcription ouvert, ce groupe passe à
                         droite de l'en-tête du panneau, qui prolonge celui-ci (CallTranscriptPanel.vue). -->
                    <VoiceHeaderActions v-if="thread && !transcriptShown" :thread="thread" />
                </template>
                <template v-else>
                    <PinnedMessagesButton v-if="thread" />
                    <UsersBarToggle />
                </template>
            </div>

        </header>

        <template v-if="isVoice && openedOrg">
            <VoiceThreadView :thread="thread" />
        </template>

        <template v-else-if="!isVoice && openedOrg">
            <ThreadView :thread="thread" />
        </template>

        <template v-else>
            <div class="flex justify-center items-center h-full">
                <SpinLoader />
            </div>
        </template>

        <ThreadEncryptionInfo v-model:open="showEncryptionInfo" :thread="thread" />

    </div>

</template>
<script lang="ts" setup>

import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import VoiceThreadView from './VoiceThreadView.vue';
import ThreadView from './ThreadView.vue';
import MobileBackBtn from '@/components/common/MobileBackBtn.vue';
import type { Thread, WorkSpace } from '@/types/types';
import { openedOrg } from '@/assets/var';
import SpinLoader from '@/components/SpinLoader.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';
import PinnedMessagesButton from '@/components/common/PinnedMessagesButton.vue';
import VoiceHeaderActions from '@/components/voice/VoiceHeaderActions.vue';
import ThreadEncryptionInfo from '@/components/common/ThreadEncryptionInfo.vue';
import { useTranscriptPanelHere } from '@/components/voice/transcript/useTranscriptPanelHere';

const route = useRoute();

const isVoice = computed<boolean>(() => route.query.type == 'vocal');
const showEncryptionInfo = ref<boolean>(false);
const { shown: transcriptShown } = useTranscriptPanelHere();

const thread = computed(() => {

    let allThreads: Thread[] = [];
    const space = openedOrg.value?.spaces?.find((s: WorkSpace) => s.id === route.params.spaceId);
    if (space) allThreads = [...allThreads, ...space.threads];
    
    const org = openedOrg.value;
    if (org && org.home) allThreads = [...allThreads, ...org.home.threads];

    return allThreads.find((t: Thread) => t.id === route.params.threadId);

});

</script>