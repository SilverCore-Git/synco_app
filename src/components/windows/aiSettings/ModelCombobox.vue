<template>
    <div class="relative">
        <input :id="id" ref="input" :value="modelValue" type="text" autocomplete="off" spellcheck="false" role="combobox"
            :aria-expanded="open && filtered.length > 0" :aria-controls="listId" aria-autocomplete="list"
            :aria-activedescendant="active >= 0 ? `${listId}-${active}` : undefined"
            class="combo-field font-mono" :class="{ bare }" :style="options.length ? { paddingRight: '2.5rem' } : undefined" :placeholder="placeholder"
            @input="onInput" @focus="open = true" @blur="open = false" @keydown="onKey" />
        <button v-if="options.length" type="button" tabindex="-1" class="absolute right-3 top-1/2 -translate-y-1/2 text-(--text2) hover:text-(--primary) transition-colors"
            aria-label="Afficher les modèles" @mousedown.prevent="toggle">
            <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
        </button>
        <ul v-if="open && filtered.length" :id="listId" role="listbox"
            class="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-xl border border-(--border-color) bg-(--bg) shadow-lg py-1">
            <li v-for="(m, i) in filtered" :id="`${listId}-${i}`" :key="m" role="option" :aria-selected="m === modelValue"
                class="px-4 py-2 text-sm font-mono cursor-pointer flex items-center justify-between gap-2"
                :class="i === active ? 'bg-(--primary)/10 text-(--primary)' : 'text-(--text) hover:bg-(--bg2)'"
                @mousedown.prevent="pick(m)" @mousemove="active = i">
                <span class="truncate">{{ m }}</span>
                <i v-if="m === modelValue" class="bi bi-check2 shrink-0"></i>
            </li>
        </ul>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, useId, watch } from 'vue';

/**
 * Champ de modèle : saisie libre, avec la liste des modèles connus en suggestion (filtrée par le texte tapé).
 * Aucun identifiant n'est imposé : un modèle absent de la liste se tape tel quel.
 */
/** `bare` : sans bordure ni fond, pour un champ posé dans une liste (ModelPickList). */
const props = defineProps<{ modelValue: string; options: string[]; placeholder?: string; id?: string; bare?: boolean }>();
/** `picked` : un modèle choisi dans la liste (clic ou Entrée), par opposition à du texte tapé. */
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void; (e: 'picked', v: string): void }>();

const listId = `models-${useId()}`;
const input = ref<HTMLInputElement | null>(null);
const open = ref(false);
const active = ref(-1);
/** Tant que le membre n'a pas tapé, toute la liste s'affiche (la valeur actuelle ne la filtre pas). */
const typed = ref(false);

const filtered = computed(() => {
    const q = props.modelValue.trim().toLowerCase();
    if (!typed.value || !q) return props.options;
    return props.options.filter(m => m.toLowerCase().includes(q));
});

watch(open, (o) => { if (!o) { typed.value = false; active.value = -1; } });
watch(filtered, () => { active.value = -1; });

const onInput = (e: Event) => {
    typed.value = true;
    open.value = true;
    emit('update:modelValue', (e.target as HTMLInputElement).value);
};
const pick = (m: string) => {
    emit('update:modelValue', m);
    emit('picked', m);
    open.value = false;
};
const toggle = () => {
    open.value = !open.value;
    if (open.value) input.value?.focus();
};
const onKey = (e: KeyboardEvent) => {
    const n = filtered.value.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        open.value = true;
        if (!n) return;
        active.value = e.key === 'ArrowDown' ? (active.value + 1) % n : (active.value - 1 + n) % n;
    } else if (e.key === 'Enter' && open.value && active.value >= 0 && active.value < n) {
        e.preventDefault();
        pick(filtered.value[active.value]!);
    } else if (e.key === 'Escape' && open.value) {
        e.stopPropagation();
        open.value = false;
    }
};
</script>

<style scoped>
.combo-field {
    width: 100%;
    background: var(--bg);
    border: 1px solid var(--border-color);
    padding: 0.75rem 1rem;
    font-size: 0.875rem;
    border-radius: 0.75rem;
    color: var(--text);
    box-shadow: inset 0 2px 4px 0 rgb(0 0 0 / 0.05);
    transition: border-color .15s, box-shadow .15s;
}
.combo-field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.combo-field::placeholder { color: var(--text2); }
.combo-field.bare { border-color: transparent; background: transparent; box-shadow: none; padding-left: 0; }
.combo-field.bare:focus { border-color: transparent; box-shadow: none; }
</style>
