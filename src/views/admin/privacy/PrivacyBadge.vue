<template>
    <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider" :class="TONES[tone]"><slot /></span>
</template>

<script setup lang="ts">
type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info';
withDefaults(defineProps<{ tone?: Tone }>(), { tone: 'neutral' });
const TONES: Record<Tone, string> = {
    neutral: 'bg-(--text)/10 text-(--text2)',
    ok: 'bg-green-500/15 text-green-500',
    warn: 'bg-amber-500/15 text-amber-500',
    bad: 'bg-red-500/15 text-red-500',
    info: 'bg-(--primary)/15 text-(--primary)',
};
</script>
