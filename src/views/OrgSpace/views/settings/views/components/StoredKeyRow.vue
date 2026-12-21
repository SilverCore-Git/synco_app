<template>
    <!-- Une clé déjà enregistrée (jamais relue) : Remplacer à côté, Supprimer dans le menu ⋯. Supprimée, elle l'est à
         l'enregistrement ; « Garder la clé » annule. -->
    <div class="flex items-center gap-2.5">
        <div class="sk-field" :class="{ 'sk-removed': removed }">
            <i class="bi bi-key" />
            <span v-if="!removed" class="sk-dots" aria-hidden="true">••••••••••••••••</span>
            <span class="ml-auto text-xs">{{ removed ? 'Supprimée à l’enregistrement' : 'Clé enregistrée' }}</span>
        </div>
        <template v-if="!removed">
            <button type="button" class="set-btn" @click="$emit('replace')">Remplacer</button>
            <DropDown align="right" content-iner-t-w="min-w-[220px]">
                <template #trigger>
                    <button type="button" class="set-kebab" :aria-label="`Actions pour la clé de ${name}`"><i class="bi bi-three-dots" /></button>
                </template>
                <template #content>
                    <button type="button" class="dropdown-item-style gap-2.5 text-red-500!" @click="$emit('remove')">
                        <i class="bi bi-trash3" />Supprimer la clé
                    </button>
                </template>
            </DropDown>
        </template>
        <button v-else type="button" class="set-btn" @click="$emit('keep')">Garder la clé</button>
    </div>
</template>

<script setup lang="ts">
import DropDown from '@/components/DropDown.vue';

defineProps<{ name: string; removed?: boolean }>();
defineEmits<{ replace: []; remove: []; keep: [] }>();
</script>

<style scoped>
.sk-field { flex: 1; min-width: 0; display: flex; align-items: center; gap: 0.625rem; height: 2.5rem; padding: 0 0.875rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; color: var(--text2); }
.sk-dots { letter-spacing: 0.12em; }
.sk-removed { color: #ef4444; border-color: rgb(239 68 68 / 0.35); }
</style>
