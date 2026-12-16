<template>
    <Transition name="call-panel" :css="animationsEnabled">
    <aside
        v-if="panelOpen && (transcript || previous.length)"
        class="
            z-30 flex flex-col bg-(--bg2) border-(--border-color) text-(--text)
            fixed inset-x-0 bottom-0 h-[70vh] rounded-t-2xl border-t
            md:static md:h-auto md:w-80 xl:w-96 md:shrink-0 md:rounded-none md:border-t-0 md:border-l
        "
        aria-label="Transcription de l'appel"
    >
        <header class="shrink-0 flex items-center gap-2 px-4 py-3 border-b border-(--border-color)">
            <h2 class="text-sm font-semibold flex-1">Transcription</h2>
            <button type="button" @click="togglePanel()" class="w-7 h-7 rounded-lg text-(--text2) hover:bg-(--text)/10 hover:text-(--text) transition-colors" title="Replier le panneau" aria-label="Replier le panneau">
                <i class="bi bi-x-lg text-xs" />
            </button>
        </header>

        <div class="shrink-0 flex gap-1 px-3 pt-2" role="tablist">
            <button
                v-for="t in TABS" :key="t.id" type="button" role="tab" :aria-selected="tab === t.id"
                @click="tab = t.id"
                class="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                :class="tab === t.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:text-(--text)'"
            >
                {{ t.label }}
            </button>
        </div>

        <section v-if="tab === 'live'" class="flex-1 min-h-0 flex flex-col">

            <div v-if="transcript" class="shrink-0 px-4 py-3 text-xs text-(--text2) space-y-2">
                <template v-if="transcript.status === 'active'">
                    <p v-if="myConsent === 'accepted'" class="flex items-start gap-2">
                        <i class="bi mt-0.5" :class="engineStatus === 'unable' || engineStatus === 'error' ? 'bi-exclamation-circle text-amber-500' : 'bi-mic'" aria-hidden="true" />
                        <span class="flex-1">{{ engineText }}</span>
                    </p>
                    <p v-else-if="myConsent === 'refused'">Vous ne transcrivez pas votre voix.</p>
                    <p v-else>Répondez à la carte pour que votre voix soit transcrite.</p>
                    <div v-if="engineProgress !== null" class="h-1 rounded-full bg-(--text)/10 overflow-hidden" role="progressbar" :aria-valuenow="engineProgress" aria-valuemin="0" aria-valuemax="100">
                        <div class="h-full bg-(--primary)" :class="animationsEnabled ? 'transition-[width] duration-500 ease-out' : ''" :style="{ width: engineProgress + '%' }" />
                    </div>
                    <button
                        v-if="myConsent === 'accepted'" type="button" @click="answer(false)"
                        class="px-3 py-1.5 rounded-lg text-xs font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors"
                    >
                        Arrêter de transcrire ma voix
                    </button>
                    <button
                        v-else-if="myConsent === 'refused'" type="button" @click="answer(true)"
                        class="px-3 py-1.5 rounded-lg text-xs font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors"
                    >
                        Reprendre
                    </button>
                </template>
                <ul v-if="notes.length" class="space-y-0.5">
                    <li v-for="n in notes" :key="n">{{ n }}</li>
                </ul>
            </div>

            <div ref="scroller" @scroll.passive="onScroll" class="flex-1 min-h-0 overflow-y-auto px-4 pb-4 space-y-3" aria-live="polite">
                <p v-if="!rows.length" class="py-6 text-center text-xs text-(--text2)">
                    {{ transcript?.status === 'active' ? 'Les paroles apparaîtront ici dès que quelqu\'un parlera.' : 'Aucune parole transcrite.' }}
                </p>
                <article v-for="r in rows" :key="r.key + (r.final ? '' : ':d')" class="flex gap-2.5">
                    <img :src="avatarOf(r.speakerUserId)" alt="" class="w-7 h-7 rounded-full shrink-0 mt-0.5" />
                    <div class="min-w-0 flex-1">
                        <p class="text-[11px] text-(--text2)">
                            <span class="font-medium text-(--text)">{{ nameOf(r.speakerUserId) }}</span>
                            <span class="ml-1.5 tabular-nums">{{ clockOf(r) }}</span>
                        </p>
                        <p class="text-sm leading-snug break-words" :class="r.final ? 'text-(--text)' : 'text-(--text2) italic'">{{ r.text }}</p>
                    </div>
                </article>
            </div>

            <button
                v-if="!following" type="button" @click="jumpToLive"
                class="shrink-0 mx-4 mb-3 px-3 py-1.5 rounded-lg text-xs font-medium bg-(--primary) text-white hover:bg-(--primary)/90 transition-colors"
            >
                Revenir au direct
            </button>

            <div v-if="transcript?.status === 'done' && finalizedFolderId" class="shrink-0 px-4 py-3 border-t border-(--border-color) flex items-center gap-2 text-xs">
                <span class="flex-1 text-(--text2)">Transcription enregistrée dans les fichiers.</span>
                <button type="button" @click="openFolder(finalizedFolderId!)" class="px-3 py-1.5 rounded-lg font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors">Ouvrir</button>
            </div>
        </section>

        <section v-else class="flex-1 min-h-0 overflow-y-auto px-3 py-3">
            <p v-if="previousLoading && !previous.length" class="py-6 text-center text-xs text-(--text2)">Chargement…</p>
            <p v-else-if="!previous.length" class="py-6 text-center text-xs text-(--text2)">
                Aucune transcription de ce salon à laquelle vous avez participé.
            </p>
            <ul v-else class="space-y-2">
                <li v-for="p in previous" :key="p.transcriptId" class="p-3 rounded-xl border border-(--border-color) bg-(--bg)">
                    <div class="flex items-center gap-2">
                        <p class="flex-1 min-w-0 text-sm font-medium truncate">{{ whenOf(p) }}</p>
                        <span v-if="p.lost" class="px-1.5 h-4 inline-flex items-center rounded-full text-[9px] font-medium bg-amber-500/15 text-amber-400">transcription perdue</span>
                    </div>
                    <p class="mt-0.5 text-[11px] text-(--text2)">
                        {{ p.lost ? "Aucun appareil n'est revenu pour l'enregistrer : les phrases ont été supprimées au bout de 30 jours." : `Démarrée par ${nameOf(p.startedBy)}` }}
                    </p>
                    <div v-if="!p.lost && p.folderId" class="mt-2 flex flex-wrap gap-2">
                        <button type="button" @click="openFolder(p.folderId!)" class="px-3 py-1.5 rounded-lg text-xs font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors">
                            <i class="bi bi-folder2-open mr-1" aria-hidden="true" />Ouvrir le dossier
                        </button>
                        <button type="button" @click="summarize(p)" :disabled="summarizing === p.transcriptId" class="px-3 py-1.5 rounded-lg text-xs font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors disabled:opacity-50">
                            <i class="bi bi-robot mr-1 text-(--primary)" aria-hidden="true" />Résumer et extraire les tâches
                        </button>
                    </div>
                </li>
            </ul>
        </section>
    </aside>
    </Transition>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { openedOrg, user } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import { useAgentDock } from '@/composables/useAgentDock';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import type { TranscriptListItem } from '@/services/callTranscript/api';
