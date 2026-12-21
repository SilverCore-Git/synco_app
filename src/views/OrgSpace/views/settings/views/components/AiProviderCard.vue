<template>
    <!-- Une rangée de la carte « Fournisseurs » (activés seulement). Ouverte, elle montre ses réglages en onglets. -->
    <div :data-setting="`ai-provider-${meta.id}`" class="provider-row" :class="{ 'provider-open': open }">

        <div class="flex items-center gap-4 px-5 py-3.5" :class="{ 'cursor-pointer': expandable }" @click="expandable && emit('update:open', !open)">
            <span class="w-9 h-9 rounded-[11px] border flex items-center justify-center shrink-0 bg-(--primary)/10 text-(--primary) border-(--primary)/20">
                <i class="bi" :class="meta.icon" />
            </span>
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2">
                    <h3 :id="nameId" class="text-sm font-semibold text-(--text) truncate">{{ meta.name }}</h3>
                    <span v-if="isDefault" class="chip chip-primary">Par défaut</span>
                    <DevId :id="meta.id" full />
                </div>
                <p class="mt-0.5 text-xs text-(--text2) truncate">
                    <template v-for="(part, i) in summary" :key="i"><template v-if="i"> · </template><span :class="{ 'text-amber-500': part.warn }">{{ part.text }}</span></template>
                </p>
            </div>
            <button
                v-if="expandable"
                type="button"
                class="w-8 h-8 rounded-[10px] flex items-center justify-center text-(--text2) hover:text-(--text) hover:bg-(--text)/10 cursor-pointer"
                :aria-expanded="open"
                :aria-label="open ? `Fermer les réglages de ${meta.name}` : `Ouvrir les réglages de ${meta.name}`"
                @click.stop="emit('update:open', !open)"
            >
                <i class="bi" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'" />
            </button>
            <ToggleSwitch :model-value="true" :aria-labelledby="nameId" :title="`Désactiver ${meta.name}`" @click.stop @update:model-value="disable" />
        </div>

        <template v-if="open && expandable">
            <div class="tabs" role="tablist" :aria-label="`Réglages de ${meta.name}`">
                <button
                    v-for="t in tabs"
                    :key="t.id"
                    type="button"
                    role="tab"
                    :aria-selected="tab === t.id"
                    :class="{ 'tab-on': tab === t.id }"
                    @click="tab = t.id"
                >
                    {{ t.label }}
                    <i v-if="t.warn" class="bi bi-exclamation-circle-fill text-amber-500 text-[11px]" />
                </button>
            </div>

            <div class="provider-body" role="tabpanel">

                <!-- ===== Connexion ===== -->
                <template v-if="tab === 'connexion'">
                    <div v-if="meta.needsKey" class="space-y-2">
                        <ProviderKeyConnect v-if="connectKind" v-model="form.apiKey" :kind="connectKind" :org-id="openedOrg?.id ?? ''" @tested="ok => ok && loadModels(true)"
                            :placeholder="form.hasApiKey && !form.removeKey ? '•••••••••••• (clé enregistrée, collez pour la remplacer)' : 'Collez votre clé'" />
                        <template v-else>
                            <label :for="keyId" class="field-label">Clé API</label>
                            <div class="relative">
                                <input :id="keyId" v-model="form.apiKey" :type="showKey ? 'text' : 'password'" autocomplete="off" class="field font-mono pr-11"
                                    :placeholder="form.hasApiKey && !form.removeKey ? '•••••••••••• (clé enregistrée, tapez pour la remplacer)' : 'sk-…'" />
                                <button type="button" class="absolute right-3 top-1/2 -translate-y-1/2 text-(--text2) hover:text-(--text) cursor-pointer"
                                    :aria-label="showKey ? 'Masquer la clé' : 'Afficher la clé'" @click="showKey = !showKey">
                                    <i class="bi" :class="showKey ? 'bi-eye-slash' : 'bi-eye'" />
                                </button>
                            </div>
                        </template>
                        <button v-if="form.hasApiKey" type="button" class="text-xs font-medium cursor-pointer"
                            :class="form.removeKey ? 'text-(--text2) hover:text-(--text)' : 'text-red-500 hover:underline underline-offset-2'"
                            @click="form.removeKey = !form.removeKey; form.apiKey = ''">
                            {{ form.removeKey ? 'Garder la clé enregistrée' : 'Supprimer la clé enregistrée' }}
                        </button>
                    </div>

                    <div v-if="meta.id === 'custom'" class="space-y-2">
                        <label :for="urlId" class="field-label">Adresse du serveur</label>
                        <input :id="urlId" v-model="form.endpointUrl" type="text" placeholder="https://mon-serveur.local:11434/v1" class="field" />
                    </div>
                    <div v-if="meta.id === 'gateway'" class="space-y-2">
                        <label :for="urlId" class="field-label">Adresse de la passerelle</label>
                        <input :id="urlId" v-model="form.gatewayUrl" type="text" placeholder="https://ia-gateway.mon-organisation.fr" class="field" @blur="fetchGatewayModels" />
                        <p class="text-xs text-(--text2) leading-relaxed">Le navigateur du membre l'appelle directement, avec son compte Synco.</p>
                    </div>

                    <!-- Service cloud : consentement demandé à l'activation et au changement de clé (validate() dans AISettings). -->
                    <div v-if="meta.category === 'cloud'" class="cloud-notice">
                        <p class="text-[13px] text-(--text) leading-relaxed">
                            <i class="bi bi-cloud-arrow-up mr-1.5 text-amber-500" />
                            Les conversations avec cette IA sont envoyées à {{ meta.name }}, hors du chiffrement de bout en bout de Synco.
                            <button type="button" class="underline underline-offset-2 text-(--text2) hover:text-(--text) cursor-pointer" @click="emit('learn-more')">En savoir plus</button>
                        </p>
                        <label class="mt-3 flex items-center gap-2.5 cursor-pointer">
                            <input v-model="form.acceptedCloud" type="checkbox" class="w-4 h-4 accent-(--primary) cursor-pointer" />
                            <span class="text-[13px] font-medium text-(--text)">J'accepte que ces données soient traitées par {{ meta.name }}.</span>
                        </label>
                    </div>
                </template>

                <!-- ===== Modèles ===== -->
                <template v-else-if="tab === 'modeles'">
                    <div class="space-y-2">
                        <div class="flex items-center justify-between gap-3 flex-wrap">
                            <label class="field-label" :for="modelFieldId">Modèles proposés aux membres</label>
                            <button v-if="canListModels" type="button" class="inline-flex items-center gap-1.5 text-xs font-medium text-(--primary) hover:underline underline-offset-2 disabled:opacity-50 disabled:no-underline cursor-pointer"
                                :disabled="!modelKeySource || providerModels.loading.value" @click="loadModels(true)">
                                <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': providerModels.loading.value }" />
                                {{ providerModels.models.value.length ? `${providerModels.models.value.length} disponibles, actualiser` : `Charger les modèles de ${meta.name}` }}
                            </button>
                        </div>
                        <ModelListEditor v-model:models="form.models" v-model:default-model="form.modelId" :input-id="modelFieldId"
                            :options="modelOptions" :placeholder="meta.defaultModel ? `Ex. ${meta.defaultModel}` : 'Ex. llama3.1:8b'" />
                        <p v-if="canListModels && providerModels.error.value" class="text-xs text-red-500">{{ providerModels.error.value }}</p>
                        <p v-else-if="canListModels && !modelKeySource" class="text-xs text-(--text2)">Renseignez la clé (onglet Connexion) pour charger les modèles, ou saisissez un identifiant.</p>
                        <p v-else-if="meta.id === 'gateway' && loadingModels" class="text-xs text-(--text2)"><i class="bi bi-arrow-repeat animate-spin mr-1" />Récupération des modèles de la passerelle…</p>
                        <p v-else-if="meta.id === 'gateway' && modelsError" class="text-xs text-red-500">{{ modelsError }}</p>
                        <p v-else class="text-xs text-(--text2)">Le modèle par défaut sert tant qu'un membre n'en a pas choisi un autre.</p>
                    </div>

                    <div v-if="form.models.length > 1" class="space-y-2">
                        <p class="field-label">Selon la difficulté <span class="font-normal text-(--text2)">(facultatif)</span></p>
                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div class="space-y-1.5">
                                <p class="text-xs text-(--text2)">Tâches simples</p>
                                <SelectMenu v-model="form.lightModelId" :options="tierOptions" class="tier" aria-label="Modèle pour les tâches simples" />
                            </div>
                            <div class="space-y-1.5">
                                <p class="text-xs text-(--text2)">Tâches difficiles</p>
                                <SelectMenu v-model="form.strongModelId" :options="tierOptions" class="tier" aria-label="Modèle pour les tâches difficiles" />
                            </div>
                        </div>
                    </div>
                </template>

                <!-- ===== Compte ===== -->
                <ProviderAccountPanel v-else-if="tab === 'compte' && accountProvider" :name="meta.name" :console-url="PROVIDER_KEY_PAGES[accountProvider].url"
                    :account="account" :loading="accountLoading" :failed="accountFailed" @refresh="loadAccount" />
            </div>
        </template>
    </div>
