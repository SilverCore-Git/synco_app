<template>
    <div class="flex-1 min-h-0 flex flex-col">
        <!-- Recherche dans le texte et copie : la seule rangée de contrôles au-dessus du fil. -->
        <div class="shrink-0 flex items-center gap-2 px-3 py-2">
            <label class="relative flex-1 min-w-0">
                <span class="sr-only">Rechercher dans la transcription</span>
                <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                <input
                    v-model="query"
                    type="search"
                    placeholder="Rechercher"
                    class="w-full h-8 pl-8 pr-2 rounded-lg bg-(--bg) border border-(--border-color) text-xs text-(--text) placeholder:text-(--text2) outline-none focus:border-(--primary)/50 transition-colors"
                    @keydown.esc="query = ''"
                />
            </label>
            <button
                type="button"
                @click="copyAll"
                :disabled="!finals.length"
                class="h-8 w-8 shrink-0 rounded-lg text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                :title="copied ? 'Copié' : 'Copier le texte'"
                :aria-label="copied ? 'Texte copié' : 'Copier le texte'"
            >
                <i class="bi" :class="copied ? 'bi-check2 text-green-500' : 'bi-copy'" aria-hidden="true" />
            </button>
        </div>
        <p v-if="needle" class="shrink-0 px-4 pb-1 text-[11px] text-(--text2) tabular-nums" aria-live="polite">
            {{ hits }} phrase{{ hits > 1 ? 's' : '' }} contien{{ hits > 1 ? 'nent' : 't' }} « {{ query.trim() }} »
        </p>

        <div class="relative flex-1 min-h-0">
            <div ref="scroller" @scroll.passive="onScroll" class="h-full overflow-y-auto px-4 pb-4">
                <p v-if="!rows.length" class="py-6 text-xs text-(--text2)">
                    {{ live ? "Les paroles apparaîtront ici dès que quelqu'un parlera." : 'Aucune parole n\'a été transcrite.' }}
                </p>
                <p v-else-if="!groups.length" class="py-6 text-xs text-(--text2)">Aucune phrase ne contient « {{ query.trim() }} ».</p>

                <article v-for="g in groups" :key="g.key" class="flex gap-2.5 pt-3">
                    <img :src="avatarOf(g.speakerUserId)" alt="" class="w-7 h-7 rounded-full shrink-0" />
                    <div class="min-w-0 flex-1">
                        <p class="text-xs leading-7">
                            <span class="font-medium text-(--text)">{{ nameOf(g.speakerUserId) }}</span>
                            <span class="ml-1.5 text-(--text2) tabular-nums">{{ clockOf(g.lines[0]!) }}</span>
                        </p>
                        <TransitionGroup tag="div" name="tr-line" :css="animationsEnabled" class="space-y-1">
                            <p
                                v-for="l in g.lines"
                                :key="l.key"
                                class="text-sm leading-snug break-words"
                                :class="l.final ? 'text-(--text)' : 'text-(--text2) italic'"
                            >
                                <template v-for="(part, i) in highlight(l.text)" :key="i">
                                    <mark v-if="part.hit" class="rounded-sm bg-(--primary)/25 text-(--text) px-0.5">{{ part.text }}</mark>
                                    <template v-else>{{ part.text }}</template>
                                </template>
                                <span v-if="!l.final" aria-hidden="true">…</span>
                            </p>
                        </TransitionGroup>
                    </div>
                </article>
            </div>

            <!-- Remonté dans le fil : il ne défile plus tout seul ; ce bouton y ramène et compte ce qui est arrivé. -->
            <Transition name="tr-jump" :css="animationsEnabled">
                <button
                    v-if="!following && !needle"
                    type="button"
                    @click="jumpToLive"
                    class="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-(--text) text-(--bg) text-xs font-medium shadow-lg hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                    <i class="bi bi-arrow-down" aria-hidden="true" />
                    {{ unseen ? `${unseen} nouvelle${unseen > 1 ? 's' : ''} phrase${unseen > 1 ? 's' : ''}` : 'Revenir au direct' }}
                </button>
            </Transition>
        </div>

        <!-- Lecteurs d'écran : seule la dernière phrase définitive est annoncée (les brouillons changeraient sans cesse). -->
        <p class="sr-only" aria-live="polite">{{ lastFinal ? `${nameOf(lastFinal.speakerUserId)} : ${lastFinal.text}` : '' }}</p>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { useToast } from '@/composables/useToast';
import { formatClock } from '@/services/callTranscript/markdown';
import type { TranscriptLine } from '@/services/callTranscript/types';
import { useTranscriptActions } from './useTranscriptActions';

/** Deux phrases de la même personne à moins de ce délai restent sous le même nom. */
const GROUP_GAP_MS = 90_000;

const { transcript, lines, drafts, nameOf } = useCallTranscription();
const { animationsEnabled } = useMotion();
const { avatarOf } = useTranscriptActions();
const toast = useToast();

const live = computed(() => transcript.value?.status === 'active');

