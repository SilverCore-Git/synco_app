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

                <!-- Évènement de mon agenda qui se tient ici, en cours ou dans les 24 h -->
                <button
                    v-if="linkedEvent && openedOrg"
                    type="button"
                    class="hidden sm:flex items-center gap-1.5 min-w-0 max-w-72 h-7 px-2.5 rounded-lg text-xs text-(--text2) hover:bg-(--text)/5 hover:text-(--text) transition-colors"
                    :title="`Ouvrir l'évènement « ${linkedEvent.title} »`"
                    @click="openEvent(openedOrg.id, linkedEvent)"
                >
                    <span v-if="linkedEventOngoing" class="w-1.5 h-1.5 rounded-full bg-(--primary) shrink-0" aria-hidden="true"></span>
                    <i v-else class="bi bi-calendar-event shrink-0"></i>
                    <span class="truncate font-semibold text-(--text)">{{ linkedEvent.title }}</span>
                    <span class="shrink-0 tabular-nums">{{ linkedEventWhen }}</span>
                </button>

            </div>
            
            <div class="ml-auto flex items-center gap-4 text-(--text2)">
                <button
                    v-if="thread && openedOrg && agendaEnabled"
                    type="button"
                    class="hover:text-(--text) transition-colors"
                    title="Planifier un évènement dans ce salon"
                    aria-label="Planifier un évènement dans ce salon"
                    @click="openEventDraft(openedOrg.id, undefined, '', { threadId: thread.id })"
                >
                    <i class="bi bi-calendar-plus" />
                </button>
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
import { openedOrg, agendaEnabled } from '@/assets/var';
import { useEventPanels } from '@/composables/useEventPanels';
import { useThreadEvent } from '@/composables/useThreadEvent';
import SpinLoader from '@/components/SpinLoader.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';
import PinnedMessagesButton from '@/components/common/PinnedMessagesButton.vue';
import VoiceHeaderActions from '@/components/voice/VoiceHeaderActions.vue';
import ThreadEncryptionInfo from '@/components/common/ThreadEncryptionInfo.vue';
import { useVoicePanelHere } from '@/components/voice/useVoicePanelHere';

const route = useRoute();

const isVoice = computed<boolean>(() => route.query.type == 'vocal');
const showEncryptionInfo = ref<boolean>(false);
const { shown: transcriptShown } = useVoicePanelHere();

const thread = computed(() => {

    let allThreads: Thread[] = [];
    const space = openedOrg.value?.spaces?.find((s: WorkSpace) => s.id === route.params.spaceId);
    if (space) allThreads = [...allThreads, ...space.threads];
    
    const org = openedOrg.value;
    if (org && org.home) allThreads = [...allThreads, ...org.home.threads];

    return allThreads.find((t: Thread) => t.id === route.params.threadId);

});

// ── Agenda : l'évènement qui se tient dans ce salon ───────────────────
const { openEvent, openEventDraft } = useEventPanels();
const { current: linkedEvent, isOngoing: linkedEventOngoing, now: agendaNow } = useThreadEvent(computed(() => thread.value?.id));

const linkedEventWhen = computed(() => {
    const ev = linkedEvent.value;
    if (!ev) return '';
    const hm = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    if (linkedEventOngoing.value) return `en cours · jusqu'à ${hm(ev.endAt)}`;
    const min = Math.round((new Date(ev.startAt).getTime() - agendaNow.value) / 60_000);
    if (min <= 60) return `dans ${Math.max(1, min)} min`;
    const sameDay = new Date(ev.startAt).toDateString() === new Date(agendaNow.value).toDateString();
    return sameDay ? `à ${hm(ev.startAt)}` : `demain à ${hm(ev.startAt)}`;
});

</script>