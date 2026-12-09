<template>
    <div ref="root" class="relative">
        <button type="button" :class="UI.input + ' flex items-center justify-between gap-2 text-left'" aria-haspopup="listbox" :aria-expanded="open"
            :aria-label="`${label} : ${modelValue ? modelValue.name : emptyLabel}`" @click="toggle">
            <span class="truncate" :class="{ 'text-(--text2)': !modelValue }">{{ modelValue ? modelValue.name : emptyLabel }}</span>
            <i class="bi bi-chevron-expand text-(--text2) shrink-0" aria-hidden="true"></i>
        </button>
        <div v-if="open" class="absolute z-30 mt-1 w-full min-w-[18rem] rounded-2xl bg-(--bg) p-2 shadow-2xl border border-(--text)/10" @keydown="onKeyDown">
            <div class="relative">
                <i class="bi bi-search absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text2)" aria-hidden="true"></i>
                <input ref="input" v-model="text" :class="UI.input + ' !pl-10'" placeholder="Rechercher une organisation" aria-label="Rechercher une organisation"
                    role="combobox" aria-expanded="true" :aria-controls="listId" @input="active = 0" />
            </div>
            <ul :id="listId" role="listbox" aria-label="Organisations" class="mt-2 max-h-64 overflow-y-auto">
                <li v-if="clearable && modelValue">
                    <button type="button" class="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-(--text2) hover:bg-(--text)/5" @click="choose(null)">
                        <i class="bi bi-x-lg" aria-hidden="true"></i>{{ emptyLabel }}
                    </button>
                </li>
                <li v-for="(org, index) in items" :key="org.id" role="option" :aria-selected="modelValue?.id === org.id">
                    <button type="button" tabindex="-1" class="w-full truncate rounded-lg px-2 py-2 text-left text-sm hover:bg-(--text)/5"
                        :class="[index === active ? 'bg-(--primary)/10 text-(--primary)' : '', modelValue?.id === org.id ? 'font-bold' : '']" @click="choose(org)">{{ org.name }}</button>
                </li>
            </ul>
            <p v-if="paged.loading.value" class="px-2 py-3 text-sm text-(--text2)">Recherche…</p>
            <p v-if="paged.error.value" role="alert" class="px-2 py-3 text-sm text-red-500">{{ paged.error.value }}</p>
            <p v-if="!paged.loading.value && !paged.error.value && items.length === 0" class="px-2 py-3 text-sm text-(--text2)">Aucune organisation ne correspond.</p>
            <button v-if="paged.hasNext()" type="button" class="default w-full mt-1 text-xs" :disabled="paged.more.value" @click="paged.next()">{{ paged.more.value ? 'Chargement…' : 'Voir plus' }}</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { usePaged, type OrgSearchResult } from '@/services/adminPrivacy';
import { UI, usePrivacy } from './usePrivacy';

export interface OrgChoice { id: string; name: string }

/**
 * Liste déroulante cherchable et paginée côté serveur : les organisations se comptent par milliers, jamais de liste
 * complète en mémoire. La recherche part 300 ms après la frappe ; « Voir plus » suit le curseur.
 */
withDefaults(defineProps<{ modelValue: OrgChoice | null; emptyLabel: string; clearable?: boolean; label: string }>(), { clearable: true });
const emit = defineEmits<{ 'update:modelValue': [value: OrgChoice | null] }>();

const { call, orgNames } = usePrivacy();
const root = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const open = ref(false);
const text = ref('');
const search = ref('');
const active = ref(0);
const listId = `orgpick-${Math.random().toString(36).slice(2, 8)}`;

const paged = usePaged<OrgSearchResult & { nextCursor: string | null }>((cursor) => call<OrgSearchResult>('/orgs', { query: { search: search.value, cursor } }));
const items = computed(() => paged.pages.value.flatMap((page) => page.items));
watch(items, (list) => { for (const org of list) orgNames.set(org.id, org.name); });

let timer: ReturnType<typeof setTimeout> | undefined;
watch(text, (value) => {
    clearTimeout(timer);
    timer = setTimeout(() => { search.value = value.trim(); if (open.value) void paged.reload(); }, 300);
});

const onDown = (event: MouseEvent) => { if (root.value && !root.value.contains(event.target as Node)) open.value = false; };
watch(open, (value) => {
    if (value) { document.addEventListener('mousedown', onDown); void paged.reload(); void nextTick(() => input.value?.focus()); }
    else document.removeEventListener('mousedown', onDown);
});
onBeforeUnmount(() => { clearTimeout(timer); document.removeEventListener('mousedown', onDown); });

const toggle = () => { open.value = !open.value; active.value = 0; };
const choose = (org: OrgChoice | null) => {
    emit('update:modelValue', org);
    open.value = false;
    text.value = '';
    search.value = '';
};
const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); active.value = Math.min(active.value + 1, items.value.length - 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); active.value = Math.max(active.value - 1, 0); }
    else if (event.key === 'Enter') { event.preventDefault(); const org = items.value[active.value]; if (org) choose(org); }
    else if (event.key === 'Escape') { event.stopPropagation(); open.value = false; }
};
</script>
