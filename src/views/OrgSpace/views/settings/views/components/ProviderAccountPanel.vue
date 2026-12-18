<template>
    <!-- Onglet « Compte » d'un fournisseur : consommation mesurée par Synco, dernières limites renvoyées par le fournisseur.
         Le compte est lu par AiProviderCard (il sert aussi au résumé de la rangée). -->
    <div class="space-y-5">
        <p v-if="failed" class="text-[13px] text-red-500">
            Le compte n'a pas pu être lu.
            <button type="button" class="underline underline-offset-2 cursor-pointer" @click="$emit('refresh')">Réessayer</button>
        </p>
        <p v-else-if="!account" class="text-[13px] text-(--text2)">Lecture du compte…</p>
        <template v-else>
            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div v-for="(u, i) in account.usage" :key="u.month" class="stat">
                    <dt class="text-xs text-(--text2)">{{ capitalize(monthLabel(u.month)) }}{{ i === 0 ? ", jusqu'à aujourd'hui" : '' }}</dt>
                    <dd>
                        <p class="mt-1.5 text-xl font-bold text-(--text) tabular-nums">{{ int(u.requests) }} <span class="text-[13px] font-normal text-(--text2)">appel{{ u.requests > 1 ? 's' : '' }}</span></p>
                        <p class="mt-1 text-xs text-(--text2) tabular-nums">
                            {{ compact(u.inputTokens) }} jetons envoyés · {{ compact(u.outputTokens) }} reçus<template v-if="u.reasoningTokens">, dont {{ compact(u.reasoningTokens) }} de réflexion</template>
                        </p>
                    </dd>
                </div>
            </dl>

            <div v-if="account.rateLimits" class="space-y-3">
                <div v-for="l in account.rateLimits.limits" :key="`${l.unit}-${l.window}`" class="space-y-2">
                    <div class="flex items-baseline justify-between gap-3 flex-wrap text-xs text-(--text2)">
                        <span>{{ rateLimitLabel(l) }}</span>
                        <span class="tabular-nums"><b class="font-semibold text-(--text)">{{ int(l.remaining) }}</b> restants sur {{ int(l.limit) }}</span>
                    </div>
                    <div class="h-1.5 rounded-full bg-(--text)/10 overflow-hidden" role="presentation">
                        <div class="h-full rounded-full bg-(--primary)" :style="{ width: `${l.limit ? Math.round((l.remaining / l.limit) * 100) : 0}%` }" />
                    </div>
                </div>
            </div>

            <p class="text-xs text-(--text2) leading-relaxed">
                <template v-if="account.rateLimits">Limites relevées à {{ time(account.rateLimits.observedAt) }} sur la réponse de {{ name }}. </template>
                <template v-else-if="account.rateLimitsUnsupported">{{ name }} ne renvoie pas ses limites. </template>
                <template v-else>Les limites s'afficheront après le prochain appel à {{ name }}. </template>
                Seuls les appels faits avec la clé de l'organisation sont comptés, pas ceux des clés personnelles.
            </p>
        </template>

        <div class="flex flex-wrap gap-2">
            <a :href="consoleUrl" target="_blank" rel="noopener noreferrer" class="console-btn">
                <i class="bi bi-box-arrow-up-right" />
                Console {{ name }}
            </a>
            <button type="button" class="console-btn" :disabled="loading" @click="$emit('refresh')">
                <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': loading }" />
                Actualiser
            </button>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { monthLabel, rateLimitLabel, type ProviderAccount } from '@/services/aiProviderAccount';

defineProps<{ name: string; consoleUrl: string; account: ProviderAccount | null; loading: boolean; failed: boolean }>();
defineEmits<{ refresh: [] }>();

const int = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const compact = (n: number) => new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const time = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<style scoped>
.stat {
    padding: 0.875rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
}
.console-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2rem;
    padding: 0 0.75rem;
    border-radius: 0.625rem;
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text);
    cursor: pointer;
}
.console-btn:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.console-btn:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
