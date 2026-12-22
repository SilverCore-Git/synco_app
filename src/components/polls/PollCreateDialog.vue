<template>

    <Popup :is-open="isOpen" :origin-point="originPoint" @close="close">

        <template #title>Nouveau sondage</template>

        <form id="create-poll-form" class="flex flex-col gap-5" @submit.prevent="submit">

            <div class="flex flex-col gap-2 min-w-0">
                <label for="create-poll-question" class="text-xs font-bold text-(--text2) uppercase tracking-wider">Question</label>
                <input
                    id="create-poll-question"
                    ref="questionInput"
                    v-model="question"
                    type="text"
                    :maxlength="POLL_LIMITS.maxQuestionLength"
                    autocomplete="off"
                    placeholder="Ex : on se retrouve quel jour ?"
                    :disabled="submitting"
                    :class="INPUT"
                />
            </div>

            <div class="flex flex-col gap-2 min-w-0">
                <span id="create-poll-options" class="text-xs font-bold text-(--text2) uppercase tracking-wider">Options</span>
                <ul class="flex flex-col gap-2" aria-labelledby="create-poll-options">
                    <li v-for="(_, i) in options" :key="optionKeys[i]" class="relative">
                        <input
                            :ref="(el) => { optionInputs[i] = el as HTMLInputElement | null; }"
                            v-model="options[i]"
                            type="text"
                            :maxlength="POLL_LIMITS.maxOptionLength"
                            autocomplete="off"
                            :placeholder="`Option ${i + 1}`"
                            :aria-label="`Option ${i + 1}`"
                            :disabled="submitting"
                            :class="[INPUT, 'pr-11']"
                            @keydown.enter.prevent="onOptionEnter(i)"
                            @keydown.backspace="onOptionBackspace(i, $event)"
                        />
                        <button
                            v-if="options.length > POLL_LIMITS.minOptions"
                            type="button"
                            class="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-(--text2) hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            :aria-label="`Retirer l'option ${i + 1}`"
                            :disabled="submitting"
                            @click="removeOption(i)"
                        >
                            <i class="bi bi-x-lg text-sm" />
                        </button>
                    </li>
                </ul>
                <button
                    v-if="options.length < POLL_LIMITS.maxOptions"
                    type="button"
                    class="self-start flex items-center gap-2 px-2 py-1.5 -ml-2 rounded-lg text-sm font-medium text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                    :disabled="submitting"
                    @click="addOption()"
                >
                    <i class="bi bi-plus-lg" /> Ajouter une option
                </button>
            </div>

            <div class="flex flex-col gap-2.5">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Qui a voté quoi</span>
                <ChoiceGroup v-model="visibility" aria-label="Qui a voté quoi" :disabled="submitting" :options="VISIBILITY" />
            </div>

            <div class="flex flex-col gap-2.5">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Choix par personne</span>
                <ChoiceGroup v-model="choices" aria-label="Choix par personne" :disabled="submitting" :options="CHOICES" />
            </div>

            <div class="flex flex-col gap-2.5">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Fin du sondage</span>
                <ChoiceGroup v-model="ending" aria-label="Fin du sondage" :disabled="submitting" :options="ENDING" />
                <div v-if="ending === 'date'" class="grid grid-cols-[1fr_auto] gap-2">
                    <input
                        v-model="endDate"
                        type="date"
                        :min="todayInput"
                        aria-label="Date de fin"
                        :disabled="submitting"
                        :class="INPUT"
                    />
                    <input
                        v-model="endTime"
                        type="time"
                        aria-label="Heure de fin"
                        :disabled="submitting"
                        :class="[INPUT, 'w-32']"
                    />
                </div>
            </div>

            <label class="flex items-center justify-between gap-4 cursor-pointer">
                <span class="min-w-0">
                    <span id="create-poll-other" class="block text-sm font-semibold text-(--text)">Autoriser « Autre »</span>
                    <span class="block mt-0.5 text-[13px] text-(--text2)">Chacun peut ajouter sa propre option.</span>
                </span>
                <ToggleSwitch v-model="allowOther" aria-labelledby="create-poll-other" :disabled="submitting" />
            </label>

            <div v-if="shownError" role="alert" class="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">
                <i class="bi bi-exclamation-circle mt-0.5" />
                <span>{{ shownError }}</span>
            </div>

        </form>

        <template #footer>

            <button type="button" class="default" :disabled="submitting" @click="close">Annuler</button>

            <button
                type="submit"
                form="create-poll-form"
                class="primary"
                :class="submitting ? 'loader' : ''"
                :disabled="submitting || !question.trim()"
            >
                Publier le sondage
            </button>

        </template>

    </Popup>

</template>

<script setup lang="ts">

