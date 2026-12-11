<template>
    <span class="sm:whitespace-nowrap">
        {{ formatDate(due) }}
        <span v-if="open" class="ml-1 whitespace-nowrap" :class="left < 0 ? 'font-bold text-red-500' : left <= 7 ? 'text-amber-500' : 'text-(--text2)'">
            {{ left < 0 ? `(en retard de ${-left} j)` : `(${left} j)` }}
        </span>
    </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { daysUntil, formatDate, effectiveDue, isOpenRequest, type RequestView } from '@/services/adminPrivacy';

const props = defineProps<{ request: RequestView }>();
const due = computed(() => effectiveDue(props.request));
const left = computed(() => daysUntil(due.value));
const open = computed(() => isOpenRequest(props.request));
</script>