</template>

<script lang="ts" setup>
import DevId from '@/components/common/DevId.vue';
import { computed, ref, useId, watch } from 'vue';
import { openedOrg } from '@/assets/var';
import { listGatewayModels } from '@/services/AIService';
import { PROVIDER_KEY_PAGES, isConnectableKind, type AiProviderMeta, type ConnectableKind } from '@/services/aiProviders';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import ModelListEditor from '@/components/windows/aiSettings/ModelListEditor.vue';
import ProviderAccountPanel from './ProviderAccountPanel.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import { fetchProviderAccount, isAccountProvider, type AccountProvider, type ProviderAccount } from '@/services/aiProviderAccount';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { useProviderModels } from '@/components/windows/aiSettings/useProviderModels';
import type { ModelKeySource } from '@/services/aiPersonalProviders';

export interface ProviderForm {
    enabled: boolean;
    /** Modèle par défaut (toujours dans `models`). */
    modelId: string;
    /** Modèles que les membres peuvent choisir. */
    models: string[];
    lightModelId: string;
    strongModelId: string;
    endpointUrl: string;
    gatewayUrl: string;
    apiKey: string;
    hasApiKey: boolean;
    removeKey: boolean;
    acceptedCloud: boolean;
}

const props = defineProps<{
    meta: AiProviderMeta;
    form: ProviderForm;
    isDefault: boolean;
    /** Une seule rangée ouverte à la fois : AISettings garde laquelle. */
    open: boolean;
}>();

