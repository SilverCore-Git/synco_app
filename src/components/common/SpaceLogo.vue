<template>
    <!-- Logo d'un espace : image (data:), icône Bootstrap, ou ses deux premières lettres. -->
    <img v-if="logo?.includes('data:')" :src="logo" alt="" class="space-logo object-cover" :style="box" />
    <span v-else-if="logo" class="space-logo grid place-items-center" :style="box"><i class="bi" :class="logo" /></span>
    <span v-else class="space-logo space-logo-initials grid place-items-center" :style="box">{{ name.substring(0, 2).toUpperCase() }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{ name: string; logo?: string | null; size?: number }>(), { logo: null, size: 16 });
const box = computed(() => ({ width: `${props.size}px`, height: `${props.size}px`, fontSize: `${Math.max(8, Math.round(props.size * 0.5))}px` }));
</script>

<style scoped>
.space-logo { flex-shrink: 0; border-radius: 0.25rem; }
.space-logo-initials { font-weight: 900; color: var(--primary); background: color-mix(in srgb, var(--primary) 20%, transparent); }
</style>
