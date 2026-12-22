<template>
    <!-- Choix d'un espace, comme le filtre de Mes tâches : bouton teinté quand un espace est choisi, logos dans la liste. -->
    <DropDown align="left" content-iner-t-w="min-w-[240px] max-w-[320px]" :z-index="zIndex" @toggled="open => { if (open) query = '' }">
        <template #trigger>
            <button
                type="button"
                class="sp-trigger"
                :class="modelValue ? 'sp-trigger-on' : ''"
                :aria-label="ariaLabel"
            >
                <SpaceLogo v-if="current?.space" :name="$p(current.space.name)" :logo="current.space.logo" :size="16" />
                <i v-else class="bi" :class="current?.icon ?? 'bi-folder2'" />
                <span class="truncate max-w-44">{{ current?.label ?? allLabel }}</span>
                <i class="bi bi-chevron-down text-[10px] opacity-60" />
            </button>
        </template>
        <template #content>
            <div class="flex flex-col gap-0.5" role="listbox" :aria-label="ariaLabel">
                <!-- Recherche dès qu'il y a beaucoup d'espaces (orgs de 1 000 membres et plus). -->
                <div v-if="spaces.length > SEARCH_FROM" class="relative mb-1" @click.stop>
                    <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-(--text2)" />
                    <input v-model="query" type="search" placeholder="Rechercher un espace" aria-label="Rechercher un espace"
                        class="w-full h-8 pl-7 pr-2 rounded-lg bg-(--bg2) border border-(--border-color) text-xs text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)" />
                </div>
                <button
                    v-for="o in fixedOptions"
                    :key="String(o.value)"
                    type="button"
                    role="option"
                    :aria-selected="modelValue === o.value"
                    class="sp-row"
                    :class="{ 'sp-row-on': modelValue === o.value }"
                    @click="emit('update:modelValue', o.value)"
                >
                    <i class="bi shrink-0" :class="o.icon" />
                    {{ o.label }}
                </button>
                <div v-if="filteredSpaces.length" class="h-px bg-(--border-color) my-1" />
                <div class="max-h-72 overflow-y-auto flex flex-col gap-0.5">
                    <button
                        v-for="s in filteredSpaces"
                        :key="s.id"
                        type="button"
                        role="option"
                        :aria-selected="modelValue === s.id"
                        class="sp-row"
                        :class="{ 'sp-row-on': modelValue === s.id }"
                        @click="emit('update:modelValue', s.id)"
                    >
                        <SpaceLogo :name="$p(s.name)" :logo="s.logo" :size="16" />
                        <span class="truncate">{{ $p(s.name) }}</span>
                    </button>
                    <p v-if="query.trim() && !filteredSpaces.length" class="px-2.5 py-2 text-xs text-(--text2)">Aucun espace ne correspond.</p>
                </div>
            </div>
        </template>
    </DropDown>
</template>

<script lang="ts">
export interface SpacePickerSpace { id: string; name: string; logo?: string | null }
export interface SpacePickerExtra { value: string; label: string; icon: string }
</script>

<script setup lang="ts">
import { computed, ref } from 'vue';
import DropDown from '@/components/DropDown.vue';
import SpaceLogo from './SpaceLogo.vue';

const props = withDefaults(defineProps<{
    /** `null` : tous les espaces ; sinon l'identifiant d'un espace ou la valeur d'une option en plus (`extras`). */
    modelValue: string | null;
    spaces: SpacePickerSpace[];
    allLabel?: string;
    /** Options après « Tous », avant la liste (ex. Personnel, Hors espaces). */
    extras?: SpacePickerExtra[];
    ariaLabel?: string;
    /** À passer (ex. 2100) quand le menu s'ouvre depuis une Popup, cf. DropDown.vue. */
    zIndex?: number;
}>(), { allLabel: 'Tous les espaces', extras: () => [], ariaLabel: 'Espace' });

const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>();

const SEARCH_FROM = 8;
const query = ref('');

const fixedOptions = computed(() => [{ value: null as string | null, label: props.allLabel, icon: 'bi-collection' }, ...props.extras]);
const filteredSpaces = computed(() => {
    const q = query.value.trim().toLowerCase();
    return q ? props.spaces.filter(s => s.name.toLowerCase().includes(q)) : props.spaces;
});
const current = computed(() => {
    if (!props.modelValue) return null;
    const extra = props.extras.find(e => e.value === props.modelValue);
    if (extra) return { label: extra.label, icon: extra.icon, space: null };
    const space = props.spaces.find(s => s.id === props.modelValue);
    return space ? { label: space.name, icon: null, space } : { label: 'Espace', icon: 'bi-folder2', space: null };
});
</script>

<style scoped>
.sp-trigger {
    display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 0.75rem; border-radius: 0.75rem;
    font-size: 0.75rem; font-weight: 700; white-space: nowrap; cursor: pointer; transition: background-color 150ms, color 150ms;
    color: var(--text2); background: color-mix(in srgb, var(--text) 5%, transparent);
}
.sp-trigger:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.sp-trigger-on, .sp-trigger-on:hover { color: var(--primary); background: color-mix(in srgb, var(--primary) 15%, transparent); }
.sp-trigger:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.sp-row {
    display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.375rem 0.625rem; border-radius: 0.5rem; text-align: left;
    font-size: 0.75rem; font-weight: 700; color: var(--text); cursor: pointer; transition: background-color 150ms;
}
.sp-row:hover { background: color-mix(in srgb, var(--text) 5%, transparent); }
.sp-row-on, .sp-row-on:hover { color: var(--primary); background: color-mix(in srgb, var(--primary) 15%, transparent); }
</style>
