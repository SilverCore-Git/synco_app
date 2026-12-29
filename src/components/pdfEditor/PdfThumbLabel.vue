<template>
    <div class="absolute inset-x-0 bottom-0 h-5 flex items-center justify-center gap-1.5 text-[11px] tabular-nums" :class="current ? 'text-(--text)' : 'text-(--text2)'">
        <span>{{ pageIndex + 1 }}</span>
        <span
            v-if="count"
            class="inline-flex items-center gap-0.5 text-(--primary)"
            :title="`${count} annotation${count > 1 ? 's' : ''} sur cette page`"
        >
            <i class="bi bi-chat-square-text" aria-hidden="true" />{{ count }}
        </span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useAnnotationList } from '@embedpdf/vue/annotation';

const props = defineProps<{ pageIndex: number; current: boolean }>();

// Nombre d'annotations de la page, sous sa miniature : on voit d'un coup d'œil où le PDF a été annoté.
const annotations = useAnnotationList(() => ({ pages: [props.pageIndex] }));
// Ni les réponses aux commentaires, ni ce que l'utilisateur n'a pas posé (liens, champs, bulles).
const NOT_COUNTED = new Set(['link', 'widget', 'popup']);
const count = computed(() => annotations.value.filter((a) => !NOT_COUNTED.has(a.subtype) && !a.reply).length);
</script>
