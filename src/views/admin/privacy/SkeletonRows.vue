<template>
    <div class="space-y-3 p-5" aria-busy="true" aria-label="Chargement">
        <div v-for="i in rows" :key="i" class="h-9 rounded-xl bg-(--text)/5 animate-pulse"></div>
    </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ rows?: number }>(), { rows: 5 });
</script>