import { computed, nextTick, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import ChoiceGroup, { type ChoiceOption } from '@/components/common/ChoiceGroup.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import { POLL_LIMITS, draftProblem, type PollDraft } from '@/composables/polls';

const props = withDefaults(defineProps<{
    isOpen: boolean;
    submitting?: boolean;
    /** Échec de l'envoi, affiché sous le formulaire (le brouillon reste). */
    error?: string | null;
    originPoint?: { x: number; y: number } | null;
}>(), { submitting: false, error: null, originPoint: null });

const emit = defineEmits<{
    (e: 'close'): void;
    (e: 'submit', draft: PollDraft): void;
}>();

// Même champ que « Nouveau salon » (CreateNewThread.vue).
const INPUT = 'w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl px-4 py-3 text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20 transition-all disabled:opacity-60';

const VISIBILITY: ChoiceOption<'visible' | 'anonymous'>[] = [
    { value: 'visible', label: 'Visible', icon: 'bi-eye' },
    { value: 'anonymous', label: 'Anonyme', icon: 'bi-incognito' },
];
const CHOICES: ChoiceOption<'single' | 'multiple'>[] = [
    { value: 'single', label: 'Un seul' },
    { value: 'multiple', label: 'Plusieurs' },
];
const ENDING: ChoiceOption<'none' | 'date'>[] = [
    { value: 'none', label: 'Sans fin' },
    { value: 'date', label: 'À une date' },
];

const question = ref('');
const options = ref<string[]>(['', '']);
// Clés stables : retirer l'option 2 ne doit pas recycler le champ (ni son focus) de l'option 3.
let nextKey = 0;
const optionKeys = ref<number[]>([nextKey++, nextKey++]);
const optionInputs = ref<Array<HTMLInputElement | null>>([]);
const questionInput = ref<HTMLInputElement | null>(null);
const visibility = ref<'visible' | 'anonymous'>('visible');
const choices = ref<'single' | 'multiple'>('single');
const ending = ref<'none' | 'date'>('none');
const allowOther = ref(false);
const endDate = ref('');
const endTime = ref('');
const localError = ref<string | null>(null);

const pad = (n: number) => String(n).padStart(2, '0');
const dateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayInput = computed(() => dateInput(new Date()));

/** Fin proposée : demain, à l'heure pleine suivante. */
const defaultEnd = () => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    endDate.value = dateInput(d);
    endTime.value = `${pad(d.getHours())}:00`;
};

const endsAt = computed<Date | null>(() => {
    if (ending.value !== 'date' || !endDate.value || !endTime.value) return null;
    const d = new Date(`${endDate.value}T${endTime.value}`);
    return Number.isNaN(d.getTime()) ? null : d;
});

const shownError = computed(() => localError.value ?? props.error);

const reset = () => {
    question.value = '';
    options.value = ['', ''];
    optionKeys.value = [nextKey++, nextKey++];
    visibility.value = 'visible';
    choices.value = 'single';
    ending.value = 'none';
    allowOther.value = false;
    localError.value = null;
    defaultEnd();
};

watch(() => props.isOpen, (open) => {
    if (!open) return;
    reset();
    nextTick(() => questionInput.value?.focus());
}, { immediate: true });

watch(ending, (v) => { if (v === 'date' && !endDate.value) defaultEnd(); });
watch([question, options, endsAt], () => { localError.value = null; }, { deep: true });

const focusOption = (i: number) => nextTick(() => optionInputs.value[i]?.focus());

const addOption = (at = options.value.length) => {
    if (options.value.length >= POLL_LIMITS.maxOptions) return;
    options.value.splice(at, 0, '');
    optionKeys.value.splice(at, 0, nextKey++);
    focusOption(at);
};

const removeOption = (i: number) => {
    if (options.value.length <= POLL_LIMITS.minOptions) return;
    options.value.splice(i, 1);
    optionKeys.value.splice(i, 1);
    focusOption(Math.max(0, i - 1));
};

// Entrée : option suivante (ou une nouvelle après la dernière remplie).
const onOptionEnter = (i: number) => {
    if (i < options.value.length - 1) return focusOption(i + 1);
    if (options.value[i]!.trim()) addOption();
};

// Retour arrière dans une option vide : on la retire et on revient à la précédente.
const onOptionBackspace = (i: number, e: KeyboardEvent) => {
    if (options.value[i] !== '' || options.value.length <= POLL_LIMITS.minOptions) return;
    e.preventDefault();
    removeOption(i);
};

const close = () => { if (!props.submitting) emit('close'); };

const submit = () => {
    if (props.submitting) return;
    if (ending.value === 'date' && !endsAt.value) { localError.value = 'Choisissez une date et une heure de fin.'; return; }
    const draft: PollDraft = {
        question: question.value.trim(),
        options: options.value.map(o => o.trim()).filter(Boolean),
        anonymous: visibility.value === 'anonymous',
        multipleChoice: choices.value === 'multiple',
        allowOther: allowOther.value,
        endsAt: endsAt.value,
    };
    const problem = draftProblem(draft);
    if (problem) { localError.value = problem; return; }
    emit('submit', draft);
};

</script>
