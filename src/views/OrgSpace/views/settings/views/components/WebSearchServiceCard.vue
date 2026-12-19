<template>
    <section class="ws-card" aria-labelledby="ws-title">
        <header class="ws-head">
            <h3 id="ws-title">Service de recherche</h3>
            <span class="text-xs font-normal text-(--text2)">{{ linked ? `${ORG_WEB_SEARCH_META[linked].name} relié` : form.provider ? 'Clé à enregistrer' : 'Aucun service relié' }}</span>
        </header>

        <div class="ws-row">
            <div class="min-w-0 flex-1">
                <p class="text-sm text-(--text)">Service</p>
                <p class="mt-0.5 text-xs text-(--text2) leading-relaxed">Les recherches partent chez lui, avec la clé de l'organisation, et il vous les facture.</p>
            </div>
            <SelectMenu v-model="choice" :options="options" align="right" aria-label="Service de recherche" />
        </div>

        <div v-if="meta" class="px-5 pb-5 space-y-3">
            <p class="text-xs text-(--text2) leading-relaxed">{{ meta.desc }}</p>
            <ProviderKeyConnect v-model="form.apiKey" :org-id="orgId" :page="meta.keyPage" :tester="test" :stored-key="storedKey"
                :placeholder="storedKey ? '•••••••••••• (clé enregistrée, collez pour la remplacer)' : 'Collez votre clé'" @tested="ok => ok && linked && load(true)" />
        </div>
        <p v-else class="px-5 pb-5 text-xs text-(--text2) leading-relaxed">
            {{ hadOwnService
                ? "À l'enregistrement, les clés de recherche seront supprimées et l'agent ne pourra plus chercher sur internet."
                : "Sans service relié, l'agent ne peut pas chercher sur internet, même pour les personnes autorisées." }}
            <template v-if="runtimeActive"> Le runtime de l'organisation reste utilisé s'il en déclare un.</template>
        </p>

        <p v-if="runtimeActive && meta" class="mx-5 mb-5 -mt-1 text-xs text-(--text2) leading-relaxed flex items-start gap-2">
            <i class="bi bi-hdd-rack mt-px" />
            <span>L'organisation a un runtime actif : les recherches passent par lui seul. Ce service servira si le runtime est retiré.</span>
        </p>

        <!-- Compte relié : ce que le service enregistré expose (solde, quota, consommation) et les quotas de Synco. -->
        <div v-if="linked" class="border-t border-(--border-color) px-5 py-4 space-y-3">
            <div class="flex items-center justify-between gap-3 flex-wrap">
                <h4 class="text-[13px] font-semibold text-(--text)">Compte {{ ORG_WEB_SEARCH_META[linked].name }}</h4>
                <div class="flex items-center gap-3 text-xs text-(--text2)">
                    <span v-if="status?.checkedAt" class="tabular-nums">Lu à {{ time(status.checkedAt) }}</span>
                    <button type="button" class="inline-flex items-center gap-1.5 font-medium text-(--primary) hover:underline underline-offset-2 disabled:opacity-50 cursor-pointer"
                        :disabled="loading" @click="load(true)">
                        <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': loading }" />Actualiser
                    </button>
                </div>
            </div>

            <p v-if="loadFailed" class="text-xs text-red-500">L'état du compte n'a pas pu être lu. Réessayez avec « Actualiser ».</p>
            <p v-else-if="!status" class="text-xs text-(--text2)">Lecture du compte…</p>
            <template v-else>
                <dl class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div v-if="account" class="stat">
                        <template v-if="account.kind === 'credits'">
                            <dt>Crédits restants</dt>
                            <dd class="v">{{ money(account.balance) }}</dd>
                        </template>
                        <template v-else-if="account.kind === 'monthly_quota'">
                            <dt>Restant ce mois-ci</dt>
                            <dd class="v">{{ int(account.remaining) }} <span>sur {{ int(account.limit) }}</span></dd>
                            <dd class="mt-2 h-1 rounded-full bg-(--text)/10 overflow-hidden" role="presentation">
                                <div class="h-full rounded-full bg-(--primary)" :style="{ width: `${Math.round((account.remaining / account.limit) * 100)}%` }" />
                            </dd>
                            <dd class="mt-1.5 text-[11px] text-(--text2)">Remis à zéro le {{ day(account.resetsAt) }}</dd>
                        </template>
                        <template v-else-if="account.kind === 'pay_as_you_go'">
                            <dt>Facturation</dt>
                            <dd class="mt-1.5 text-sm font-semibold text-(--text)">À l'usage, sans quota</dd>
                        </template>
                        <template v-else-if="account.kind === 'monthly_usage'">
                            <dt>Facturé ce mois-ci</dt>
                            <dd class="v">{{ int(account.used) }} <span>requêtes</span></dd>
                        </template>
                    </div>
                    <div class="stat">
                        <dt>Recherches cette heure</dt>
                        <dd class="v">{{ int(status.synco.searches) }} <span>sur {{ int(status.synco.searchLimit) }}</span></dd>
                    </div>
                    <div class="stat">
                        <dt>Pages lues cette heure</dt>
                        <dd class="v">{{ int(status.synco.fetches) }} <span>sur {{ int(status.synco.fetchLimit) }}</span></dd>
                    </div>
                </dl>
                <p class="text-xs text-(--text2)">Les limites horaires sont celles de Synco, pour toute l'organisation.</p>
                <p v-if="status.error" class="text-xs leading-relaxed" :class="status.error === 'key_rejected' ? 'text-red-500' : 'text-(--text2)'">
                    {{ accountErrorMessage(status.error, linked) }}
                    <a v-if="status.error === 'unsupported'" :href="ORG_WEB_SEARCH_META[linked].keyPage.url" target="_blank" rel="noopener noreferrer" class="underline">Ouvrir {{ ORG_WEB_SEARCH_META[linked].name }}</a>
                </p>
            </template>
        </div>
    </section>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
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

// SelectMenu ne prend que des chaînes : « none » représente l'absence de service (provider null).
const options = [
    { value: 'none', label: 'Aucun' },
    ...ORG_WEB_SEARCH_PROVIDERS.map(id => ({ value: id as string, label: ORG_WEB_SEARCH_META[id].name })),
];
const choice = computed<string>({
    get: () => props.form.provider ?? 'none',
    set: (v) => select(v === 'none' ? null : (v as OrgWebSearchProvider)),
});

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

<style scoped>
/* Même surface que les autres cartes des paramètres. */
.ws-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); overflow: hidden; }
.ws-head { min-height: 3rem; padding: 0 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; border-bottom: 1px solid var(--border-color); font-size: 0.875rem; font-weight: 600; }
.ws-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1.5rem; padding: 0.875rem 1.25rem; }
.stat { padding: 0.75rem 0.875rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); }
.stat dt { font-size: 0.75rem; color: var(--text2); }
.stat .v { margin-top: 0.375rem; font-size: 1.125rem; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
.stat .v span { font-size: 0.75rem; font-weight: 400; color: var(--text2); }
</style>
