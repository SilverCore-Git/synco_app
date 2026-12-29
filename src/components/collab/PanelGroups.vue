<template>
    <section v-for="g in shown" :key="g.title" class="mb-4">
        <h4 class="px-2 mb-1 text-xs font-semibold text-(--text2)">{{ g.title }}</h4>
        <dl>
            <div v-for="row in g.rows" :key="row[0]" class="flex items-baseline justify-between gap-3 px-2 py-1 rounded-md hover:bg-(--text)/5">
                <dt class="text-(--text2) truncate shrink-0 max-w-[50%]">{{ row[0] }}</dt>
                <dd class="text-(--text) tabular-nums text-right min-w-0 truncate" :title="row[1]">{{ row[1] }}</dd>
            </div>
        </dl>
    </section>
    <p v-if="footnote" class="px-2 text-xs text-(--text2) leading-relaxed">{{ footnote }}</p>
</template>

<script setup lang="ts">
/** Groupes de lignes « libellé → valeur » des onglets d'informations et de statistiques. */
import { computed } from 'vue';
import type { PanelGroup } from './panelFormat';

const props = defineProps<{
    groups: readonly PanelGroup[];
    footnote?: string;
}>();

const shown = computed(() => props.groups.filter((g) => g.rows.length));
</script>
