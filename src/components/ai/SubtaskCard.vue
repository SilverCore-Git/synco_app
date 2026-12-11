<template>
    <section class="subtask rounded-2xl border border-(--border-color) bg-(--bg2) overflow-hidden" :class="`is-${tone}`" :aria-label="`Sous-tâche : ${heading}`">

        <header class="flex items-start gap-3 px-4 pt-3.5 pb-3">
            <div class="badge w-8 h-8 rounded-xl flex items-center justify-center shrink-0" aria-hidden="true">
                <i class="bi" :class="PROFILE_ICON[subtask.profile]"></i>
            </div>
            <div class="flex-1 min-w-0">
                <h4 class="font-bold text-sm text-(--text) leading-snug break-words">{{ heading }}</h4>
                <p class="text-xs text-(--text2) mt-0.5 break-words">
                    {{ PROFILE_LABEL[subtask.profile] }}<template v-if="subtask.model"> · <span class="font-mono">{{ subtask.model }}</span></template><template v-if="subtask.tier"> · palier {{ TIER_LABEL[subtask.tier] }}</template>
                </p>
            </div>
            <span class="state shrink-0" role="status">
                <span class="dot" :class="{ live }" aria-hidden="true"></span>
                {{ STATE_LABEL[subtask.state] }}
            </span>
        </header>

        <p v-if="facts" class="px-4 pb-3 text-xs text-(--text2) tabular-nums">{{ facts }}</p>

        <p v-if="subtask.fallback" class="note mx-4 mb-3" role="note">
            <i class="bi bi-arrow-return-right" aria-hidden="true"></i>
            Sans accord pour un autre fournisseur : la sous-tâche est restée chez le fournisseur de la conversation.
        </p>

        <button v-if="hasBody" type="button" class="toggle" :aria-expanded="open" @click="open = !open">
            <i class="bi" :class="open ? 'bi-chevron-down' : 'bi-chevron-right'" aria-hidden="true"></i>
            {{ open ? 'Masquer' : (live ? 'Suivre en direct' : 'Voir le détail') }}
        </button>

        <div v-if="open && hasBody" class="body px-4 pb-4">
            <!-- Texte d'un enfant : jamais fiable, affiché comme texte seulement (jamais v-html, jamais rendu en Markdown). -->
            <template v-if="subtask.result">
                <p class="body-label">Résultat</p>
                <pre class="stream">{{ subtask.result }}</pre>
            </template>
            <template v-else-if="subtask.text">
                <p class="body-label">{{ live ? 'En direct' : 'Dernier flux' }}</p>
                <pre ref="stream" class="stream" tabindex="0" aria-live="off"><template v-if="subtask.truncated">… </template>{{ subtask.text }}</pre>
            </template>
            <p v-else class="text-xs text-(--text2)">{{ live ? 'La sous-tâche n’a pas encore écrit.' : 'Aucun texte conservé : seul le résultat entre dans la conversation.' }}</p>
        </div>

        <p v-if="subtask.proposals" class="proposals px-4 py-2.5 text-xs">
            <i class="bi bi-clipboard-check" aria-hidden="true"></i>
            {{ subtask.proposals }} {{ subtask.proposals > 1 ? 'modifications proposées' : 'modification proposée' }} : elles passent par le plan, rien n’est modifié sans votre accord.
        </p>
    </section>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
    PROFILE_LABEL, STATE_LABEL, TIER_LABEL, actionsLabel, durationLabel, isTerminal, tokensLabel, type SubagentProfile, type SubtaskView,
} from '@/services/aiRuntime/conversation/subagentFrames';

/**
 * Carte « Sous-tâche » (15 §2.7) : titre, profil en clair, modèle, état, durée, tokens, « a exécuté 2 actions » ; dépliée,
 * le flux en direct puis le résultat. Tout le texte vient d'un enfant (non fiable) : texte brut, borné en amont.
 */
const props = defineProps<{ subtask: SubtaskView; /** Dépliée dès l'affichage (aperçus, tests). */ startOpen?: boolean }>();

const PROFILE_ICON: Record<SubagentProfile, string> = { synco: 'bi-diagram-2', web: 'bi-globe2', analyst: 'bi-clipboard-data' };

const open = ref(props.startOpen === true);
const stream = ref<HTMLElement | null>(null);
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

const live = computed(() => !isTerminal(props.subtask.state));
const tone = computed(() => (live.value ? 'live' : props.subtask.state === 'done' ? 'done' : 'bad'));
const heading = computed(() => props.subtask.title || 'Sous-tâche');
const hasBody = computed(() => !!(props.subtask.result || props.subtask.text || live.value));

const facts = computed(() => {
    const s = props.subtask;
    return [durationLabel(s.startedAt, s.endedAt, now.value), actionsLabel(s.actions), s.tokens > 0 ? tokensLabel(s.tokens) : '']
        .filter(Boolean).join(' · ');
});

onMounted(() => { timer = setInterval(() => { if (live.value) now.value = Date.now(); }, 1000); });
onBeforeUnmount(() => { if (timer) clearInterval(timer); });

// Le flux suit sa fin tant que la carte est dépliée et que la sous-tâche écrit.
watch(() => props.subtask.text, async () => {
    if (!open.value || !live.value) return;
    await nextTick();
    if (stream.value) stream.value.scrollTop = stream.value.scrollHeight;
});
</script>

<style scoped>
.badge { background: color-mix(in srgb, var(--primary) 14%, transparent); color: var(--primary); }
.is-bad .badge { background: color-mix(in srgb, #ef4444 14%, transparent); color: #ef4444; }
.state { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.75rem; font-weight: 700; color: var(--text2); white-space: nowrap; }
.is-live .state { color: var(--primary); }
.is-done .state { color: var(--text); }
.is-bad .state { color: #ef4444; }
.dot { width: 0.5rem; height: 0.5rem; border-radius: 999px; background: currentColor; opacity: 0.55; }
.dot.live { opacity: 1; animation: subtask-pulse 1.2s ease-in-out infinite; }
.note { display: flex; gap: 0.5rem; align-items: flex-start; font-size: 0.75rem; line-height: 1.4; color: var(--text2); padding: 0.5rem 0.65rem; border-radius: 0.75rem; background: color-mix(in srgb, var(--text) 6%, transparent); }
.toggle { display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.55rem 1rem; font-size: 0.75rem; font-weight: 700; color: var(--text2); text-align: left; background: color-mix(in srgb, var(--text) 4%, transparent); }
.toggle:hover { color: var(--text); background: color-mix(in srgb, var(--text) 8%, transparent); }
.toggle:focus-visible, .stream:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
.body { padding-top: 0.75rem; background: color-mix(in srgb, var(--text) 4%, transparent); }
.body-label { font-size: 0.75rem; font-weight: 700; color: var(--text2); margin-bottom: 0.35rem; }
.stream { margin: 0; max-height: 14rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 0.8rem; line-height: 1.5; color: var(--text); }
.proposals { display: flex; gap: 0.5rem; align-items: flex-start; color: var(--text); background: color-mix(in srgb, var(--primary) 8%, transparent); }
.proposals .bi { color: var(--primary); margin-top: 0.1rem; }
@keyframes subtask-pulse { 0%, 100% { opacity: 0.35; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .dot.live { animation: none; } }
</style>
