<template>
    <!-- Liste de choix de Synco, à utiliser à la place d'un <select> natif. Bâtie sur DropDown.vue. -->
    <DropDown ref="dropdown" :align="align" :z-index="zIndex" @toggled="open = $event">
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
            <div role="listbox" :aria-label="ariaLabel || prefix">
                <button
                    v-for="o in options"
                    :key="String(o.value)"
                    type="button"
                    role="option"
                    :aria-selected="o.value === modelValue"
                    class="dropdown-item-style gap-2.5 text-left"
                    :class="{ 'text-(--primary)! font-medium': o.value === modelValue }"
                    @click="emit('update:modelValue', o.value)"
                >
                    <span class="flex-1 min-w-0">
                        <span class="block">{{ o.label }}</span>
                        <span v-if="o.hint" class="block text-xs text-(--text2)">{{ o.hint }}</span>
                    </span>
                    <i class="bi bi-check-lg shrink-0" :class="o.value === modelValue ? 'opacity-100' : 'opacity-0'" aria-hidden="true" />
                </button>
            </div>
        </template>
    </DropDown>
</template>

<script lang="ts">
export interface SelectMenuOption<V> { value: V; label: string; hint?: string }
</script>

<script setup lang="ts" generic="T extends string | number">

import { ref, computed } from 'vue';
import DropDown from '@/components/DropDown.vue';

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
}>(), { placeholder: 'Choisir', align: 'left' });

const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const open = ref(false);
const current = computed(() => props.options.find(o => o.value === props.modelValue));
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