const emit = defineEmits<{ 'learn-more': []; 'update:open': [open: boolean] }>();

const showKey = ref(false);
const connectKind = computed<ConnectableKind | null>(() => (isConnectableKind(props.meta.id) ? props.meta.id : null));
// Compte lisible pour les fournisseurs appelés par le serveur avec la clé de l'org (pas local, custom, passerelle).
const accountProvider = computed<AccountProvider | null>(() => (isAccountProvider(props.meta.id) && isConnectableKind(props.meta.id) ? props.meta.id : null));
const gatewayModels = ref<string[]>([]);
const loadingModels = ref(false);
const modelsError = ref('');

const nameId = `provider-${useId()}`;
const keyId = `provider-key-${useId()}`;
const urlId = `provider-url-${useId()}`;

const disable = () => {
    props.form.enabled = false;
    emit('update:open', false);
};

// ---------- Onglets et résumé ----------

const keyState = computed(() => {
    if (!props.meta.needsKey) return null;
    if (props.form.apiKey.trim()) return { text: 'Nouvelle clé, à enregistrer', warn: false };
    if (props.form.hasApiKey && props.form.removeKey) return { text: 'Clé supprimée à l\'enregistrement', warn: true };
    if (props.form.hasApiKey) return { text: 'Clé enregistrée', warn: false };
    return { text: 'Clé manquante', warn: true };
});
const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };
const urlValue = computed(() => (props.meta.id === 'custom' ? props.form.endpointUrl : props.meta.id === 'gateway' ? props.form.gatewayUrl : null));
const connexionWarn = computed(() => !!keyState.value?.warn || urlValue.value === '' || (props.meta.category === 'cloud' && !props.form.acceptedCloud));
const modelsWarn = computed(() => props.meta.id !== 'local' && !props.form.models.length);

