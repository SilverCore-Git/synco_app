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
import { computed, watch } from 'vue';
import { useSignature, useSignatureState } from '@embedpdf/vue/signature';

const signature = useSignature();
const { signatures, status } = useSignatureState();

// Vérification à l'ouverture, puis après chaque nouvelle signature.
let validated = -1;
watch([status, () => signatures.value.length], ([s, count]) => {
    if (s !== 'ready' || count === validated) return;
    validated = count;
    if (count > 0) void signature.validate().catch(() => undefined);
}, { immediate: true });

const formatDate = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
};

const rows = computed(() => signatures.value
    .filter((s) => s.signed && s.kind === 'signature')
    .map((s) => {
        const v = s.verdict;
        const base = { key: String(s.index), name: s.signer.name || 'signataire inconnu', date: formatDate(s.signer.signedAt), timestamped: !!v?.timestamp && v.timestamp.summary === 'valid' };
        if (!v) return { ...base, icon: 'bi-hourglass-split', color: 'var(--text2)', label: 'vérification…' };
        if (v.summary === 'valid') return { ...base, icon: 'bi-patch-check-fill', color: 'var(--primary)', label: 'signature valide, document intact' };
        if (v.summary === 'valid-untrusted') return { ...base, icon: 'bi-patch-exclamation', color: '#d9a400', label: 'document intact, cachet non reconnu' };
        if (v.summary === 'invalid') return { ...base, icon: 'bi-x-octagon-fill', color: '#e5484d', label: 'signature invalide : le document a été modifié' };
        return { ...base, icon: 'bi-question-circle', color: 'var(--text2)', label: 'vérification incomplète' };
    }));
</script>

<style scoped>
.sig-banner {
    background: color-mix(in srgb, var(--primary) 6%, var(--bg));
    border-bottom: 1px solid var(--border-color, color-mix(in srgb, var(--text) 10%, transparent));
}
</style>
