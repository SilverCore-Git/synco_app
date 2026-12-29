<template>
    <!-- Signée : le rendu du moteur (l'apparence scellée). Sinon : à qui revient la zone. -->
    <component :is="native" v-if="widget.control !== 'signature' || widget.signed || !zone" />
    <button
        v-else-if="zone.action.kind === 'sign'"
        type="button"
        class="sig-zone sig-zone-sign"
        :title="`Signer la zone ${zone.number}`"
        @click.stop="context?.activate(zone.name)"
        @pointerdown.stop
    >
        <span class="sig-zone-num">{{ zone.number }}</span>
        <span class="sig-zone-text"><i class="bi bi-pen" aria-hidden="true" />Signer ici</span>
    </button>
    <div v-else class="sig-zone sig-zone-idle" :title="caption" role="img" :aria-label="caption">
        <span class="sig-zone-num">{{ zone.number }}</span>
        <span class="sig-zone-text">
            <i v-if="zone.action.kind === 'reserved'" class="bi bi-hourglass-split" aria-hidden="true" />
            {{ caption }}
        </span>
    </div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import type { FieldControlProps } from '@embedpdf/vue/form';
import { SignatureZoneKey } from './signatureZones';

const props = defineProps<FieldControlProps>();
const context = inject(SignatureZoneKey, null);

const zone = computed(() => context?.zoneOf(props.widget.fieldRef) ?? null);
const caption = computed(() => {
    const action = zone.value?.action;
    if (action?.kind === 'reserved') return action.label ? `Réservée à ${action.label}` : 'Réservée à un autre signataire';
    return 'Zone de signature';
});
</script>

<style scoped>
.sig-zone {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 3px;
    font: 500 11px/1.2 system-ui, sans-serif;
    overflow: hidden;
    container-type: size;
}
.sig-zone-sign {
    --sig-zone-accent: var(--primary, #2563eb);
    cursor: pointer;
    color: var(--sig-zone-accent);
    background: color-mix(in srgb, var(--sig-zone-accent) 10%, transparent);
    border: 1.5px dashed color-mix(in srgb, var(--sig-zone-accent) 70%, transparent);
    transition: background 0.15s;
    animation: sig-zone-pulse 2.4s ease-in-out infinite;
}
.sig-zone-sign:hover,
.sig-zone-sign:focus-visible {
    background: color-mix(in srgb, var(--sig-zone-accent) 20%, transparent);
    outline: none;
    animation: none;
}
.sig-zone-idle {
    /* Sur la page (papier blanc, quel que soit le thème) : gris neutre. */
    --sig-zone-accent: #6b7280;
    color: var(--sig-zone-accent);
    background: rgba(107, 114, 128, 0.08);
    border: 1px dashed rgba(107, 114, 128, 0.55);
}
.sig-zone-num {
    position: absolute;
    top: 2px;
    left: 3px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    font-size: 9px;
    line-height: 14px;
    text-align: center;
    color: #fff;
    background: var(--sig-zone-accent);
}
.sig-zone-text {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 6px;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
    max-width: 100%;
}
@container (max-height: 22px) {
    .sig-zone-num { display: none; }
}
@keyframes sig-zone-pulse {
    50% { background: color-mix(in srgb, var(--sig-zone-accent) 18%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
    .sig-zone-sign { animation: none; }
}
</style>
