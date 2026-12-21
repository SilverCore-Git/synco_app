<template>
    <!-- Le service de recherche de l'org : le choix, sa clé, puis ce que son compte expose et les quotas de Synco. -->
    <div class="set-list">
        <div class="ws-pad space-y-3">
            <div class="flex flex-wrap items-center gap-2.5">
                <SelectMenu v-model="choice" :options="options" aria-label="Service de recherche" />
                <StoredKeyRow v-if="meta && storedKey && !replacing" class="flex-1 min-w-64" :name="meta.name"
                    @replace="replacing = true" @remove="select(null)" />
            </div>
            <template v-if="meta && (!storedKey || replacing)">
                <ProviderKeyConnect v-model="form.apiKey" :org-id="orgId" :page="meta.keyPage" :tester="test" :stored-key="storedKey"
                    placeholder="Collez votre clé" @tested="ok => ok && linked && load(true)" />
                <button v-if="storedKey" type="button" class="text-xs font-medium text-(--text2) hover:text-(--text) cursor-pointer" @click="replacing = false; form.apiKey = ''">
                    Garder la clé enregistrée
                </button>
            </template>
            <p v-if="!meta" class="text-[13px] text-(--text2)">
                {{ hadOwnService ? "À l'enregistrement, les clés de recherche seront supprimées : l'agent ne pourra plus chercher sur internet." : "Sans service relié, l'agent ne cherche pas sur internet." }}
            </p>
            <p v-if="runtimeActive" class="text-[13px] text-(--text2) flex items-start gap-2">
                <i class="bi bi-hdd-rack mt-px" />
                <span>Le runtime de l'organisation fait les recherches ; ce service servira s'il est retiré.</span>
            </p>
        </div>

        <!-- Compte relié : ce que le service enregistré expose (solde, quota, consommation) et les quotas de Synco. -->
        <template v-if="linked">
            <p v-if="loadFailed" class="ws-pad text-[13px] text-red-500">
                L'état du compte n'a pas pu être lu.
                <button type="button" class="underline underline-offset-2 cursor-pointer" @click="load(true)">Réessayer</button>
            </p>
            <div v-else class="ws-figs" :aria-busy="!status">
                <div class="ws-fig">
                    <template v-if="account?.kind === 'credits'"><p class="l">Crédit {{ ORG_WEB_SEARCH_META[linked].name }}</p><p class="v">{{ status ? money(account.balance) : '—' }}</p></template>
                    <template v-else-if="account?.kind === 'monthly_quota'"><p class="l">Restant ce mois-ci</p><p class="v">{{ int(account.remaining) }}<small>/ {{ int(account.limit) }}</small></p></template>
                    <template v-else-if="account?.kind === 'monthly_usage'"><p class="l">Facturé ce mois-ci</p><p class="v">{{ int(account.used) }}<small>requêtes</small></p></template>
                    <template v-else-if="account?.kind === 'pay_as_you_go'"><p class="l">Facturation</p><p class="v text-base!">À l'usage</p></template>
                    <template v-else><p class="l">Compte {{ ORG_WEB_SEARCH_META[linked].name }}</p><p class="v text-(--text2)">—</p></template>
                    <p class="s">
                        <template v-if="account?.kind === 'monthly_quota'">remis à zéro le {{ day(account.resetsAt) }} · </template>
                        <template v-if="status?.checkedAt">lu à {{ time(status.checkedAt) }} · </template>
                        <button type="button" class="hover:text-(--text) cursor-pointer disabled:opacity-50" :disabled="loading" @click="load(true)">
                            <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': loading && animationsEnabled }" /> Actualiser
                        </button>
                    </p>
                </div>
                <div class="ws-fig" title="Limite horaire de Synco, pour toute l'organisation">
                    <p class="l">Recherches, cette heure</p>
                    <p class="v">{{ status ? int(status.synco.searches) : '—' }}<small v-if="status">/ {{ int(status.synco.searchLimit) }}</small></p>
                    <p class="s">toute l'organisation</p>
                </div>
                <div class="ws-fig" title="Limite horaire de Synco, pour toute l'organisation">
                    <p class="l">Pages lues, cette heure</p>
                    <p class="v">{{ status ? int(status.synco.fetches) : '—' }}<small v-if="status">/ {{ int(status.synco.fetchLimit) }}</small></p>
                    <p class="s">toute l'organisation</p>
                </div>
            </div>
            <p v-if="status?.error" class="ws-pad text-[13px]" :class="status.error === 'key_rejected' ? 'text-red-500' : 'text-(--text2)'">
                {{ accountErrorMessage(status.error, linked) }}
                <a v-if="status.error === 'unsupported'" :href="ORG_WEB_SEARCH_META[linked].keyPage.url" target="_blank" rel="noopener noreferrer" class="underline">Ouvrir {{ ORG_WEB_SEARCH_META[linked].name }}</a>
            </p>
        </template>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import StoredKeyRow from './StoredKeyRow.vue';
import useMotion from '@/composables/useMotion';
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
    ...ORG_WEB_SEARCH_PROVIDERS.map(id => ({ value: id as string, label: ORG_WEB_SEARCH_META[id].name, hint: ORG_WEB_SEARCH_META[id].desc })),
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
    replacing.value = false;
};

/** Clé enregistrée en cours de remplacement (parcours de collage). Supprimer la clé = passer à « Aucun ». */
const replacing = ref(false);

const test = (apiKey: string) => testWebSearchKey(runtimeDeps().api, props.orgId, props.form.provider!, apiKey || undefined);

const { animationsEnabled } = useMotion();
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
.ws-pad { padding: 1rem 1.25rem; }
.ws-figs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.ws-fig { min-width: 0; padding: 1rem 1.25rem; }
.ws-fig + .ws-fig { border-left: 1px solid var(--border-color); }
.ws-fig .l { font-size: 0.8125rem; color: var(--text2); }
.ws-fig .v { margin-top: 0.25rem; font-size: 1.5rem; font-weight: 400; color: var(--text); font-variant-numeric: tabular-nums; }
.ws-fig .v small { margin-left: 0.25rem; font-size: 0.8125rem; color: var(--text2); }
.ws-fig .s { margin-top: 0.125rem; font-size: 0.75rem; color: var(--text2); }
@media (max-width: 640px) {
    .ws-figs { grid-template-columns: minmax(0, 1fr); }
    .ws-fig + .ws-fig { border-left: 0; border-top: 1px solid var(--border-color); }
}
</style>
