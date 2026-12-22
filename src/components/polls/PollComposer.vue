<template>

    <!-- Mode sondage de la zone de saisie (composables/pollComposer.ts) : options et réglages au-dessus du champ, qui
         porte la question. Même bandeau que les pièces jointes (ChatTimeline.vue). -->
    <div
        class="z-50 mb-2 bg-(--bg)/80 backdrop-blur-3xl rounded-lg border border-(--border-color) max-h-[55vh] overflow-y-auto overscroll-contain"
        role="group"
        aria-label="Sondage"
        @keydown.esc.stop.prevent="emit('cancel')"
    >

        <div class="flex items-center justify-between gap-2 pl-3 pr-1.5 pt-1.5">
            <span class="flex items-center gap-2 text-xs font-semibold text-(--text2)">
                <i class="bi bi-bar-chart" aria-hidden="true" /> Sondage
            </span>
            <button
                type="button"
                class="p-1.5 rounded-lg text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                aria-label="Revenir au message"
                title="Revenir au message"
                :disabled="composer.submitting.value"
                @click="emit('cancel')"
            >
                <i class="bi bi-x-lg text-sm" />
            </button>
        </div>

        <div class="px-3 pb-3 flex flex-col gap-2.5">

            <!-- En tête : visible même quand le panneau défile. -->
            <p v-if="composer.error.value" role="alert" class="flex items-start gap-2 text-[13px] text-red-400">
                <i class="bi bi-exclamation-circle mt-px" aria-hidden="true" />
                <span>{{ composer.error.value }}</span>
            </p>

            <ul class="flex flex-col gap-1.5">
                <li v-for="(_, i) in state.options" :key="keys[i]" class="relative flex items-center">
                    <i
                        class="absolute left-3 bi text-sm text-(--text2) pointer-events-none"
                        :class="state.multipleChoice ? 'bi-square' : 'bi-circle'"
                        aria-hidden="true"
                    />
                    <input
                        :ref="(el) => { inputs[i] = el as HTMLInputElement | null; }"
                        v-model="state.options[i]"
                        type="text"
                        :maxlength="POLL_LIMITS.maxOptionLength"
                        autocomplete="off"
                        :placeholder="`Option ${i + 1}`"
                        :aria-label="`Option ${i + 1}`"
                        :disabled="composer.submitting.value"
                        class="w-full h-9 bg-(--bg) border border-(--text)/10 rounded-lg pl-9 pr-9 text-sm text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 transition-colors"
                        @keydown.enter.prevent="onEnter(i, $event)"
                        @keydown.backspace="onBackspace(i, $event)"
                    />
                    <button
                        v-if="state.options.length > POLL_LIMITS.minOptions"
                        type="button"
                        class="absolute right-1.5 p-1 rounded-md text-(--text2) hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        :aria-label="`Retirer l'option ${i + 1}`"
                        :disabled="composer.submitting.value"
                        @click="remove(i)"
                    >
                        <i class="bi bi-x-lg text-xs" />
                    </button>
                </li>
            </ul>

            <button
                v-if="state.options.length < POLL_LIMITS.maxOptions"
                type="button"
                class="self-start flex items-center gap-2 px-2 py-1 -ml-1 rounded-lg text-[13px] font-medium text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                :disabled="composer.submitting.value"
                @click="add()"
            >
                <i class="bi bi-plus-lg" /> Ajouter une option
            </button>

            <div class="flex flex-wrap items-center gap-2">
                <SelectMenu
                    v-model="visibility"
                    :options="VISIBILITY"
                    aria-label="Qui a voté quoi"
                    :disabled="composer.submitting.value"
                />
                <SelectMenu
                    v-model="choices"
                    :options="CHOICES"
                    aria-label="Choix par personne"
                    :disabled="composer.submitting.value"
                />
                <SelectMenu
                    v-model="state.ending"
                    :options="ENDINGS"
                    prefix="Fin"
                    aria-label="Fin du sondage"
                    :disabled="composer.submitting.value"
                />
                <template v-if="state.ending === 'custom'">
                    <input
                        v-model="state.customDate"
                        type="date"
                        :min="today"
                        aria-label="Date de fin"
                        :disabled="composer.submitting.value"
                        :class="FIELD"
                    />
                    <input
                        v-model="state.customTime"
                        type="time"
                        aria-label="Heure de fin"
                        :disabled="composer.submitting.value"
                        :class="FIELD"
                    />
                </template>
                <label class="inline-flex items-center gap-2.5 h-9 pl-3 pr-2 rounded-xl border border-(--border-color) bg-(--bg) text-[13px] cursor-pointer">
                    <span id="poll-composer-other" class="text-(--text)">Autoriser « Autre »</span>
                    <ToggleSwitch v-model="state.allowOther" aria-labelledby="poll-composer-other" :disabled="composer.submitting.value" />
                </label>
            </div>

        </div>

    </div>

