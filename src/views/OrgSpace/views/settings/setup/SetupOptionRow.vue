<template>
    <!-- Une réponse : une grande rangée choisissable (radio ou case), la recommandée marquée, le réglage en place signalé. -->
    <label class="so-row" :class="{ 'so-on': checked }">
        <input :type="multiple ? 'checkbox' : 'radio'" :name="name" class="sr-only" :checked="checked" :disabled="disabled" @change="$emit('select')" />
        <span class="so-mark" :class="multiple ? 'so-box' : 'so-radio'" aria-hidden="true"><i v-if="multiple && checked" class="bi bi-check-lg" /></span>
        <span class="min-w-0">
            <span class="flex flex-wrap items-center gap-2 text-sm font-medium text-(--text)">{{ option.label }}<span v-if="option.recommended" class="set-pill">Recommandé</span></span>
            <span class="block mt-0.5 text-[13px] text-(--text2)">{{ option.desc }}</span>
        </span>
        <span v-if="current" class="text-xs text-(--text2) whitespace-nowrap">Réglage actuel</span>
    </label>
</template>

<script setup lang="ts">
import type { SetupOption } from './setupModel';

defineProps<{ option: SetupOption; name: string; checked: boolean; current?: boolean; multiple?: boolean; disabled?: boolean }>();
defineEmits<{ select: [] }>();
</script>

<style scoped>
.so-row { position: relative; display: grid; grid-template-columns: 1.125rem minmax(0, 1fr) auto; align-items: center; gap: 0.875rem; padding: 0.875rem 1rem; border-radius: 0.875rem; border: 1px solid var(--border-color); background: var(--bg); cursor: pointer; transition: border-color 150ms, background-color 150ms; }
.so-row:hover { border-color: color-mix(in srgb, var(--primary) 50%, var(--border-color)); }
.so-on, .so-on:hover { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 6%, var(--bg)); }
.so-row:has(input:focus-visible) { outline: 2px solid var(--primary); outline-offset: 2px; }
.so-row:has(input:disabled) { cursor: default; opacity: 0.7; }
.so-mark { width: 1.125rem; height: 1.125rem; display: grid; place-items: center; border: 2px solid var(--border-color); color: #fff; font-size: 0.75rem; transition: border-width 180ms cubic-bezier(0.34, 1.45, 0.64, 1), border-color 150ms, background-color 150ms; }
/* La coche apparaît avec un léger rebond (coupé avec les animations : html.settings-motionless). */
.so-mark .bi { animation: so-check 220ms cubic-bezier(0.34, 1.45, 0.64, 1); }
@keyframes so-check { from { transform: scale(0.3); } to { transform: scale(1); } }
.so-row:active { transform: scale(0.995); }
.so-row { transition: border-color 150ms, background-color 150ms, transform 120ms; }
.so-radio { border-radius: 999px; }
.so-box { border-radius: 0.3rem; }
.so-on .so-radio { border: 5px solid var(--primary); }
.so-on .so-box { border-color: var(--primary); background: var(--primary); }
</style>
