<template>
    <div v-if="use && use.items.length" class="w-full max-w-5xl mx-auto mb-1 px-1">
        <button type="button" class="note" :aria-expanded="open" @click="open = !open">
            <i class="bi bi-journal-bookmark" aria-hidden="true"></i>
            {{ use.items.length }} souvenir{{ use.items.length > 1 ? 's' : '' }} utilisé{{ use.items.length > 1 ? 's' : '' }}
            <i class="bi text-[10px]" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true"></i>
        </button>
        <ul v-if="open" class="mt-1.5 space-y-1 max-h-40 overflow-y-auto" aria-label="Souvenirs transmis à l'agent pour ce message">
            <li v-for="m in use.items" :key="m.id" class="text-xs text-(--text2) leading-snug break-words pl-5">{{ m.text }}</li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { openedOrg } from '@/assets/var';
import { lastMemoryUse } from '@/services/agent/memoryInjection';

// Mention discrète (15 §4.5) : les souvenirs transmis à l'agent pour le dernier message de cette organisation.
const use = computed(() => (lastMemoryUse.value && lastMemoryUse.value.orgId === openedOrg.value?.id ? lastMemoryUse.value : null));
const open = ref(false);
</script>

<style scoped>
.note { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.75rem; color: var(--text2); padding: 0.2rem 0.5rem; border-radius: 0.5rem; transition: color .15s, background-color .15s; }
.note:hover { color: var(--text); background: color-mix(in srgb, var(--text) 8%, transparent); }
.note:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
