<template>
    <div class="space-y-4">
        <div class="space-y-1">
            <p class="text-sm font-semibold text-(--text)">Service de recherche</p>
            <p class="text-xs text-(--text2) leading-relaxed">
                Reliez le compte de votre organisation chez l'un de ces services : les recherches partent chez lui, avec votre
                clé, et vous sont facturées par lui. Sans service relié, Synco AI ne peut pas chercher sur internet (sauf par un runtime).
            </p>
        </div>

        <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Service de recherche">
            <label v-for="opt in options" :key="opt.id ?? 'none'"
                class="relative flex items-center gap-2 px-4 py-2 rounded-full border text-sm cursor-pointer transition-colors"
                :class="form.provider === opt.id ? 'border-(--primary) bg-(--primary)/10 text-(--primary)' : 'border-(--border-color) text-(--text2)'">
                <input type="radio" class="sr-only" name="webSearchProvider" :checked="form.provider === opt.id" @change="select(opt.id)" />
                <i class="bi" :class="form.provider === opt.id ? 'bi-check-circle-fill' : 'bi-circle'"></i>{{ opt.name }}
            </label>
        </div>

        <p v-if="runtimeActive" class="text-xs text-(--text2) leading-relaxed">
            <i class="bi bi-info-circle mr-1"></i>Votre organisation a un runtime actif : les recherches passent par lui seul. Ce choix
            s'appliquera si le runtime est retiré.
        </p>

        <!-- Compte relié : ce que le service enregistré expose (solde, quota, consommation) et les quotas de Synco. -->
        <section v-if="linked" class="rounded-2xl border border-(--border-color) bg-(--bg2) p-4 sm:p-5 space-y-4" aria-labelledby="web-account-title">
            <div class="flex items-center justify-between gap-3 flex-wrap">
                <h5 id="web-account-title" class="text-sm font-semibold text-(--text)">Compte {{ ORG_WEB_SEARCH_META[linked].name }} relié</h5>
                <div class="flex items-center gap-3">
                    <span v-if="status?.checkedAt" class="text-[11px] text-(--text2)">Lu à {{ time(status.checkedAt) }}</span>
                    <button type="button" class="text-xs font-medium text-(--primary) hover:underline disabled:opacity-50 disabled:no-underline"
                        :disabled="loading" @click="load(true)">
                        <i class="bi bi-arrow-repeat mr-1" :class="loading ? 'animate-spin inline-block' : ''"></i>Actualiser
                    </button>
                </div>
            </div>

            <p v-if="loadFailed" class="text-xs text-red-400">L'état du compte n'a pas pu être lu. Réessayez avec « Actualiser ».</p>
            <p v-else-if="!status" class="text-xs text-(--text2)">Lecture du compte…</p>
            <template v-else>
                <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                    <div v-if="account?.kind === 'credits'" class="space-y-1">
                        <dt class="text-xs text-(--text2)">Crédits restants</dt>
                        <dd class="text-lg font-semibold text-(--text) tabular-nums">{{ money(account.balance) }}</dd>
                    </div>
                    <div v-else-if="account?.kind === 'monthly_quota'" class="space-y-1.5 sm:col-span-2">
                        <dt class="text-xs text-(--text2)">Recherches restantes ce mois-ci</dt>
                        <dd class="space-y-1.5">
                            <span class="text-lg font-semibold text-(--text) tabular-nums">{{ int(account.remaining) }}</span>
                            <span class="text-sm text-(--text2) tabular-nums"> sur {{ int(account.limit) }}</span>
                            <div class="h-1.5 rounded-full bg-(--bg) overflow-hidden" role="presentation">
                                <div class="h-full rounded-full bg-(--primary)" :style="{ width: `${Math.round((account.remaining / account.limit) * 100)}%` }"></div>
                            </div>
                            <p class="text-[11px] text-(--text2)">Remise à zéro le {{ day(account.resetsAt) }} · relevé lors d'une recherche à {{ time(account.observedAt) }}</p>
                        </dd>
                    </div>
                    <div v-else-if="account?.kind === 'pay_as_you_go'" class="space-y-1">
                        <dt class="text-xs text-(--text2)">Facturation</dt>
                        <dd class="text-sm font-semibold text-(--text)">À l'usage, sans quota mensuel</dd>
                    </div>
                    <div v-else-if="account?.kind === 'monthly_usage'" class="space-y-1">
                        <dt class="text-xs text-(--text2)">Requêtes facturées ce mois-ci</dt>
                        <dd class="text-lg font-semibold text-(--text) tabular-nums">{{ int(account.used) }}</dd>
                    </div>

                    <div class="space-y-1">
                        <dt class="text-xs text-(--text2)">Recherches de l'organisation cette heure</dt>
                        <dd class="text-sm text-(--text) tabular-nums">{{ int(status.synco.searches) }} <span class="text-(--text2)">sur {{ int(status.synco.searchLimit) }} permises par Synco</span></dd>
                    </div>
                    <div class="space-y-1">
                        <dt class="text-xs text-(--text2)">Pages lues cette heure</dt>
                        <dd class="text-sm text-(--text) tabular-nums">{{ int(status.synco.fetches) }} <span class="text-(--text2)">sur {{ int(status.synco.fetchLimit) }} permises par Synco</span></dd>
                    </div>
                </dl>
                <p v-if="status.error" class="text-xs leading-relaxed" :class="status.error === 'key_rejected' ? 'text-red-400' : 'text-(--text2)'">
                    {{ accountErrorMessage(status.error, linked) }}
                    <a v-if="status.error === 'unsupported'" :href="ORG_WEB_SEARCH_META[linked].keyPage.url" target="_blank" rel="noopener noreferrer" class="underline">Ouvrir {{ ORG_WEB_SEARCH_META[linked].name }}</a>
                </p>
            </template>
        </section>

        <template v-if="meta">
            <p class="text-xs text-(--text2) leading-relaxed">{{ meta.desc }}</p>
            <ProviderKeyConnect v-model="form.apiKey" :org-id="orgId" :page="meta.keyPage" :tester="test" :stored-key="storedKey"
                :placeholder="storedKey ? '•••••••••••• (clé configurée, collez pour remplacer)' : 'Collez votre clé'" @tested="ok => ok && linked && load(true)" />
        </template>
        <p v-else-if="hadOwnService" class="text-xs text-(--text2) leading-relaxed">
            Avec « Aucun », les clés enregistrées pour la recherche web seront supprimées et l'agent ne pourra plus chercher sur internet.
        </p>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    ORG_WEB_SEARCH_META, ORG_WEB_SEARCH_PROVIDERS, accountErrorMessage, fetchWebSearchStatus, testWebSearchKey,
    type OrgWebSearchConfig, type OrgWebSearchProvider, type WebSearchStatus,
} from '@/services/orgWebSearch';