import { formatClock, formatDuration, MERGED_FILE_NAME } from '@/services/callTranscript/markdown';
import { findMergedFile } from '@/services/callTranscript/spaceFiles';
import { voiceStatusOf, type TranscriptLine } from '@/services/callTranscript/types';

const {
    transcript, participants, lines, drafts, previous, previousLoading, panelOpen, myConsent, engineStatus, engineProgress, engineLabel,
    finalizedFolderId, orgId, spaceId, nameOf, answer, togglePanel,
} = useCallTranscription();
const { animationsEnabled } = useMotion();

const router = useRouter();
const toast = useToast();
const TABS = [{ id: 'live', label: 'Direct' }, { id: 'previous', label: 'Précédentes' }] as const;
const tab = ref<'live' | 'previous'>('live');

const rows = computed<TranscriptLine[]>(() => {
    const out = [...lines.value];
    for (const d of Object.values(drafts.value)) out.push(d);
    return out.sort((a, b) => a.startMs - b.startMs || a.seq - b.seq);
});

const engineText = computed(() => {
    switch (engineStatus.value) {
        case 'downloading': return engineProgress.value === null ? 'Chargement du modèle vocal…' : `Téléchargement du modèle vocal (${engineProgress.value} %). Il reste ensuite sur cet appareil.`;
        case 'testing': return "Test de votre appareil…";
        case 'unable': return 'Votre appareil ne peut pas transcrire votre voix. Les autres personnes le voient.';
        case 'error': return "Le moteur de transcription n'a pas pu démarrer sur cet appareil.";
        case 'running': return `Votre voix est transcrite sur cet appareil (${engineLabel.value}).`;
        default: return 'Préparation de la transcription de votre voix…';
    }
});

