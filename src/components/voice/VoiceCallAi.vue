<template>
    <div class="flex-1 min-h-0 flex flex-col">
        <!-- Une seule conversation active dans l'app : si le dock en affiche une, on la lui laisse et on propose de revenir. -->
        <div v-if="dockBusy" class="px-4 py-5 space-y-3">
            <p class="text-sm text-(--text)">Une conversation Synco AI est ouverte dans le dock.</p>
            <button type="button" @click="takeOver" class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors">
                <i class="bi bi-robot" aria-hidden="true" />Reprendre ici
            </button>
        </div>

        <div v-else-if="!ready" class="flex-1 px-4 py-4 flex flex-col gap-3" aria-busy="true" aria-label="Chargement de la conversation">
            <div class="h-10 w-3/4 self-end rounded-2xl bg-(--text)/8" />
            <div class="h-4 w-2/3 rounded bg-(--text)/8" />
            <div class="h-4 w-1/2 rounded bg-(--text)/8" />
        </div>

        <AgentConversation
            v-else
            class="flex-1 min-h-0"
            :org-id="orgId"
            variant="dock"
            :bind-session="bindDraft"
            :live-context="liveContext"
        >
            <template #empty="{ send, disabled }">
                <div class="flex-1 flex flex-col justify-end gap-3">
                    <p class="text-sm font-semibold text-(--text)">Une question sur l'appel ?</p>
                    <p class="text-xs text-(--text2) leading-relaxed">
                        Synco AI voit qui participe{{ transcriptOn ? ' et ce qui a été transcrit' : '' }}.
                        <template v-if="!transcriptOn"> Activez la transcription pour qu'il sache ce qui se dit.</template>
                    </p>
                    <div class="flex flex-col gap-2">
                        <button
                            v-for="s in suggestions"
                            :key="s.label"
                            type="button"
                            class="flex items-center gap-3 p-3 rounded-xl text-left bg-(--bg2) border border-(--border-color) hover:border-(--primary)/50 hover:bg-(--primary)/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            :disabled="disabled"
                            @click="send(s.prompt)"
                        >
                            <i class="bi text-base text-(--primary)" :class="s.icon" aria-hidden="true" />
                            <span class="text-xs font-medium text-(--text) leading-snug">{{ s.label }}</span>
                        </button>
                    </div>
                </div>
            </template>
        </AgentConversation>
    </div>
</template>

<script setup lang="ts">
// Onglet « Synco AI » de la barre de l'appel (VoiceCallPanel.vue) : une conversation par appel, à qui chaque question
// part avec le contexte vivant de l'appel (participants, transcription si elle est active — callContext.ts), recalculé
// à l'envoi. Même liaison à la conversation active de l'app que le dock (panelSync.ts) ; comme il n'y en a qu'une, le
// dock est replié quand cet onglet s'affiche, et l'onglet s'efface si on rouvre le dock.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import AgentConversation from '@/components/ai/AgentConversation.vue';
import { openedOrg, user } from '@/assets/var';
import { useAgentDock } from '@/composables/useAgentDock';
import useLiveKit from '@/composables/useLiveKit';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { activeSessionId, loadSession, newSession } from '@/services/AIService';
import { panelReady, panelSyncAction } from '@/services/agentDock/panelSync';
import { buildCallContext } from '@/services/agentDock/callContext';
import { useVoicePanelHere } from './useVoicePanelHere';

/** La conversation de chaque appel (par salon), gardée le temps de la session de l'app. */
const sessionsByCall = reactive(new Map<string, string | null>());

const dock = useAgentDock();
const { allParticipants } = useLiveKit();
const { transcript, lines, nameOf } = useCallTranscription();
const { callThreadId, thread } = useVoicePanelHere();

const orgId = computed(() => openedOrg.value?.id ?? '');
const sessionId = computed(() => sessionsByCall.get(callThreadId.value) ?? null);
const bindDraft = (id: string) => { if (callThreadId.value) sessionsByCall.set(callThreadId.value, id); };

// --- Une seule surface à la fois -----------------------------------------------------------------------------------
const dockBusy = computed(() => dock.fullPageOpen.value || dock.entries.value.some(e => e.state !== 'min'));
const takeOver = () => { for (const e of dock.entries.value) if (e.state !== 'min') dock.minimize(e.key); };
onMounted(takeOver);

// --- Liaison à la conversation active (mêmes règles que le dock) -----------------------------------------------------
const loading = ref(false);
const ready = computed(() => !dockBusy.value && panelReady({ sessionId: sessionId.value, full: false, picking: false, active: activeSessionId.value, loading: loading.value }));
watch([sessionId, activeSessionId, dockBusy], async ([sid, active, busy], old) => {
    if (busy) return;
    const action = panelSyncAction({ sessionId: sid, full: false, picking: false, active }, old && old[1] !== undefined ? { active: old[1], full: false } : undefined);
    if (action === 'reset') newSession();
    else if (action === 'fork' && callThreadId.value) sessionsByCall.set(callThreadId.value, null);
    else if (action === 'load' && sid) {
        loading.value = true;
        try { await loadSession(sid); } finally { loading.value = false; }
    }
}, { immediate: true });

// --- Contexte de l'appel, recalculé à chaque question --------------------------------------------------------------
const transcriptOn = computed(() => !!transcript.value && transcript.value.status !== 'lost');
const memberName = (identity: string) => openedOrg.value?.members?.find(m => String(m.user?.id ?? m.userId) === identity)?.user?.name || 'Invité';

const liveContext = (): string => buildCallContext({
    roomName: thread.value?.name ?? 'Salon vocal',
    participants: allParticipants.value.map(p => ({
        name: memberName(p.identity),
        self: p.identity === user.value?.id,
        mic: p.isMicrophoneEnabled,
        camera: p.isCameraEnabled,
        screen: p.isScreenShareEnabled,
    })),
    transcript: transcript.value ? {
        status: transcript.value.status,
        startedBy: nameOf(transcript.value.startedBy),
        startedAtMs: transcript.value.startedAtMs,
        paused: transcript.value.paused,
        lines: lines.value.filter(l => l.final).map(l => ({ atMs: transcript.value!.startedAtMs + l.startMs, speaker: nameOf(l.speakerUserId), text: l.text })),
    } : null,
    nowMs: Date.now(),
});

const suggestions = computed(() => transcriptOn.value
    ? [
        { label: "Résumer l'appel jusqu'ici", prompt: "Résume ce qui s'est dit dans l'appel jusqu'ici.", icon: 'bi-card-text' },
        { label: 'Lister les décisions et les tâches', prompt: 'Liste les décisions prises et les tâches évoquées dans cet appel, avec qui s\'en charge.', icon: 'bi-check2-square' },
        { label: "Qu'est-ce que j'ai manqué ?", prompt: "Je viens d'arriver : qu'est-ce que j'ai manqué dans cet appel ?", icon: 'bi-clock-history' },
    ]
    : [
        { label: "Préparer l'ordre du jour", prompt: "Aide-moi à préparer l'ordre du jour de cet appel.", icon: 'bi-list-check' },
        { label: 'Qui participe ?', prompt: "Qui participe à cet appel, et qui a le micro coupé ?", icon: 'bi-people' },
    ]);
</script>