const rows = computed<TranscriptLine[]>(() => {
    const out = [...lines.value];
    for (const d of Object.values(drafts.value)) out.push(d);
    return out.sort((a, b) => a.startMs - b.startMs || a.seq - b.seq);
});
const finals = computed(() => lines.value.filter(l => l.final));
const lastFinal = computed(() => finals.value[finals.value.length - 1] ?? null);

// --- Recherche (insensible à la casse et aux accents) -------------------------------------------------------------------
const query = ref('');
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const needle = computed(() => fold(query.value.trim()));
const matches = (l: TranscriptLine) => !needle.value || fold(l.text).includes(needle.value);
const hits = computed(() => rows.value.filter(l => l.final && matches(l)).length);

/** Découpe un texte autour des occurrences de la recherche (positions calculées sur le texte replié, même longueur). */
function highlight(text: string): Array<{ text: string; hit: boolean }> {
    const n = needle.value;
    if (!n) return [{ text, hit: false }];
    const folded = fold(text);
    if (folded.length !== text.length) return [{ text, hit: false }]; // caractère composé exotique : pas de surlignage
    const out: Array<{ text: string; hit: boolean }> = [];
    let i = 0;
    for (let at = folded.indexOf(n); at !== -1; at = folded.indexOf(n, at + n.length)) {
        if (at > i) out.push({ text: text.slice(i, at), hit: false });
        out.push({ text: text.slice(at, at + n.length), hit: true });
        i = at + n.length;
    }
    if (i < text.length) out.push({ text: text.slice(i), hit: false });
    return out;
}

// --- Groupes : les phrases qui se suivent d'une même personne, sous un seul nom -------------------------------------------
const groups = computed(() => {
    const out: Array<{ key: string; speakerUserId: string; lines: TranscriptLine[] }> = [];
    for (const l of rows.value) {
        if (!matches(l)) continue;
        const g = out[out.length - 1];
        const prev = g?.lines[g.lines.length - 1];
        if (g && prev && g.speakerUserId === l.speakerUserId && l.startMs - prev.endMs < GROUP_GAP_MS) g.lines.push(l);
        else out.push({ key: l.key, speakerUserId: l.speakerUserId, lines: [l] });
    }
    return out;
});

const clockOf = (l: TranscriptLine): string => (transcript.value ? formatClock(transcript.value.startedAtMs + l.startMs, false) : '');

// --- Suivi du direct ---------------------------------------------------------------------------------------------------
const scroller = ref<HTMLElement | null>(null);
const following = ref(true);
const seenFinals = ref(0);
const unseen = computed(() => Math.max(0, finals.value.length - seenFinals.value));

const onScroll = () => {
    const el = scroller.value;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (atBottom && !following.value) seenFinals.value = finals.value.length;
    if (!atBottom && following.value) seenFinals.value = finals.value.length;
    following.value = atBottom;
};
const jumpToLive = () => {
    following.value = true;
    seenFinals.value = finals.value.length;
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: animationsEnabled.value ? 'smooth' : 'auto' });
};
watch(rows, async () => {
    if (!following.value || needle.value) return;
    await nextTick();
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
    seenFinals.value = finals.value.length;
});
// À l'ouverture du panneau (ou de l'onglet Direct) : on arrive sur la dernière phrase. Ensuite, tant qu'on suit le
// direct, le fil reste collé en bas quand sa hauteur change (liste des participants dépliée, carte « Ma voix » qui
// grandit pendant le téléchargement, panneau redimensionné).
const pinToBottom = () => { if (following.value && !needle.value) scroller.value?.scrollTo({ top: scroller.value.scrollHeight }); };
let resize: ResizeObserver | null = null;
onMounted(() => {
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight });
    seenFinals.value = finals.value.length;
    if (scroller.value) { resize = new ResizeObserver(pinToBottom); resize.observe(scroller.value); }
});
onBeforeUnmount(() => resize?.disconnect());
// Recherche effacée : retour en bas, au direct.
watch(needle, (n) => { if (!n) void nextTick(jumpToLive); });

// --- Copie -------------------------------------------------------------------------------------------------------------
const copied = ref(false);
const copyAll = async () => {
    const text = finals.value.map(l => `[${clockOf(l)}] ${nameOf(l.speakerUserId)} : ${l.text}`).join('\n');
    try {
        await navigator.clipboard.writeText(text);
        copied.value = true;
        setTimeout(() => { copied.value = false; }, 1500);
    } catch {
        toast.show('Impossible de copier le texte', 'error');
    }
};
</script>

<style scoped>
/* Une phrase qui arrive : elle monte de quelques pixels. Pas d'animation de sortie (une phrase ne disparaît pas). */
.tr-line-enter-active { transition: opacity 0.18s ease-out, transform 0.18s ease-out; }
.tr-line-enter-from { opacity: 0; transform: translateY(4px); }

/* `transform` et non `translate` : la propriété `translate` porte déjà le centrage (-translate-x-1/2 de Tailwind 4). */
.tr-jump-enter-active, .tr-jump-leave-active { transition: opacity 0.16s ease, transform 0.16s ease; }
.tr-jump-enter-from, .tr-jump-leave-to { opacity: 0; transform: translateY(6px); }
</style>