export interface WebSearchForm {
    /** `null` : aucun service relié. */
    provider: OrgWebSearchProvider | null;
    apiKey: string;
}

const props = defineProps<{
    form: WebSearchForm;
    /** Réglage enregistré (pour savoir si une clé existe déjà pour le service choisi). */
    stored: OrgWebSearchConfig | null;
    orgId: string;
    runtimeActive: boolean;
}>();

const options: Array<{ id: OrgWebSearchProvider | null; name: string }> = [
    { id: null, name: 'Aucun' },
    ...ORG_WEB_SEARCH_PROVIDERS.map(id => ({ id, name: ORG_WEB_SEARCH_META[id].name })),
];

const meta = computed(() => (props.form.provider ? ORG_WEB_SEARCH_META[props.form.provider] : null));
// Le serveur garde une clé par service, mais n'indique que celle du service enregistré.
const storedKey = computed(() => !!props.stored?.hasApiKey && props.stored.provider === props.form.provider);
const hadOwnService = computed(() => !!props.stored);
/** Service enregistré et toujours choisi : son compte est celui qu'on peut lire. */
const linked = computed<OrgWebSearchProvider | null>(() => (storedKey.value ? props.form.provider : null));

const select = (id: OrgWebSearchProvider | null) => {
    props.form.provider = id;
    props.form.apiKey = '';
};

const test = (apiKey: string) => testWebSearchKey(runtimeDeps().api, props.orgId, props.form.provider!, apiKey || undefined);

const status = ref<WebSearchStatus | null>(null);
const account = computed(() => status.value?.account ?? null);
const loading = ref(false);
const loadFailed = ref(false);

const load = async (refresh = false) => {
    if (!linked.value || !props.orgId || loading.value) return;
    loading.value = true;
    loadFailed.value = false;
    try {
        status.value = await fetchWebSearchStatus(runtimeDeps().api, props.orgId, refresh);
    } catch {
        loadFailed.value = true;
    } finally {
        loading.value = false;
    }
};
watch(() => [linked.value, props.orgId] as const, ([p]) => {
    status.value = null;
    if (p) void load();
}, { immediate: true });

const int = (n: number) => new Intl.NumberFormat('fr-FR').format(n);
const money = (n: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD' }).format(n);
const time = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
</script>
