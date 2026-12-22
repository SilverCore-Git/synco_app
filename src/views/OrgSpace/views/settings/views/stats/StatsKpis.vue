<template>
    <!-- Un bandeau divisé, label au-dessus de la valeur, la comparaison écrite dessous (accent ladder). -->
    <div class="sk-strip" :style="{ '--sk-n': cells.length }">
        <div v-for="c in cells" :key="c.label" class="sk-cell">
            <p class="text-[13px] text-(--text2) truncate">{{ c.label }}</p>
            <p class="sk-value" :class="{ 'sk-ko': c.tone === 'critical' }">
                {{ c.value }}<small v-if="c.unit">{{ c.unit }}</small>
            </p>
            <p class="mt-1 text-xs text-(--text2) truncate tabular-nums" :title="c.note">
                <b v-if="c.change" class="font-semibold" :class="c.changeTone === 'bad' ? 'text-red-500' : c.changeTone === 'good' ? 'text-(--primary)' : 'text-(--text)'">{{ c.change }}</b>
                {{ c.note }}
            </p>
        </div>
    </div>
</template>

<script lang="ts">
export interface KpiCell {
    label: string;
    value: string;
    unit?: string;
    /** « +397 », « −3 » : écrit avant la note, coloré selon `changeTone`. */
    change?: string;
    changeTone?: 'good' | 'bad' | 'neutral';
    note?: string;
    tone?: 'critical';
}
</script>

<script setup lang="ts">
defineProps<{ cells: KpiCell[] }>();
</script>

<style scoped>
.sk-strip { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.sk-cell { padding: 1rem 1.25rem; min-width: 0; border-color: var(--border-color); }
.sk-cell:nth-child(even) { border-left: 1px solid var(--border-color); }
.sk-cell:nth-child(n + 3) { border-top: 1px solid var(--border-color); }
@media (min-width: 900px) {
    .sk-strip { grid-template-columns: repeat(var(--sk-n), minmax(0, 1fr)); }
    .sk-cell + .sk-cell { border-left: 1px solid var(--border-color); }
    .sk-cell:nth-child(n + 3) { border-top: 0; }
}
.sk-value { margin-top: 0.375rem; font-size: 1.5rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text); font-variant-numeric: tabular-nums; }
.sk-value small { margin-left: 0.25rem; font-size: 0.8125rem; font-weight: 400; color: var(--text2); }
.sk-ko { color: #ef4444; }
</style>
