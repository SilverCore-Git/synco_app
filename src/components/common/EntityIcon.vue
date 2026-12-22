<template>
    <!-- Logo d'une organisation ou d'un espace, ou ses deux premières lettres quand il n'en a pas. La forme
         (arrondi, bordure, ombre) vient de l'appelant via `class`. -->
    <div
        class="overflow-hidden flex items-center justify-center shrink-0"
        :style="{ width: `${size}px`, height: `${size}px` }"
    >
        <img
            v-if="hasLogo"
            :src="logo!"
            :alt="name"
            class="w-full h-full object-cover"
            :class="grayscale ? 'grayscale' : ''"
        />
        <span
            v-else
            class="font-black text-(--primary) select-none"
            :style="{ fontSize: `${Math.round(size / 3)}px` }"
            aria-hidden="true"
        >{{ initials }}</span>
    </div>
</template>

<script setup lang="ts">

import { computed } from 'vue';

const props = withDefaults(defineProps<{
    name: string;
    logo?: string | null;
    /** Côté en pixels. */
    size?: number;
    grayscale?: boolean;
}>(), {
    logo: null,
    size: 72,
    grayscale: false
});

// Même règle que les cartes d'organisation existantes : seules les images en data: sont des logos.
const hasLogo = computed(() => !!props.logo && props.logo.startsWith('data:'));

const initials = computed(() => props.name.trim().substring(0, 2).toUpperCase());

</script>
