<template>
    <!-- Liste de choix de Synco, à utiliser à la place d'un <select> natif. Bâtie sur DropDown.vue. -->
    <DropDown ref="dropdown" :align="align" :z-index="zIndex" @toggled="onToggled">
        <template #trigger>
            <button
                :id="id"
                type="button"
                class="select-menu-trigger"
                :class="{ 'select-menu-open': open }"
                aria-haspopup="listbox"
                :aria-expanded="open"
                :aria-label="ariaLabel"
                :disabled="disabled"
            >
                <span v-if="prefix" class="text-(--text2)">{{ prefix }}</span>
                <span class="font-medium text-(--text) truncate">{{ current?.label ?? placeholder }}</span>
                <i class="bi bi-chevron-down text-[10px] text-(--text2) transition-transform" :class="{ 'rotate-180': open }" aria-hidden="true" />
            </button>
        </template>
        <template #content>
            <!-- Recherche (optionnelle) : un clic dedans ne doit pas refermer le menu (DropDown ferme au clic sur son contenu). -->
            <div v-if="searchable" class="relative mb-1" @click.stop>
                <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                <input
                    ref="searchInput"
                    v-model="query"
                    type="text"
                    :placeholder="searchPlaceholder"
                    :aria-label="searchPlaceholder"
                    class="w-full h-9 bg-(--bg2)/30 border border-(--text)/10 rounded-lg pl-8 pr-3 text-sm text-(--text) placeholder:text-(--text2)/60 focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20"
                    @keydown.enter.prevent="pickFirst"
                    @keydown.esc.prevent="dropdown?.closeDropdown()"
                />
            </div>
            <div role="listbox" :aria-label="ariaLabel || prefix" class="max-h-72 overflow-y-auto overscroll-contain">
                <p v-if="!filtered.length" class="px-3 py-2 text-sm text-(--text2)">Aucun résultat</p>
                <template v-for="(o, i) in filtered" :key="String(o.value)">
                <p
                    v-if="o.group && o.group !== filtered[i - 1]?.group"
                    role="presentation"
                    class="px-3 pt-2.5 pb-1 text-[10px] font-bold text-(--text2) uppercase tracking-wider"
                >{{ o.group }}</p>
                <button
                    type="button"
                    role="option"
                    :aria-selected="o.value === modelValue"
                    class="dropdown-item-style gap-2.5 text-left"
                    :class="{ 'text-(--primary)! font-medium': o.value === modelValue }"
                    @click="emit('update:modelValue', o.value)"
                >
                    <i v-if="o.icon" class="shrink-0 text-base" :class="o.icon" aria-hidden="true" />
                    <span class="flex-1 min-w-0">
                        <span class="block">{{ o.label }}</span>
                        <span v-if="o.hint" class="block text-xs text-(--text2)">{{ o.hint }}</span>
                    </span>
                    <i class="bi bi-check-lg shrink-0" :class="o.value === modelValue ? 'opacity-100' : 'opacity-0'" aria-hidden="true" />
                </button>
                </template>
            </div>
        </template>
    </DropDown>
</template>

<script lang="ts">
export interface SelectMenuOption<V> {
    value: V;
    label: string;
    hint?: string;
    /** Intitulé de section : un en-tête s'affiche quand il change d'une option à la suivante. */
    group?: string;
    /** Classes d'une icône Bootstrap (ex. « bi-filetype-csv text-green-500 »). */
    icon?: string;
}
</script>

<script setup lang="ts" generic="T extends string | number">

import { ref, computed, nextTick } from 'vue';
import DropDown from '@/components/DropDown.vue';
import { fold } from '@/assets/utils/fold';

const props = withDefaults(defineProps<{
    modelValue: T;
    options: SelectMenuOption<T>[];
    /** Texte gris avant la valeur, dans le bouton (ex. « Valable »). */
    prefix?: string;
    placeholder?: string;
    ariaLabel?: string;
    id?: string;
    disabled?: boolean;
    align?: 'left' | 'right';
    /** À passer (ex. 2100) quand la liste s'ouvre depuis une Popup, cf. DropDown.vue. */
    zIndex?: number;
    /** Champ de recherche en tête de liste (libellé et indice), pour les longues listes. */
    searchable?: boolean;
    searchPlaceholder?: string;
}>(), { placeholder: 'Choisir', align: 'left', searchPlaceholder: 'Rechercher' });

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const dropdown = ref<InstanceType<typeof DropDown> | null>(null);
const searchInput = ref<HTMLInputElement | null>(null);
const open = ref(false);
const query = ref('');
const current = computed(() => props.options.find(o => o.value === props.modelValue));

const filtered = computed(() => {
    const q = fold(query.value.trim());
    if (!props.searchable || !q) return props.options;
    return props.options.filter(o => fold(`${o.label} ${o.hint ?? ''} ${o.group ?? ''}`).includes(q));
});

const onToggled = (isOpen: boolean) => {
    open.value = isOpen;
    if (!isOpen || !props.searchable) return;
    query.value = '';
    nextTick(() => searchInput.value?.focus());
};

/** Entrée dans la recherche : prend le premier résultat. */
const pickFirst = () => {
    const first = filtered.value[0];
    if (!first) return;
    emit('update:modelValue', first.value);
    dropdown.value?.closeDropdown();
};
</script>

<style scoped>
.select-menu-trigger {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.25rem;
    max-width: 100%;
    padding: 0 0.75rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    font-size: 0.8125rem;
    white-space: nowrap;
    cursor: pointer;
    transition: border-color 150ms;
}
.select-menu-trigger:hover,
.select-menu-open { border-color: color-mix(in srgb, var(--text) 25%, transparent); }
.select-menu-trigger:focus-visible { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.select-menu-trigger:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
