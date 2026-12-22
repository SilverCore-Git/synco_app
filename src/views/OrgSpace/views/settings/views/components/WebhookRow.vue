<template>
    <li class="wh-row" :class="{ 'wh-row-open': open }">
        <button
            type="button"
            class="wh-grid wh-line"
            :aria-expanded="open"
            :aria-controls="`wh-details-${webhook.id}`"
            @click="emit('toggle')"
        >
            <!-- Le webhook : sa photo et son état, son créateur -->
            <span class="flex items-center gap-3 min-w-0">
                <span class="relative shrink-0">
                    <WebhookAvatar :avatar-url="webhook.avatarUrl" :name="webhook.name" :size="38" />
                    <span class="wh-dot" :class="`wh-dot-${state}`" />
                </span>
                <span class="min-w-0 text-left">
                    <span class="flex items-center gap-2 min-w-0"><span class="text-sm font-semibold text-(--text) truncate">{{ webhook.name }}</span><DevId :id="webhook.id" /></span>
                    <span class="mt-0.5 flex items-center gap-1.5 text-xs text-(--text2) min-w-0">
                        <img :src="creatorAvatar" alt="" class="w-4 h-4 rounded-full object-cover shrink-0" />
                        <span class="truncate">{{ creatorLabel }}</span>
                    </span>
                </span>
            </span>

            <!-- Où il poste -->
            <span class="wh-dest">
                <SpaceLogo v-if="space" :name="$p(space.name)" :logo="space.logo" :size="18" />
                <span class="font-medium text-(--text) truncate">{{ channelName ? `#${channelName}` : 'Aucun salon' }}</span>
                <span v-if="space && showSpace" class="text-(--text2) truncate wh-dest-space">· {{ $p(space.name) }}</span>
            </span>

            <span class="wh-st" :class="WEBHOOK_STATES[state].tone">{{ WEBHOOK_STATES[state].label }}</span>

            <span class="wh-num" :title="`${fmt(webhook.usageCount)} message${webhook.usageCount > 1 ? 's' : ''} reçu${webhook.usageCount > 1 ? 's' : ''} depuis la création`">
                {{ fmt(webhook.usageCount) }}
            </span>

            <span class="wh-last" :class="{ 'wh-last-ko': state === 'refused' }">
                <template v-if="state === 'refused' && webhook.refusals">
                    {{ relative(webhook.refusals.lastAt) }}
                    <small>{{ fmt(webhook.refusals.count) }} refus</small>
                </template>
                <template v-else-if="webhook.lastUsedAt">
                    {{ relative(webhook.lastUsedAt) }}
                    <small>{{ clock(webhook.lastUsedAt) }}</small>
                </template>
                <template v-else><span class="text-(--text2)">Jamais</span></template>
            </span>

            <span class="wh-chev" aria-hidden="true"><i class="bi bi-chevron-down" /></span>
        </button>

        <Transition name="wh-open" :css="animationsEnabled">
            <div v-if="open" :id="`wh-details-${webhook.id}`">
                <slot />
            </div>
        </Transition>
    </li>
</template>

<script setup lang="ts">
import DevId from '@/components/common/DevId.vue';
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import WebhookAvatar from './WebhookAvatar.vue';
import useMotion from '@/composables/useMotion';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import { WEBHOOK_STATES, type WebhookState } from './webhookStatus';
import type { Webhook } from '@/types/webhooks';

defineProps<{
    webhook: Webhook;
    state: WebhookState;
    open: boolean;
    channelName: string;
    space: { name: string; logo?: string | null } | null;
    /** Nom de l'espace après le salon : seulement quand la page couvre plusieurs espaces. */
    showSpace: boolean;
    /** « Vous », ou le prénom du créateur passé par le mode confidentialité. */
    creatorLabel: string;
    creatorAvatar: string;
}>();
const emit = defineEmits<{ toggle: [] }>();
const { animationsEnabled } = useMotion();

const fmt = (n: number) => n.toLocaleString('fr-FR');
const relative = (d: string | Date) => formatRelativeTime(d);
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** L'heure si c'est aujourd'hui, sinon la date. */
const clock = (d: string | Date) => {
    const date = new Date(d);
    return sameDay(date, new Date())
        ? date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

</script>

<style scoped>
.wh-row { border-top: 1px solid var(--border-color); }
.wh-line { width: 100%; padding-top: 0.625rem; padding-bottom: 0.625rem; min-height: 4rem; text-align: left; cursor: pointer; }
.wh-line:hover { background: color-mix(in srgb, var(--text) 2%, transparent); }
.wh-row-open .wh-line { background: color-mix(in srgb, var(--text) 3%, transparent); }
.wh-dot { position: absolute; right: -1px; bottom: -1px; width: 0.6875rem; height: 0.6875rem; border-radius: 999px; border: 2px solid var(--bg2); }
.wh-dot-active { background: #22c55e; }
.wh-dot-paused { background: var(--text2); }
.wh-dot-refused { background: #ef4444; }
.wh-dot-limited { background: #f59e0b; }
.wh-dest { display: flex; align-items: center; gap: 0.5rem; min-width: 0; font-size: 0.8125rem; }
.wh-dest-space { flex-shrink: 1; }
.wh-st { display: inline-flex; align-items: center; height: 1.5rem; padding: 0 0.5625rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; white-space: nowrap; flex: none; justify-self: start; }
.wh-st-on { background: color-mix(in srgb, var(--primary) 13%, transparent); color: var(--primary); }
.wh-st-off { background: color-mix(in srgb, var(--text) 5%, transparent); color: var(--text2); border: 1px solid var(--border-color); }
.wh-st-ko { background: rgb(239 68 68 / 0.12); color: #ef4444; }
.wh-st-warn { background: rgb(245 158 11 / 0.14); color: #d97706; }
.wh-num { font-size: 0.875rem; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; text-align: right; justify-self: end; }
.wh-last { font-size: 0.8125rem; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.wh-last small { display: block; margin-top: 0.125rem; font-size: 0.6875rem; font-weight: 400; color: var(--text2); }
.wh-last-ko { color: #ef4444; font-weight: 600; }
.wh-chev { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); justify-self: end; transition: transform 0.18s ease; }
.wh-row-open .wh-chev { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); transform: rotate(180deg); }

/* Rangée étroite (fenêtre Paramètres d'un espace, téléphone) : le webhook, son état, le chevron. */
.wh-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto 2rem; gap: 0.75rem; align-items: center; padding-left: 1.25rem; padding-right: 1.25rem; }
.wh-grid .wh-dest, .wh-grid .wh-num, .wh-grid .wh-last { display: none; }
@container wh (min-width: 860px) {
    .wh-grid { grid-template-columns: minmax(0, 2.2fr) minmax(0, 1.7fr) 5.75rem 5.25rem 7.375rem 2.5rem; gap: 1rem; }
    .wh-grid .wh-dest { display: flex; }
    .wh-grid .wh-num, .wh-grid .wh-last { display: block; }
}

.wh-open-enter-active, .wh-open-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.wh-open-enter-from, .wh-open-leave-to { opacity: 0; transform: translateY(-4px); }
@media (prefers-reduced-motion: reduce) {
    .wh-open-enter-active, .wh-open-leave-active { transition: none; }
}
</style>
