<template>
    <div v-if="rows.length" class="sig-banner shrink-0 flex flex-col gap-1 px-3 py-2 text-xs" role="status" aria-live="polite">
        <div v-for="row in rows" :key="row.key" class="flex items-center gap-2 min-w-0">
            <i class="bi shrink-0 text-sm" :class="row.icon" :style="{ color: row.color }" aria-hidden="true" />
            <span class="truncate text-(--text)">
                Signé par <strong>{{ row.name }}</strong><template v-if="row.date"> le {{ row.date }}</template>
            </span>
            <span class="shrink-0 text-(--text2)">· {{ row.label }}</span>
            <span v-if="row.timestamped" class="shrink-0 text-(--text2) max-sm:hidden" title="Date attestée par une autorité d'horodatage tierce">· horodaté</span>
        </div>
    </div>
</template>

<script setup lang="ts">
/**
 * Bandeau des signatures du PDF : qui a signé, quand, et ce que vaut chaque signature (intégrité,
 * cachet reconnu, horodatage), d'après la validation du moteur contre les ancres épinglées.
 */
import { useSignatureRows } from './useSignatureRows';

const rows = useSignatureRows();
</script>

<style scoped>
.sig-banner {
    background: color-mix(in srgb, var(--primary) 6%, var(--bg));
    border-bottom: 1px solid var(--border-color, color-mix(in srgb, var(--text) 10%, transparent));
}
</style>
