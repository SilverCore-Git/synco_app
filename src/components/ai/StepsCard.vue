<template>
    <section v-if="steps.length" class="steps-card rounded-2xl border border-(--border-color) bg-(--bg2) overflow-hidden" aria-labelledby="steps-title">

        <header class="flex items-center gap-3 px-4 pt-3.5 pb-3">
            <div class="w-8 h-8 rounded-xl bg-(--primary)/15 text-(--primary) flex items-center justify-center shrink-0">
                <i class="bi bi-list-check text-base" aria-hidden="true"></i>
            </div>
            <h4 id="steps-title" class="flex-1 min-w-0 font-bold text-sm text-(--text) truncate">
                {{ finished ? 'Étapes terminées' : 'Étapes' }}
            </h4>
            <span class="text-xs font-semibold tabular-nums text-(--text2)" :class="{ 'text-(--primary)': finished }">{{ progress.done }}/{{ progress.total }}</span>
        </header>

        <!-- Une case par étape : la barre se lit d'un coup d'œil, sans chiffre. -->
        <div class="flex gap-1 px-4 pb-3" aria-hidden="true">
            <span v-for="s in steps" :key="s.id" class="seg" :class="`seg-${s.state}`"></span>
        </div>

        <ol class="px-2 pb-2" aria-label="Liste des étapes">
            <li v-if="folded > 0">
                <button type="button" class="fold" :aria-expanded="open" @click="open = !open">
                    <i class="bi" :class="open ? 'bi-chevron-down' : 'bi-chevron-right'" aria-hidden="true"></i>
                    {{ folded }} {{ folded > 1 ? 'étapes passées' : 'étape passée' }}
                </button>
            </li>
            <li v-for="s in visible" :key="s.id" class="step" :class="`step-${s.state}`" :aria-current="s.state === 'in_progress' ? 'step' : undefined">
                <span class="mark" aria-hidden="true">
                    <i v-if="s.state === 'done'" class="bi bi-check-lg"></i>
                    <i v-else-if="s.state === 'skipped'" class="bi bi-dash-lg"></i>
                    <i v-else-if="s.state === 'failed'" class="bi bi-x-lg"></i>
                    <span v-else-if="s.state === 'in_progress'" class="pulse"></span>
                </span>
                <span class="flex-1 min-w-0 text-[13px] leading-snug break-words">{{ s.title }}</span>
                <span class="sr-only">{{ STATE_LABEL[s.state] }}</span>
            </li>
        </ol>
    </section>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { progressOf, type Step } from '@/services/agent/steps';

/**
 * Carte « Étapes » (15 §1.4) : la liste que l'agent tient avec `update_steps`, mise à jour en place. Informative,
 * jamais un accord. Le texte vient du modèle : affiché comme texte seulement. Les étapes passées se replient.
 */
const props = defineProps<{ steps: readonly Step[] }>();

const STATE_LABEL: Record<Step['state'], string> = {
    pending: 'à faire', in_progress: 'en cours', done: 'faite', skipped: 'écartée', failed: 'échouée',
};

const open = ref(false);
const progress = computed(() => progressOf(props.steps));
const finished = computed(() => props.steps.length > 0 && progress.value.done >= props.steps.length);

/** Étapes closes en tête de liste, repliées : on garde visible la dernière close, l'étape en cours et la suite. */
const folded = computed(() => {
    if (finished.value) return 0;
    const firstOpen = props.steps.findIndex(s => s.state !== 'done' && s.state !== 'skipped');
    return Math.max(0, firstOpen - 1);
});
const visible = computed(() => (open.value ? props.steps : props.steps.slice(folded.value)));
</script>

<style scoped>
.seg { flex: 1 1 0; height: 0.3rem; border-radius: 999px; background: color-mix(in srgb, var(--text) 12%, transparent); transition: background-color 0.25s; }
.seg-done, .seg-skipped { background: var(--primary); }
.seg-skipped { opacity: 0.45; }
.seg-in_progress { background: color-mix(in srgb, var(--primary) 55%, transparent); }
.seg-failed { background: #ef4444; }

.step { display: flex; align-items: flex-start; gap: 0.65rem; padding: 0.45rem 0.6rem; border-radius: 0.75rem; color: var(--text2); transition: background-color 0.2s; }
.step-in_progress { background: color-mix(in srgb, var(--primary) 10%, transparent); color: var(--text); font-weight: 600; }
.step-done { color: var(--text); }
.step-skipped { color: var(--text2); text-decoration: line-through; }
.step-failed { color: #ef4444; }
.mark { display: grid; place-items: center; width: 1.15rem; height: 1.15rem; margin-top: 0.05rem; border-radius: 999px; flex-shrink: 0; font-size: 0.7rem; border: 2px solid color-mix(in srgb, var(--text) 22%, transparent); }
.step-done .mark { background: var(--primary); border-color: var(--primary); color: #fff; }
.step-skipped .mark { border-color: color-mix(in srgb, var(--text) 30%, transparent); }
.step-failed .mark { border-color: #ef4444; color: #ef4444; }
.step-in_progress .mark { border-color: var(--primary); }
.pulse { width: 0.45rem; height: 0.45rem; border-radius: 999px; background: var(--primary); animation: steps-pulse 1.2s ease-in-out infinite; }
.fold { display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.4rem 0.6rem; border-radius: 0.75rem; font-size: 0.75rem; font-weight: 600; color: var(--text2); text-align: left; }
.fold:hover { background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.fold:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
@keyframes steps-pulse { 0%, 100% { opacity: 0.35; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } .seg, .step { transition: none; } }
</style>
