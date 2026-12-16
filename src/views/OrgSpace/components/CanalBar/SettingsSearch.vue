<template>

    <div class="px-3 pb-3 pt-3 w-full border-b border-(--border-color)">
        <div class="relative w-full">
            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs"></i>
            <input
                ref="inputEl"
                v-model="query"
                type="text"
                enterkeyhint="go"
                placeholder="Rechercher un réglage..."
                aria-label="Rechercher dans les paramètres"
                role="combobox"
                aria-autocomplete="list"
                :aria-expanded="hasQuery"
                :aria-controls="listId"
                :aria-activedescendant="hasQuery && results.length ? `${listId}-${selected}` : undefined"
                class="w-full bg-black/20 border border-(--text)/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-(--text) outline-none focus:border-(--primary) transition-colors placeholder-(--text2)"
                @keydown.down.prevent="move(1)"
                @keydown.up.prevent="move(-1)"
                @keydown.enter.prevent="open(results[selected])"
                @keydown.esc="query = ''"
            />
        </div>
    </div>

    <ul
        v-if="hasQuery"
        :id="listId"
        role="listbox"
        aria-label="Réglages trouvés"
        class="flex flex-col flex-1 min-h-0 gap-1 w-full px-3 py-3 overflow-y-auto *:shrink-0"
        :style="{ paddingBottom: userCardHeight + 'px' }"
    >
        <li
            v-for="(result, index) in results"
            :id="`${listId}-${index}`"
            :key="result.entry.id"
            role="option"
            :aria-selected="index === selected"
        >
            <button
                type="button"
                tabindex="-1"
                class="w-full flex items-start gap-2 px-2 py-1.5 rounded-lg text-left transition-colors duration-200 cursor-pointer hover:bg-(--primary)/5"
                :class="index === selected ? 'bg-(--primary)/10 text-(--text)' : 'text-(--text2)'"
                @mouseenter="selected = index"
                @click="open(result)"
            >
                <span class="flex items-center justify-center w-5 h-5 shrink-0">
                    <i class="bi text-base" :class="[result.icon, index === selected ? 'opacity-100' : 'opacity-40']" />
                </span>
                <span class="flex-1 min-w-0">
                    <span class="block text-sm font-medium text-(--text) truncate">{{ result.entry.label }}</span>
                    <span class="block text-[11px] text-(--text2) truncate lowercase tracking-wide">{{ result.breadcrumb }}</span>
                </span>
            </button>
        </li>

        <li v-if="!results.length" class="px-2 py-1.5 text-xs text-(--text2)">
            Aucun réglage ne correspond.
        </li>
    </ul>

</template>

<script lang="ts" setup>

import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { userCardHeight } from '@/assets/var';
import useMotion from '@/composables/useMotion';
import { searchSettings, type SettingsSearchResult } from '../../views/settings/settingsSearch';
import { revealSetting } from '../../views/settings/revealSetting';

const props = defineProps<{
    /** Mêmes règles que la liste des paramètres : un réglage n'apparaît que si sa page y figure. */
    canSeeRoute: (route: string) => boolean;
}>();

/** Texte cherché : ThreadsBar masque la liste des pages tant qu'il n'est pas vide. */
const query = defineModel<string>({ default: '' });

const route = useRoute();
const router = useRouter();
const { animationsEnabled } = useMotion();

const listId = useId();
const inputEl = ref<HTMLInputElement | null>(null);
const selected = ref(0);

const hasQuery = computed(() => query.value.trim().length > 0);
const results = computed(() => searchSettings(query.value, props.canSeeRoute));

watch(results, () => { selected.value = 0; });

const move = (delta: number) => {
    const count = results.value.length;
    if (!count) return;
    selected.value = (selected.value + delta + count) % count;
    document.getElementById(`${listId}-${selected.value}`)?.scrollIntoView({ block: 'nearest' });
};

const open = async (result: SettingsSearchResult | undefined) => {
    if (!result) return;
    // La liste des pages revient tout de suite ; le saut se fait pendant que la page s'ouvre.
    query.value = '';
    inputEl.value?.blur();
    await revealSetting(result.entry, router, route, { smooth: animationsEnabled.value });
};

// Ctrl+F (Cmd+F) dans les paramètres : cette recherche plutôt que celle du navigateur, qui ne voit que la page ouverte.
const onShortcut = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
    if (!inputEl.value?.getClientRects().length) return; // panneau masqué (petit écran, page ouverte)
    e.preventDefault();
    inputEl.value.focus();
    inputEl.value.select();
};

onMounted(() => window.addEventListener('keydown', onShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', onShortcut));

</script>
