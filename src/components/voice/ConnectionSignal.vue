<template>
    <span
        v-tooltip="label"
        role="img"
        :aria-label="label"
        class="inline-flex items-end shrink-0"
        :class="SIZE[size].gap"
        :style="{ height: SIZE[size].h + 'px' }"
    >
        <span
            v-for="i in 4"
            :key="i"
            class="rounded-[1px]"
            :class="[SIZE[size].w, i <= level ? tone : (quality === 'lost' ? 'bg-red-500 opacity-40' : 'bg-current opacity-25'), animationsEnabled ? 'transition-colors duration-300' : '']"
            :style="{ height: (i * 25) + '%' }"
        />
    </span>
</template>

<script setup lang="ts">
// Qualité de connexion d'un participant à un appel, en barres comme le réseau d'un téléphone : plus il y a de barres
// pleines, meilleure est la connexion ; la couleur passe du vert à l'ambre puis au rouge. Au survol, la qualité en
// toutes lettres et, quand on la connaît (son propre appareil), la latence.
import { computed } from 'vue';
import useMotion from '@/composables/useMotion';

const props = withDefaults(defineProps<{
    /** `ConnectionQuality` de livekit-client : 'excellent' | 'good' | 'poor' | 'lost' | 'unknown'. */
    quality: string | undefined;
    /** Aller-retour vers le serveur, en ms (connu seulement pour soi). */
    ping?: number | null;
    size?: 'sm' | 'md';
}>(), { ping: null, size: 'md' });

const { animationsEnabled } = useMotion();

const SIZE = {
    sm: { h: 10, w: 'w-[2px]', gap: 'gap-[1.5px]' },
    md: { h: 12, w: 'w-[3px]', gap: 'gap-[2px]' },
} as const;

const META: Record<string, { level: number; tone: string; word: string }> = {
    excellent: { level: 4, tone: 'bg-green-500', word: 'excellente' },
    good: { level: 3, tone: 'bg-green-500', word: 'bonne' },
    poor: { level: 1, tone: 'bg-amber-500', word: 'faible' },
    lost: { level: 0, tone: 'bg-red-500', word: 'perdue' },
};
const meta = computed(() => META[props.quality ?? ''] ?? { level: 0, tone: '', word: 'inconnue' });
const level = computed(() => meta.value.level);
const tone = computed(() => meta.value.tone);
const label = computed(() => {
    const ping = props.ping && props.ping > 0 ? ` · ${Math.round(props.ping)} ms` : '';
    return `Connexion ${meta.value.word}${ping}`;
});
</script>
