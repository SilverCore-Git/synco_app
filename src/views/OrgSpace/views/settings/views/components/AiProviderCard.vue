<template>
    <!-- Une rangée de la carte « Fournisseurs » ; ses réglages se déplient dessous quand il est activé. -->
    <div :data-setting="`ai-provider-${meta.id}`" class="provider-row">

        <div class="flex items-center gap-4 px-5 py-4">
            <span
                class="w-10 h-10 rounded-xl border flex items-center justify-center text-lg shrink-0 transition-colors"
                :class="form.enabled ? 'bg-(--primary)/10 text-(--primary) border-(--primary)/20' : 'bg-(--bg) text-(--text2) border-(--border-color)'"
            >
                <i class="bi" :class="meta.icon" />
            </span>
            <div class="flex-1 min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                    <h3 :id="nameId" class="text-sm font-semibold text-(--text)">{{ meta.name }}</h3>
                    <span v-if="isDefault" class="chip chip-primary">Par défaut</span>
                    <span v-if="form.enabled && meta.needsKey && form.hasApiKey && !form.removeKey && !form.apiKey" class="chip">Clé enregistrée</span>
                </div>
                <p class="mt-1 text-[13px] text-(--text2) leading-relaxed">{{ meta.desc }}</p>
            </div>
            <ToggleSwitch :model-value="form.enabled" :aria-labelledby="nameId" @update:model-value="toggle" />
        </div>

        <div v-if="form.enabled" class="provider-body">

            <div v-if="meta.needsKey" class="space-y-2">
                <ProviderKeyConnect v-if="connectKind" v-model="form.apiKey" :kind="connectKind" :org-id="openedOrg?.id ?? ''" @tested="ok => ok && loadModels(true)"
                    :placeholder="form.hasApiKey && !form.removeKey ? '•••••••••••• (clé enregistrée, collez pour la remplacer)' : 'Collez votre clé'" />
                <template v-else>
                    <label :for="keyId" class="field-label">Clé API</label>
                    <div class="relative">
                        <input :id="keyId" v-model="form.apiKey" :type="showKey ? 'text' : 'password'" autocomplete="off"
                            class="field font-mono pr-11"
                            :placeholder="form.hasApiKey && !form.removeKey ? '•••••••••••• (clé enregistrée, tapez pour la remplacer)' : 'sk-…'" />
                        <button type="button" class="absolute right-3 top-1/2 -translate-y-1/2 text-(--text2) hover:text-(--text) cursor-pointer"
                            :aria-label="showKey ? 'Masquer la clé' : 'Afficher la clé'" @click="showKey = !showKey">
                            <i class="bi" :class="showKey ? 'bi-eye-slash' : 'bi-eye'" />
                        </button>
                    </div>
                </template>
                <button v-if="form.hasApiKey" type="button"
                    class="text-xs font-medium cursor-pointer" :class="form.removeKey ? 'text-(--text2) hover:text-(--text)' : 'text-red-500 hover:underline underline-offset-2'"
                    @click="form.removeKey = !form.removeKey; form.apiKey = ''">
                    {{ form.removeKey ? 'Garder la clé enregistrée' : 'Supprimer la clé enregistrée' }}
                </button>
                <p v-if="form.removeKey" class="text-xs text-(--text2)">La clé sera supprimée à l'enregistrement.</p>
            </div>

            <ProviderAccountPanel v-if="accountProvider && form.hasApiKey && !form.removeKey" :provider="accountProvider" :name="meta.name"
                :org-id="openedOrg?.id ?? ''" :console-url="PROVIDER_KEY_PAGES[accountProvider].url" />

            <div v-if="meta.id === 'custom'" class="space-y-2">
                <label :for="urlId" class="field-label">Adresse du serveur</label>
                <input :id="urlId" v-model="form.endpointUrl" type="text" placeholder="https://mon-serveur.local:11434/v1" class="field" />
            </div>

            <div v-if="meta.id === 'gateway'" class="space-y-2">
                <label :for="urlId" class="field-label">Adresse de votre passerelle Synco AI</label>
                <input :id="urlId" v-model="form.gatewayUrl" type="text" placeholder="https://ia-gateway.mon-organisation.fr" class="field" @blur="fetchGatewayModels" />
                <p class="text-xs text-(--text2) leading-relaxed">Le navigateur appelle cette passerelle directement, pas notre serveur, avec le compte Synco du membre. Ollama tourne à côté d'elle : elle sait déjà où le trouver.</p>
            </div>

            <div v-if="meta.id !== 'local'" class="space-y-2">
                <div class="flex items-center justify-between gap-3 flex-wrap">
                    <label class="field-label" :for="modelFieldId">Modèles proposés aux membres</label>
                    <button v-if="canListModels" type="button" class="inline-flex items-center gap-1.5 text-xs font-medium text-(--primary) hover:underline underline-offset-2 disabled:opacity-50 disabled:no-underline cursor-pointer"
                        :disabled="!modelKeySource || providerModels.loading.value" @click="loadModels(true)">
                        <i class="bi bi-arrow-repeat" :class="{ 'animate-spin': providerModels.loading.value }" />
                        {{ providerModels.models.value.length ? 'Actualiser la liste' : `Charger les modèles de ${meta.name}` }}
                    </button>
                </div>
                <ModelListEditor v-model:models="form.models" v-model:default-model="form.modelId" :input-id="modelFieldId"
                    :options="modelOptions" :placeholder="meta.defaultModel ? `Ex. ${meta.defaultModel}` : 'Ex. llama3.1:8b'" />
                <p v-if="canListModels && providerModels.error.value" class="text-xs text-red-500">{{ providerModels.error.value }}</p>
                <p v-else-if="canListModels && !modelKeySource" class="text-xs text-(--text2)">Renseignez la clé pour charger les modèles disponibles, ou saisissez n'importe quel identifiant.</p>
                <p v-else class="text-xs text-(--text2)">
                    Chaque membre choisit parmi ces modèles dans la conversation ; le modèle par défaut sert tant qu'il n'a rien choisi.
                    <template v-if="canListModels && providerModels.models.value.length">{{ providerModels.models.value.length }} modèles disponibles avec cette clé.</template>
                </p>
                <p v-if="meta.id === 'gateway' && loadingModels" class="text-xs text-(--text2)">
                    <i class="bi bi-arrow-repeat animate-spin mr-1" />Récupération des modèles de la passerelle…
                </p>
                <p v-else-if="meta.id === 'gateway' && modelsError" class="text-xs text-red-500">{{ modelsError }}</p>
            </div>

            <div v-if="meta.id !== 'local' && form.models.length > 1" class="space-y-2">
                <p class="field-label">Selon la difficulté <span class="font-normal text-(--text2)">(facultatif)</span></p>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div class="space-y-1.5">
                        <p class="text-xs text-(--text2)">Pour les tâches simples</p>
                        <SelectMenu v-model="form.lightModelId" :options="tierOptions" class="tier" aria-label="Modèle économique" />
                    </div>
                    <div class="space-y-1.5">
                        <p class="text-xs text-(--text2)">Pour les tâches difficiles</p>
                        <SelectMenu v-model="form.strongModelId" :options="tierOptions" class="tier" aria-label="Modèle puissant" />
                    </div>
                </div>
                <p class="text-xs text-(--text2) leading-relaxed">Synco choisit l'un ou l'autre selon chaque sous-tâche ; sans choix, le modèle habituel sert partout.</p>
            </div>

            <p v-if="meta.id === 'local'" class="text-[13px] text-(--text2) leading-relaxed">
                Aucun réglage : chaque membre télécharge le modèle adapté à son ordinateur à la première utilisation.
            </p>

            <!-- Service cloud : consentement demandé à l'activation et au changement de clé (validate() dans AISettings). -->
            <div v-if="meta.category === 'cloud'" class="cloud-notice">
                <p class="text-[13px] text-(--text) leading-relaxed">
                    <i class="bi bi-cloud-arrow-up mr-1.5 text-amber-500" />
                    Les conversations avec cette IA sont envoyées à {{ meta.name }}, hors du chiffrement de bout en bout de Synco.
                    <button type="button" class="underline underline-offset-2 text-(--text2) hover:text-(--text) cursor-pointer" @click="$emit('learn-more')">En savoir plus</button>
                </p>
                <label class="mt-3 flex items-center gap-2.5 cursor-pointer">
                    <input v-model="form.acceptedCloud" type="checkbox" class="w-4 h-4 accent-(--primary) cursor-pointer" />
                    <span class="text-[13px] font-medium text-(--text)">J'accepte que ces données soient traitées par {{ meta.name }}.</span>
                </label>
            </div>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref, useId, watch } from 'vue';