/** Mentions bornées : jamais une ligne par membre de l'org, au plus 8 personnes de l'appel. */
const notes = computed(() => {
    const out: string[] = [];
    let more = 0;
    for (const p of Object.values(participants.value)) {
        if (p.userId === user.value?.id) continue;
        const s = voiceStatusOf(p);
        const line = s === 'refused' ? `${nameOf(p.userId)} n'a pas souhaité être transcrit` : s === 'device_unable' ? `${nameOf(p.userId)} : voix non transcrite (appareil)` : null;
        if (!line) continue;
        if (out.length < 8) out.push(line); else more++;
    }
    if (more) out.push(`et ${more} autre${more > 1 ? 's' : ''}`);
    return out;
});

const avatarOf = (userId: string): string => {
    const u = openedOrg.value?.members?.find(m => String(m.userId) === userId)?.user;
    return u?.avatarUrl || defaultAvatar(u?.name || '');
};
const clockOf = (l: TranscriptLine): string => (transcript.value ? formatClock(transcript.value.startedAtMs + l.startMs) : '');
const whenOf = (p: TranscriptListItem): string => {
    const d = new Date(p.startedAtMs).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return p.endedAtMs ? `${d} (${formatDuration(p.endedAtMs - p.startedAtMs)})` : d;
};

// Défilement automatique, suspendu quand on remonte.
const scroller = ref<HTMLElement | null>(null);
const following = ref(true);
const onScroll = () => {
    const el = scroller.value;
    if (el) following.value = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
};
const jumpToLive = () => { following.value = true; scroller.value?.scrollTo({ top: scroller.value.scrollHeight }); };
watch(rows, async () => {
    if (!following.value) return;
    await nextTick();
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
}, { deep: false });

const openFolder = (folderId: string) => {
    router.push({ name: 'SpaceFiles', params: { orgId: orgId.value, spaceId: spaceId.value }, query: { showView: '1', folderId } });
};

const summarizing = ref('');
const summarize = async (p: TranscriptListItem) => {
    if (!p.folderId || summarizing.value) return;
    summarizing.value = p.transcriptId;
    try {
        const file = await findMergedFile(spaceId.value, p.folderId, MERGED_FILE_NAME);
        if (!file) { toast.show("La transcription complète est introuvable dans les fichiers", 'error'); return; }
        // Une conversation Synco AI avec le fichier joint ; les tâches passent par les outils habituels et leur carte de plan.
        useAgentDock().openConversation({
            orgId: orgId.value,
            title: 'Résumé de la transcription',
            context: { kind: 'file', id: file.id, name: file.originalName, spaceId: spaceId.value, detail: 'Transcription d\'appel' },
            prompt: 'Résume cette transcription d\'appel, puis propose les tâches à créer.',
        });
    } catch {
        toast.show("Impossible d'ouvrir la conversation", 'error');
    } finally {
        summarizing.value = '';
    }
};
</script>

<style scoped>
/* Comme les barres de Synco (threads-bar, slide-in-right-20) : pas de fondu, la barre glisse hors de l'écran et
   la place qu'elle occupait se replie (marge négative = sa largeur), l'appel reprend la largeur en même temps.
   Téléphone : la feuille du bas descend. */
.call-panel-enter-active, .call-panel-leave-active {
    transition: margin-right 0.38s cubic-bezier(0.32, 0.72, 0, 1), translate 0.38s cubic-bezier(0.32, 0.72, 0, 1);
}
.call-panel-enter-from, .call-panel-leave-to { translate: 0 100%; }
@media (min-width: 768px) {
    /* La marge négative suffit : la boîte se retrouve juste au-delà du bord droit (le parent masque le débord). */
    .call-panel-enter-from, .call-panel-leave-to { translate: none; margin-right: -20rem; }
}
@media (min-width: 1280px) {
    .call-panel-enter-from, .call-panel-leave-to { margin-right: -24rem; }
}
</style>
