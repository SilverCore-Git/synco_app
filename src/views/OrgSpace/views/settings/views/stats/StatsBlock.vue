<template>
    <!-- Carte des statistiques : même surface que les autres cartes des paramètres (dash-card), en-tête de 48 px. -->
    <section class="sb-card">
        <header class="sb-head">
            <h2 class="text-sm font-semibold text-(--text) truncate">{{ title }}</h2>
            <span v-if="aside" class="ml-auto text-xs text-(--text2) truncate">{{ aside }}</span>
            <slot name="aside" />
        </header>
        <div class="px-5 pb-5 pt-1 min-w-0"><slot /></div>
    </section>
</template>

<script setup lang="ts">
defineProps<{ title: string; aside?: string }>();
</script>

<style scoped>
.sb-card { min-width: 0; border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.sb-head { display: flex; align-items: center; gap: 0.75rem; height: 3rem; padding: 0 1.25rem; }
</style>