</template>

<script setup lang="ts">

import { computed, nextTick, ref, watch } from 'vue';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import { POLL_LIMITS } from '@/composables/polls';
import { defaultCustomEnd, toDateInput, type PollComposer, type PollEnding } from '@/composables/pollComposer';

const props = defineProps<{ composer: PollComposer }>();

const emit = defineEmits<{
    /** Croix ou Échap : revenir au message (le parent confirme si quelque chose serait perdu). */
    (e: 'cancel'): void;
    /** Ctrl/Cmd+Entrée dans une option. */
    (e: 'publish'): void;
}>();

const VISIBILITY: SelectMenuOption<'visible' | 'anonymous'>[] = [
    { value: 'visible', label: 'Votes visibles', icon: 'bi-eye' },
    { value: 'anonymous', label: 'Votes anonymes', icon: 'bi-incognito' },
];
const CHOICES: SelectMenuOption<'single' | 'multiple'>[] = [
    { value: 'single', label: 'Un seul choix', icon: 'bi-record-circle' },
    { value: 'multiple', label: 'Plusieurs choix', icon: 'bi-check-square' },
];
const ENDINGS: SelectMenuOption<PollEnding>[] = [
    { value: 'none', label: 'Aucune' },
    { value: '1h', label: 'Dans 1 heure' },
    { value: '24h', label: 'Dans 24 heures' },
    { value: '3d', label: 'Dans 3 jours' },
    { value: '1w', label: 'Dans 1 semaine' },
    { value: 'custom', label: 'Personnalisée…' },
];
const FIELD = 'h-9 bg-(--bg) border border-(--border-color) rounded-xl px-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary) transition-colors';

// État du composable partagé avec la zone de saisie (la question est son texte).
const state = props.composer.state;
const today = computed(() => toDateInput(new Date()));
// SelectMenu ne prend que des valeurs texte ou nombre.
const visibility = computed({
    get: () => (state.anonymous ? 'anonymous' : 'visible'),
    set: (v: 'visible' | 'anonymous') => { state.anonymous = v === 'anonymous'; },
});
const choices = computed({
    get: () => (state.multipleChoice ? 'multiple' : 'single'),
    set: (v: 'single' | 'multiple') => { state.multipleChoice = v === 'multiple'; },
});

// Clés stables : retirer l'option 2 ne recycle pas le champ (ni le focus) de l'option 3.
let nextKey = 0;
const keys = ref<number[]>(state.options.map(() => nextKey++));
const inputs = ref<Array<HTMLInputElement | null>>([]);
// Brouillon rechargé : autant de clés que d'options.
watch(() => state.options.length, (n) => {
    while (keys.value.length < n) keys.value.push(nextKey++);
    if (keys.value.length > n) keys.value.length = n;
});

// « Personnalisée » choisie : on repropose demain, heure pleine suivante, si la date gardée est passée.
watch(() => state.ending, (v) => {
    if (v !== 'custom') return;
    const kept = new Date(`${state.customDate}T${state.customTime}`);
    if (Number.isNaN(kept.getTime()) || kept.getTime() <= Date.now()) Object.assign(state, defaultCustomEnd());
});

const focus = (i: number) => nextTick(() => inputs.value[i]?.focus());

const add = (at = state.options.length) => {
    if (state.options.length >= POLL_LIMITS.maxOptions) return;
    state.options.splice(at, 0, '');
    keys.value.splice(at, 0, nextKey++);
    focus(at);
};

const remove = (i: number) => {
    if (state.options.length <= POLL_LIMITS.minOptions) return;
    state.options.splice(i, 1);
    keys.value.splice(i, 1);
    focus(Math.max(0, i - 1));
};

// Entrée : option suivante, ou une nouvelle après la dernière remplie. Ctrl/Cmd+Entrée : publier.
const onEnter = (i: number, e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return emit('publish');
    if (i < state.options.length - 1) return focus(i + 1);
    if (state.options[i]!.trim()) add();
};

// Retour arrière dans une option vide : on la retire et on revient à la précédente.
const onBackspace = (i: number, e: KeyboardEvent) => {
    if (state.options[i] !== '' || state.options.length <= POLL_LIMITS.minOptions) return;
    e.preventDefault();
    remove(i);
};

defineExpose({
    /** Première option vide (ou la première) : Entrée depuis la question tant que le sondage est incomplet. */
    focusFirstEmpty: () => {
        const i = state.options.findIndex(o => !o.trim());
        focus(i === -1 ? 0 : i);
    },
});

</script>