const summary = computed(() => {
    if (props.meta.id === 'local') return [{ text: 'Sur l\'ordinateur de chaque membre, aucun réglage', warn: false }];
    const parts: Array<{ text: string; warn: boolean }> = [];
    if (keyState.value) parts.push(keyState.value);
    if (urlValue.value !== null) parts.push(urlValue.value ? { text: host(urlValue.value), warn: false } : { text: 'Adresse manquante', warn: true });
    const n = props.form.models.length;
    parts.push(n ? { text: `${n} modèle${n > 1 ? 's' : ''}`, warn: false } : { text: 'Aucun modèle', warn: true });
    if (props.meta.category === 'cloud' && !props.form.acceptedCloud) parts.push({ text: 'Conditions à accepter', warn: true });
    const month = account.value?.usage[0];
    if (month) {
        const name = new Date(`${month.month}-01T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' });
        parts.push({ text: `${new Intl.NumberFormat('fr-FR').format(month.requests)} appel${month.requests > 1 ? 's' : ''} en ${name}`, warn: false });
    }
    return parts;
});

const expandable = computed(() => props.meta.id !== 'local');
type Tab = 'connexion' | 'modeles' | 'compte';
const tabs = computed(() => [
    { id: 'connexion' as Tab, label: 'Connexion', warn: connexionWarn.value },
    { id: 'modeles' as Tab, label: 'Modèles', warn: modelsWarn.value },
    ...(accountProvider.value && props.form.hasApiKey && !props.form.removeKey ? [{ id: 'compte' as Tab, label: 'Compte', warn: false }] : []),
]);
// À l'ouverture : l'onglet qui demande quelque chose, sinon Modèles.
const tab = ref<Tab>('modeles');
watch(() => props.open, (o) => { if (o) tab.value = connexionWarn.value ? 'connexion' : 'modeles'; }, { immediate: true });
watch(tabs, (list) => { if (!list.some(t => t.id === tab.value)) tab.value = 'connexion'; });

// ---------- Compte (résumé de la rangée et onglet Compte) ----------

const account = ref<ProviderAccount | null>(null);
const accountLoading = ref(false);
const accountFailed = ref(false);
const loadAccount = async () => {
    const orgId = openedOrg.value?.id;
    if (!accountProvider.value || !orgId || accountLoading.value) return;
    accountLoading.value = true;
    accountFailed.value = false;
    try {
        account.value = await fetchProviderAccount(runtimeDeps().api, orgId, accountProvider.value);
    } catch {
        accountFailed.value = true;
    } finally {
        accountLoading.value = false;
    }
};
watch(() => !!accountProvider.value && props.form.hasApiKey && !props.form.removeKey, (ready) => {
    if (ready && !account.value) void loadAccount();
}, { immediate: true });

// L'URL n'est contactée qu'au chargement (valeur déjà enregistrée) et à la sortie du champ, jamais à
// chaque frappe : sinon chaque caractère enverrait le jeton Keycloak à l'origine en cours de saisie
// (audit FC5).
const fetchGatewayModels = async () => {
    if (props.meta.id !== 'gateway' || !props.form.enabled || !props.form.gatewayUrl || !openedOrg.value?.id) {
        gatewayModels.value = [];
        return;
    }
    loadingModels.value = true;
    modelsError.value = '';
    try {
        gatewayModels.value = await listGatewayModels(props.form.gatewayUrl, openedOrg.value.id);
        if (gatewayModels.value.length === 0) modelsError.value = 'Aucun modèle trouvé sur cet Ollama — pensez à en télécharger un (ollama pull).';
    } catch (e: any) {
        gatewayModels.value = [];
        modelsError.value = e.message || 'Impossible de récupérer la liste des modèles.';
    } finally {
        loadingModels.value = false;
    }
};

watch(() => props.form.enabled, enabled => { if (enabled) fetchGatewayModels(); }, { immediate: true });

// Modèles cloud : lus chez le fournisseur (via synco_api) avec la clé collée, ou celle déjà enregistrée pour l'org.
const modelFieldId = `model-${useId()}`;
const providerModels = useProviderModels();
const canListModels = computed(() => props.meta.needsKey && isConnectableKind(props.meta.id));
const modelKeySource = computed<ModelKeySource | null>(() => {
    if (props.form.apiKey.trim().length >= 8) return { apiKey: props.form.apiKey.trim() };
    if (props.form.hasApiKey && !props.form.removeKey) return { orgKey: true };
    return null;
});
const loadModels = (force = false) => {
    const orgId = openedOrg.value?.id;
    const source = modelKeySource.value;
    if (!canListModels.value || !orgId || !source) return;
    void providerModels.load(orgId, props.meta.id, props.meta.name, source, force);
};
// À l'ouverture d'une carte dont la clé est déjà enregistrée, la liste se charge seule (mise en cache pour la session).
watch(() => props.form.enabled && props.form.hasApiKey && !props.form.removeKey, (ready) => { if (ready) loadModels(); }, { immediate: true });
watch(() => props.form.removeKey, (removed) => { if (removed) providerModels.reset(); });

// Un palier qui pointe vers un modèle retiré de la liste retombe sur le modèle choisi.
watch(() => props.form.models, (models) => {
    if (props.form.lightModelId && !models.includes(props.form.lightModelId)) props.form.lightModelId = '';
    if (props.form.strongModelId && !models.includes(props.form.strongModelId)) props.form.strongModelId = '';
});

const tierOptions = computed(() => [{ value: '', label: 'Le modèle habituel' }, ...props.form.models.map(m => ({ value: m, label: m }))]);

const modelOptions = computed(() => {
    if (props.meta.id === 'gateway') return gatewayModels.value;
    if (providerModels.models.value.length) return providerModels.models.value;
    return props.meta.recommendedModels || [];
});
</script>

<style scoped>
.provider-row + .provider-row { border-top: 1px solid var(--border-color); }
.provider-open { background: color-mix(in srgb, var(--text) 2.5%, transparent); }
/* Onglets et réglages alignés sur le nom (après l'icône de 36 px et son espace). */
.tabs {
    display: flex;
    gap: 1.25rem;
    padding: 0 1.25rem 0 4.5rem;
    border-bottom: 1px solid var(--border-color);
}
.tabs button {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2.5rem;
    margin-bottom: -1px;
    border-bottom: 2px solid transparent;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text2);
    cursor: pointer;
}
.tabs button:hover { color: var(--text); }
.tabs .tab-on { color: var(--text); border-bottom-color: var(--primary); }
.provider-body {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding: 1.125rem 1.25rem 1.25rem 4.5rem;
}
@media (max-width: 639px) {
    .tabs, .provider-body { padding-left: 1.25rem; }
}
.field-label { display: block; font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.field {
    width: 100%;
    height: 2.5rem;
    padding: 0 0.875rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    font-size: 0.875rem;
    color: var(--text);
}
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.field::placeholder { color: var(--text2); }
.chip {
    flex: none;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    white-space: nowrap;
}
.chip-primary { color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent); }
.cloud-notice {
    padding: 0.875rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid rgb(245 158 11 / 0.3);
    background: rgb(245 158 11 / 0.06);
}
.tier { display: block; width: 100%; }
.tier :deep(.select-menu-trigger) { width: 100%; justify-content: space-between; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