import { openedOrg } from '@/assets/var';
import { listGatewayModels } from '@/services/AIService';
import { PROVIDER_KEY_PAGES, isConnectableKind, type AiProviderMeta, type ConnectableKind } from '@/services/aiProviders';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import ModelListEditor from '@/components/windows/aiSettings/ModelListEditor.vue';
import ProviderAccountPanel from './ProviderAccountPanel.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import { isAccountProvider, type AccountProvider } from '@/services/aiProviderAccount';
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
}>();

defineEmits<{ (e: 'learn-more'): void }>();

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

const toggle = () => {
    props.form.enabled = !props.form.enabled;
    if (props.form.enabled && !props.form.models.length && props.meta.defaultModel) {
        props.form.models = [props.meta.defaultModel];
        props.form.modelId = props.meta.defaultModel;
    }
};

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
/* Réglages alignés sur le texte de la rangée (après l'icône de 40 px et son espace). */
.provider-body {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding: 0.25rem 1.25rem 1.25rem 4.75rem;
}
@media (max-width: 639px) { .provider-body { padding-left: 1.25rem; } }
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
    color: var(--text2);
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
.chip-primary { color: var(--primary); border-color: transparent; background: color-mix(in srgb, var(--primary) 12%, transparent); }
.cloud-notice {
    padding: 0.875rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid rgb(245 158 11 / 0.3);
    background: rgb(245 158 11 / 0.06);
}
.tier { display: block; width: 100%; }
.tier :deep(.select-menu-trigger) { width: 100%; justify-content: space-between; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
