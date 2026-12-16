<template>
    <!-- Compte du fournisseur relié : consommation mesurée par Synco et dernières limites renvoyées par le fournisseur. -->
    <section class="rounded-2xl border border-(--border-color) bg-(--bg) p-4 sm:p-5 space-y-4" :aria-labelledby="titleId">
        <div class="flex items-center justify-between gap-3 flex-wrap">
            <h5 :id="titleId" class="text-sm font-semibold text-(--text)">Compte {{ name }}</h5>
            <button type="button" class="text-xs font-medium text-(--primary) hover:underline disabled:opacity-50 disabled:no-underline"
                :disabled="loading" @click="load">
                <i class="bi bi-arrow-repeat mr-1" :class="loading ? 'animate-spin inline-block' : ''"></i>Actualiser
            </button>
        </div>

        <p v-if="failed" class="text-xs text-red-400">Le compte n'a pas pu être lu. Réessayez avec « Actualiser ».</p>
        <p v-else-if="!account" class="text-xs text-(--text2)">Lecture du compte…</p>
        <template v-else>
            <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                <div v-for="(u, i) in account.usage" :key="u.month" class="space-y-1">
                    <dt class="text-xs text-(--text2)">{{ i === 0 ? 'Ce mois-ci' : 'Mois précédent' }} ({{ monthLabel(u.month) }})</dt>
                    <dd class="space-y-0.5">
                        <p class="text-lg font-semibold text-(--text) tabular-nums">{{ int(u.requests) }} <span class="text-sm font-normal text-(--text2)">{{ u.requests > 1 ? 'appels' : 'appel' }}</span></p>
                        <p class="text-xs text-(--text2) tabular-nums">
                            {{ compact(u.inputTokens) }} jetons d'entrée · {{ compact(u.outputTokens) }} de sortie<template v-if="u.reasoningTokens">, dont {{ compact(u.reasoningTokens) }} de raisonnement</template>
                        </p>
                    </dd>
                </div>
            </dl>

            <div v-if="account.rateLimits" class="space-y-3">
                <div v-for="l in account.rateLimits.limits" :key="`${l.unit}-${l.window}`" class="space-y-1.5">
                    <div class="flex items-baseline justify-between gap-3 flex-wrap">
                        <span class="text-xs text-(--text2)">{{ rateLimitLabel(l) }}</span>
                        <span class="text-sm text-(--text) tabular-nums">{{ int(l.remaining) }} <span class="text-(--text2)">restants sur {{ int(l.limit) }}</span></span>
                    </div>
                    <div class="h-1.5 rounded-full bg-(--bg2) overflow-hidden" role="presentation">
                        <div class="h-full rounded-full bg-(--primary)" :style="{ width: `${l.limit ? Math.round((l.remaining / l.limit) * 100) : 0}%` }"></div>
                    </div>
                </div>
                <p class="text-[11px] text-(--text2)">Relevé sur la réponse de {{ name }} à {{ time(account.rateLimits.observedAt) }}.</p>
            </div>
            <p v-else-if="account.rateLimitsUnsupported" class="text-xs text-(--text2) leading-relaxed">{{ name }} ne renvoie pas ses limites : consultez-les dans sa console.</p>
            <p v-else class="text-xs text-(--text2) leading-relaxed">Les limites de votre compte s'afficheront après le prochain appel à {{ name }}.</p>

            <p class="text-[11px] text-(--text2) leading-relaxed">
                Consommation mesurée par Synco sur les appels faits avec la clé de l'organisation, pas avec les clés personnelles des membres.
                {{ name }} ne donne ni solde ni facture avec cette clé :
                <a :href="consoleUrl" target="_blank" rel="noopener noreferrer" class="underline">ouvrir la console {{ name }}</a>.
            </p>
        </template>
    </section>
</template>

<script lang="ts" setup>
import { ref, useId, watch } from 'vue';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { fetchProviderAccount, monthLabel, rateLimitLabel, type AccountProvider, type ProviderAccount } from '@/services/aiProviderAccount';

const props = defineProps<{ provider: AccountProvider; name: string; orgId: string; consoleUrl: string }>();

const titleId = `account-${useId()}`;
const account = ref<ProviderAccount | null>(null);
const loading = ref(false);
const failed = ref(false);

const load = async () => {
    if (!props.orgId || loading.value) return;
    loading.value = true;
    failed.value = false;
    try {
        account.value = await fetchProviderAccount(runtimeDeps().api, props.orgId, props.provider);
    } catch {
        failed.value = true;
    } finally {
        loading.value = false;
    }
};
watch(() => [props.provider, props.orgId] as const, () => {
    account.value = null;
    void load();
}, { immediate: true });

const int = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const compact = (n: number) => new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const time = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
</script>
