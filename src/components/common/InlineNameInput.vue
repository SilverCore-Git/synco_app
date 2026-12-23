<template>
    <!-- Création « en place » : une ligne de la liste passe en saisie au lieu d'ouvrir une fenêtre pour un seul
         champ (dossier, fichier, catégorie ; plus tard le renommage). Entrée crée, Échap annule. L'erreur reste
         sous la ligne et le nom tapé n'est pas perdu. -->
    <form
        class="flex flex-col"
        :class="bare
            ? 'flex-1 min-w-0 gap-0.5'
            : ['gap-1.5 rounded-xl border transition-colors', error ? 'border-red-500/60' : 'border-(--primary)/60 ring-2 ring-(--primary)/15', compact ? 'p-1.5' : 'p-3 bg-(--bg2)/40']"
        @submit.prevent="submit"
        @keydown.esc.stop.prevent="emit('cancel')"
    >
        <div class="flex items-center gap-3 min-w-0">
            <slot name="icon" />
            <input
                ref="input"
                :value="modelValue"
                type="text"
                maxlength="255"
                autocomplete="off"
                :aria-label="label"
                :placeholder="placeholder"
                :disabled="submitting"
                class="flex-1 min-w-0 bg-transparent outline-none text-(--text) placeholder:text-(--text2)"
                :class="inputClass || (compact ? 'text-[13px] py-1 font-semibold' : bare ? 'text-sm py-0.5 font-semibold' : 'text-sm py-2 font-semibold')"
                @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
            />
            <slot name="after" />
            <button
                type="submit"
                class="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-(--primary) hover:bg-(--primary)/10 transition-colors disabled:opacity-40"
                :class="submitting ? 'pointer-events-none' : ''"
                :disabled="!modelValue.trim() || submitting"
                :aria-label="submitLabel"
            >
                <span v-if="submitting" class="w-3.5 h-3.5 border-2 border-(--primary)/25 border-t-(--primary) rounded-full animate-spin" />
                <i v-else class="bi bi-check-lg text-base" />
            </button>
            <button
                type="button"
                class="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                :disabled="submitting"
                aria-label="Annuler"
                @click="emit('cancel')"
            >
                <i class="bi bi-x-lg text-sm" />
            </button>
        </div>
        <p v-if="error" role="alert" class="text-xs text-red-400" :class="indentClass">{{ error }}</p>
        <slot v-else-if="$slots.meta" name="meta" />
        <p v-else-if="hint" class="text-xs text-(--text2)" :class="indentClass">{{ hint }}</p>
    </form>
</template>

<script setup lang="ts">

import { onMounted, ref } from 'vue';

const props = withDefaults(defineProps<{
    modelValue: string;
    label: string;
    placeholder?: string;
    submitting?: boolean;
    error?: string | null;
    hint?: string;
    /** Version resserrée (barre des salons). */
    compact?: boolean;
    /** Typographie du champ, pour reprendre celle de l'élément qu'il crée (ex. en-tête de catégorie). */
    inputClass?: string;
    /** Sans cadre : la saisie se place dans une carte qui porte déjà bordure et états (FileItemCard). */
    bare?: boolean;
    /** Retrait du texte d'aide pour l'aligner sur le nom quand une icône le précède (classe Tailwind). */
    indentClass?: string;
    /** Libellé du bouton de validation (lecteurs d'écran). */
    submitLabel?: string;
    /** Présélectionne le nom sans son extension (« rapport » dans « rapport.md »), comme un explorateur de fichiers. */
    selectBaseName?: boolean;
}>(), {
    placeholder: '',
    submitting: false,
    error: null,
    hint: 'Entrée pour créer · Échap pour annuler',
    compact: false,
    bare: false,
    indentClass: '',
    submitLabel: 'Créer',
    selectBaseName: false,
});

const emit = defineEmits<{ 'update:modelValue': [value: string]; submit: []; cancel: [] }>();

const input = ref<HTMLInputElement | null>(null);

const submit = () => {
    if (props.modelValue.trim() && !props.submitting) emit('submit');
};

// Le nom proposé est présélectionné : on tape directement par-dessus.
onMounted(() => {
    input.value?.focus();
    const dot = props.selectBaseName ? props.modelValue.lastIndexOf('.') : -1;
    if (dot > 0) input.value?.setSelectionRange(0, dot);
    else input.value?.select();
});

defineExpose({ focus: () => input.value?.focus() });

</script>
