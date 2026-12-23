<template>

    <div
        ref="rootEl"
        class="flex items-center justify-between gap-px h-7 min-w-0 overflow-hidden select-none"
        :class="seekable ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--primary) rounded-sm' : ''"
        :role="seekable ? 'slider' : undefined"
        :tabindex="seekable ? 0 : undefined"
        :aria-label="seekable ? label : undefined"
        :aria-valuemin="seekable ? 0 : undefined"
        :aria-valuemax="seekable ? 100 : undefined"
        :aria-valuenow="seekable ? Math.round(progress * 100) : undefined"
        :aria-valuetext="seekable ? valueText : undefined"
        @pointerdown="onPointerDown"
        @keydown="onKeydown"
    >
        <span
            v-for="(peak, i) in peaks"
            :key="i"
            class="flex-1 max-w-[3px] min-w-px rounded-full transition-colors duration-100"
            :class="(i + 0.5) / peaks.length <= progress ? 'bg-(--primary)' : 'bg-(--text)/25'"
            :style="{ height: `${Math.max(12, (peak / 255) * 100)}%` }"
        />
    </div>

</template>

<script setup lang="ts">

// Onde d'un message vocal : barres de hauteur 0–255 (manifeste chiffré ou niveaux du micro). La partie déjà écoutée prend
// la couleur principale. `seekable` : clic, glisser et flèches pour se déplacer (l'appelant reçoit une fraction 0–1).

import { ref } from 'vue';

const props = withDefaults(defineProps<{
    peaks: number[];
    /** Part déjà écoutée, de 0 à 1. */
    progress?: number;
    seekable?: boolean;
    /** Pas des flèches, en fraction de la durée. */
    step?: number;
    label?: string;
    valueText?: string;
}>(), {
    progress: 0,
    seekable: false,
    step: 0.05,
    label: 'Position de lecture',
});

const emit = defineEmits<{ (e: 'seek', fraction: number): void }>();

const rootEl = ref<HTMLElement | null>(null);

const fractionAt = (clientX: number) => {
    const rect = rootEl.value!.getBoundingClientRect();
    return rect.width > 0 ? Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) : 0;
};

const onPointerDown = (e: PointerEvent) => {
    if (!props.seekable || !rootEl.value) return;
    e.preventDefault();
    const el = rootEl.value;
    el.setPointerCapture(e.pointerId);
    emit('seek', fractionAt(e.clientX));
    const move = (ev: PointerEvent) => emit('seek', fractionAt(ev.clientX));
    const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
};

const onKeydown = (e: KeyboardEvent) => {
    if (!props.seekable) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = props.progress + props.step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = props.progress - props.step;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    emit('seek', Math.min(1, Math.max(0, next)));
};

</script>
