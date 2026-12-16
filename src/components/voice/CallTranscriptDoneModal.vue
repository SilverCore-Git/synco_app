<template>
    <Popup :is-open="open" @close="open = false">
        <template #title>Transcription terminée</template>

        <div class="space-y-5">
            <p class="text-sm text-(--text2)">
                <template v-if="roomLabel">Appel dans <span class="text-(--text)">{{ roomLabel }}</span>, </template>{{ whenLabel }}
            </p>

            <!-- Récapitulatif : trois chiffres dans un seul bloc séparé par des filets, libellé au-dessus de la valeur. -->
            <dl class="grid grid-cols-3 divide-x divide-(--border-color) rounded-xl border border-(--border-color)">
                <div v-for="f in facts" :key="f.label" class="px-3 py-3 min-w-0">
                    <dt class="text-xs text-(--text2) truncate">{{ f.label }}</dt>
                    <dd class="mt-0.5 text-xl font-semibold text-(--text) tabular-nums">{{ f.value }}</dd>
                </div>
            </dl>

            <p class="text-xs text-(--text2) leading-relaxed">
                Le texte est rangé dans les fichiers du salon, chiffré de bout en bout et réservé aux personnes présentes.
            </p>
        </div>

        <template #footer>
            <!-- Téléphone : les deux suites empilées en pleine largeur, l'action principale en haut. -->
            <div class="w-full sm:w-auto flex flex-col-reverse sm:flex-row gap-2 sm:gap-3">
                <button
                    type="button"
                    @click="onOpen"
                    class="inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 rounded-xl text-sm font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors"
                >
                    <i class="bi bi-folder2-open" aria-hidden="true" />Ouvrir
                </button>
                <button
                    type="button"
                    @click="onSummarize"
                    :disabled="!!summarizing"
                    class="inline-flex items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2 rounded-xl text-sm font-medium bg-(--primary) text-white hover:bg-(--primary)/90 transition-colors disabled:opacity-50"
                >
                    <i class="bi bi-robot" aria-hidden="true" />Résumer et extraire les tâches
                </button>
            </div>
        </template>
    </Popup>
</template>

<script setup lang="ts">
// Fin d'une transcription : une pop-up pour chaque personne encore présente (tous les participants partagent le
// dossier et peuvent en tirer leurs tâches), avec le récapitulatif de l'appel et les deux suites possibles.
// Montée dans OrgLayout : elle s'affiche même si le panneau est fermé ou si l'on a quitté le salon.
import { computed, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import { openedOrg } from '@/assets/var';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { formatClock, formatDuration } from '@/services/callTranscript/markdown';
import { voiceStatusOf } from '@/services/callTranscript/types';
import { useTranscriptActions } from './transcript/useTranscriptActions';

const { transcript, participants, finalizedFolderId, threadId } = useCallTranscription();
const { openFolder, summarize, summarizing } = useTranscriptActions();

const open = ref(false);
/** Une transcription n'ouvre la pop-up qu'une fois, même si l'état « terminée » arrive deux fois (socket et finaliseur). */
const shownFor = new Set<string>();

watch(() => [transcript.value?.transcriptId, transcript.value?.status] as const, ([id, status], prev) => {
    if (!id || status !== 'done' || shownFor.has(id)) return;
    // Seulement sur un passage à « terminée » vu ici : pas pour une transcription déjà finie au moment où on la charge.
    if (prev?.[0] !== id || prev?.[1] === 'done') return;
    shownFor.add(id);
    open.value = true;
});

const folderId = computed(() => finalizedFolderId.value ?? transcript.value?.folderId ?? null);

const roomLabel = computed(() => {
    const id = threadId.value;
    const org = openedOrg.value;
    if (!id || !org) return '';
    const all = [...(org.spaces ?? []).flatMap(s => s.threads ?? []), ...(org.home?.threads ?? [])];
    const name = all.find(t => t.id === id)?.name;
    return name ? `« ${name} »` : '';
});

const whenLabel = computed(() => {
    const t = transcript.value;
    if (!t) return '';
    const day = new Date(t.startedAtMs).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
    return t.endedAtMs ? `${day}, de ${formatClock(t.startedAtMs, false)} à ${formatClock(t.endedAtMs, false)}` : day;
});

const facts = computed(() => {
    const t = transcript.value;
    const people = Object.values(participants.value);
    const voices = people.filter(p => voiceStatusOf(p) === 'transcribed').length;
    return [
        { label: 'Durée', value: t?.endedAtMs ? formatDuration(t.endedAtMs - t.startedAtMs) : '—' },
        { label: people.length > 1 ? 'Participants' : 'Participant', value: String(people.length) },
        { label: voices > 1 ? 'Voix transcrites' : 'Voix transcrite', value: String(voices) },
    ];
});

const onOpen = () => {
    if (folderId.value) openFolder(folderId.value);
    open.value = false;
};
const onSummarize = async () => {
    const t = transcript.value;
    if (!folderId.value || !t) return;
    await summarize(folderId.value, t.transcriptId);
    open.value = false;
};
</script>
