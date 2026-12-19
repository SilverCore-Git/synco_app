<template>

    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-3xl space-y-6">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">{{ PART_HEADERS[part].title }}</h1>
                    <p class="mt-2 text-sm text-(--text2) max-w-2xl">{{ PART_HEADERS[part].desc }}</p>
                </div>

                <p v-if="!aiIncluded" class="flex items-start gap-3 rounded-2xl border border-(--border-color) bg-(--bg2) px-5 py-4 text-sm text-(--text2)" role="status">
                    <i class="bi bi-lock-fill mt-0.5" />
                    <span>Synco AI n'est pas inclus dans l'offre de l'organisation : ces réglages sont en lecture seule.</span>
                </p>

                <div class="space-y-6" :class="{ 'opacity-60 pointer-events-none': !aiIncluded }" :inert="!aiIncluded || undefined">

                    <!-- ============ Fournisseurs ============ -->
                    <section v-if="part === 'providers'" data-setting="ai-default-provider" class="ai-card">
                        <header class="ai-card-header">Par défaut</header>
                        <dl>
                            <div class="ai-row">
                                <dt>
                                    <p class="text-sm text-(--text)">Fournisseur</p>
                                    <p class="mt-0.5 text-xs text-(--text2)">Tant qu'un membre n'en a pas choisi un autre parmi ceux activés.</p>
                                </dt>
                                <dd>
                                    <SelectMenu v-if="enabledForms.length" v-model="defaultChoice" :options="defaultOptions" align="right" aria-label="Fournisseur par défaut" />
                                    <span v-else class="text-[13px] text-red-500">Activez au moins un fournisseur ci-dessous</span>
                                </dd>
                            </div>
                            <div class="ai-row" data-setting="ai-reasoning">
                                <dt>
                                    <p class="text-sm text-(--text)">Profondeur de réflexion</p>
                                    <p class="mt-0.5 text-xs text-(--text2)">{{ reasoningLevels.find(l => l.id === reasoningEffort)?.desc }}</p>
                                </dt>
                                <dd>
                                    <div class="seg" role="radiogroup" aria-label="Profondeur de réflexion par défaut">
                                        <button
                                            v-for="level in reasoningLevels"
                                            :key="level.id"
                                            type="button"
                                            role="radio"
                                            :aria-checked="reasoningEffort === level.id"
                                            :class="{ 'seg-on': reasoningEffort === level.id }"
                                            @click="reasoningEffort = level.id"
                                        >
                                            {{ level.name }}
                                        </button>
                                    </div>
                                </dd>
                            </div>
                        </dl>
                        <p class="px-5 py-3 border-t border-(--border-color) text-xs text-(--text2) leading-relaxed">
                            Chaque membre peut changer les deux pour lui-même dans l'assistant. La réflexion utilise le réglage natif du
                            fournisseur quand il en a un (OpenAI o* et GPT-5, Gemini 2.5 et plus) ; sinon une consigne, dont l'effet dépend du modèle.
                        </p>
                    </section>

                    <section v-if="part === 'providers'" data-setting="ai-providers" class="ai-card">
                        <header class="ai-card-header">
                            Fournisseurs
                            <span class="text-xs font-normal text-(--text2) tabular-nums">{{ enabledForms.length }} activé{{ enabledForms.length > 1 ? 's' : '' }} sur {{ AI_PROVIDERS.length }}</span>
                        </header>
                        <AiProviderCard v-for="meta in enabledOrdered" :key="meta.id" :meta="meta" :form="forms[meta.id]"
                            :is-default="effectiveDefault === meta.id" :open="openProvider === meta.id"
                            @update:open="o => openProvider = o ? meta.id : null" @learn-more="showLearnMorePopup = true" />
                        <p v-if="!enabledForms.length" class="px-5 py-6 text-center text-sm text-(--text2)">
                            Aucun fournisseur activé : Synco AI n'est utilisable qu'avec au moins un. Choisissez-en un ci-dessous.
                        </p>
                        <div v-if="disabledProviders.length" class="border-t border-(--border-color)">
                            <h2 class="ai-group">Non activés</h2>
                            <div class="flex flex-wrap gap-2 px-5 pt-1.5 pb-4">
                                <button
                                    v-for="meta in disabledProviders"
                                    :key="meta.id"
                                    :data-setting="`ai-provider-${meta.id}`"
                                    type="button"
                                    class="add-chip"
                                    :title="meta.desc"
                                    @click="enableProvider(meta)"
                                >
                                    <i class="bi" :class="meta.icon" />
                                    {{ meta.name }}
                                    <i class="bi bi-plus-lg text-(--text2)" />
                                </button>
                            </div>
                        </div>
                    </section>

                    <!-- Qui peut en ajouter, et quels types : une seule barre d'enregistrement pour les deux (sharedSave). -->
                    <AISecuritySettings v-if="part === 'member-keys'" ref="keysPolicy" :features="['personal_ai_providers']" embedded shared-save
                        @dirty="(d, m) => { policyDirty = d; policyMessage = m; }" />

                    <section v-if="part === 'member-keys'" data-setting="ai-personal-kinds" class="ai-card">
                        <header class="ai-card-header">
                            Types permis
                            <span class="text-xs font-normal text-(--text2) tabular-nums">{{ personalKinds.length }} sur {{ PERSONAL_PROVIDER_KINDS.length }}</span>
                        </header>
                        <p class="px-5 pt-3 text-xs text-(--text2) leading-relaxed">Ce que les personnes autorisées peuvent brancher elles-mêmes.</p>
                        <ul class="kinds">
                            <li v-for="k in PERSONAL_PROVIDER_KINDS" :key="k" class="kind">
                                <i class="bi text-base text-(--text2) w-5 text-center" :class="PERSONAL_KIND_META[k].icon" />
                                <span class="flex-1 min-w-0">
                                    <span :id="`kind-${k}`" class="block text-sm font-medium text-(--text) truncate">{{ PERSONAL_KIND_META[k].name }}</span>
                                    <span class="block text-xs text-(--text2)">{{ PERSONAL_KIND_META[k].cloud ? 'Service cloud, clé du membre' : 'Serveur du membre, appelé par son navigateur' }}</span>
                                </span>
                                <ToggleSwitch :model-value="personalKinds.includes(k)" :aria-labelledby="`kind-${k}`" @update:model-value="togglePersonalKind(k)" />
                            </li>
                        </ul>
                    </section>

                    <PersonalProvidersAdmin v-if="part === 'member-keys'" />

                    <!-- Règle « Accès web » et service : une seule barre d'enregistrement pour les deux (sharedSave). -->
                    <section v-if="part === 'web-search'" data-setting="ai-web-search" class="space-y-6">
                        <AISecuritySettings ref="webPolicy" :features="['web_access']" embedded shared-save :web-note="false"
                            @dirty="(d, m) => { policyDirty = d; policyMessage = m; }" />
                        <WebSearchServiceCard :form="webSearchForm" :stored="storedWebSearch" :org-id="openedOrg?.id ?? ''" :runtime-active="webVia === 'runtime'" />
                    </section>


                </div>

            </div>
        </main>

        <!-- Modifications non enregistrées : Annuler ou Enregistrer, et pas de sortie de la page avant. -->
        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :message="overlayMessage" :attention="unsaved.attention.value" @close="resetChanges" @save="saveSettings" />


    <Popup :is-open="showLearnMorePopup" @close="showLearnMorePopup = false">
        <template #title>Utilisation de services Cloud externes</template>
        <div class="space-y-4 text-sm text-(--text) leading-relaxed">
            <p>En choisissant un fournisseur IA externe (tel que OpenAI, Google Gemini, Mistral AI, etc.), vous acceptez que les données de votre organisation (requêtes, documents analysés, historiques de conversation, etc.) soient transmises et traitées sur les serveurs de ce fournisseur.</p>
            
            <h4 class="font-bold text-(--text) mt-4">Ce que cela implique :</h4>
            <ul class="list-disc pl-5 space-y-2 bg-(--bg) border border-(--border-color) p-4 rounded-xl shadow-inner">
                <li><strong class="text-(--text)">Confidentialité des données :</strong> Les données transmises sont soumises à la politique de confidentialité du fournisseur choisi.</li>
                <li><strong class="text-(--text)">Décharge de responsabilité :</strong> SilverCore agit uniquement comme un intermédiaire. Nous n'hébergeons pas ces données sur notre infrastructure E2EE et nous déclinons toute responsabilité quant à la gestion des données de la part du fournisseur cloud.</li>
                <li><strong class="text-(--text)">Recommandation :</strong> Assurez-vous de ne pas envoyer d'informations sensibles (données médicales, mots de passe, secrets industriels) à travers un modèle d'IA tiers si vous n'avez pas un accord d'entreprise spécifique avec le fournisseur.</li>
            </ul>

            <p class="pt-2 font-medium">Si la confidentialité absolue est requise, privilégiez l'option <span class="text-(--primary)">WebGPU (Local)</span> ou un <span class="text-(--primary)">Serveur Client (Custom)</span> hébergé sur votre propre infrastructure privée.</p>
        </div>
        <template #footer>
            <button @click="showLearnMorePopup = false" class="primary px-6 py-2.5 rounded-xl text-sm font-medium">J'ai compris</button>
        </template>
    </Popup>

    <!-- Racine unique (Popup/ConfirmDelete sont téléportés dans body) : les <Transition> de changement de vue n'animent qu'un élément. -->
    </div>
</template>

<script lang="ts" setup>

import { ref, reactive, computed, watch, onMounted } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import Popup from '@/components/Popup.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import { openedOrg, organizations } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import AiProviderCard, { type ProviderForm } from './components/AiProviderCard.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import PersonalProvidersAdmin from './components/PersonalProvidersAdmin.vue';
import WebSearchServiceCard, { type WebSearchForm } from './components/WebSearchServiceCard.vue';
import { readOrgWebSearch, webSearchPayload } from '@/services/orgWebSearch';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    AI_PROVIDERS, PERSONAL_PROVIDER_KINDS, allowedPersonalKinds, normalizeAiConfig, type AiProviderId, type AiProviderMeta, type PersonalProviderKind, type ReasoningEffort,
} from '@/services/aiProviders';
import { PERSONAL_KIND_META } from '@/services/aiPersonalProviders';

/** Trois pages du registre (Fournisseurs, Recherche web, Fournisseurs privés) partagent ce formulaire et son enregistrement. */
type AiSettingsPart = 'providers' | 'web-search' | 'member-keys';
withDefaults(defineProps<{ part?: AiSettingsPart }>(), { part: 'providers' });

const PART_HEADERS: Record<AiSettingsPart, { title: string; desc: string }> = {
    providers: {
        title: 'Fournisseurs',
        desc: "Activez les fournisseurs que les membres de votre organisation peuvent utiliser avec Synco AI, puis choisissez celui proposé par défaut. Chaque membre peut ensuite en changer pour lui-même.",
    },
    'web-search': {
        title: 'Recherche web',
        desc: "Qui peut laisser Synco AI chercher sur internet, et par quel service passent ses recherches.",
    },
    'member-keys': {
        title: 'Fournisseurs privés',
        desc: "Les IA que les membres branchent eux-mêmes, avec leur propre clé ou leur propre serveur. Vous voyez qui a ajouté quoi, jamais la clé ni l'usage.",
    },
};

const toast = useToast();


const saving = ref<boolean>(false);
const showLearnMorePopup = ref<boolean>(false);


const reasoningLevels: Array<{ id: ReasoningEffort; name: string; desc: string }> = [
    { id: 'low', name: 'Légère', desc: 'Réponses rapides et directes, moins de jetons consommés.' },
    { id: 'medium', name: 'Moyenne', desc: 'Un équilibre entre rapidité et pertinence.' },
    { id: 'high', name: 'Poussée', desc: 'Réponses plus réfléchies, mais plus lentes et plus coûteuses en jetons.' },
];

const buildForms = (): Record<AiProviderId, ProviderForm> => {
    const cfg = normalizeAiConfig(openedOrg.value?.activeModules?.aiConfig);
    return Object.fromEntries(AI_PROVIDERS.map(meta => {
        const entry = cfg.providers[meta.id];
        return [meta.id, {
            enabled: !!entry?.enabled,
            modelId: entry?.modelId || '',
            models: [...(entry?.models ?? [])],
            lightModelId: entry?.lightModelId || '',
            strongModelId: entry?.strongModelId || '',
            endpointUrl: entry?.endpointUrl || '',
            gatewayUrl: entry?.gatewayUrl || '',
            apiKey: '',
            hasApiKey: !!entry?.hasApiKey,
            removeKey: false,
            acceptedCloud: !!entry?.acceptedCloud,
        } satisfies ProviderForm];
    })) as Record<AiProviderId, ProviderForm>;
};

const forms = reactive<Record<AiProviderId, ProviderForm>>(buildForms());
const initialConfig = () => normalizeAiConfig(openedOrg.value?.activeModules?.aiConfig);
const defaultProvider = ref<AiProviderId>(initialConfig().defaultProvider);
const reasoningEffort = ref<ReasoningEffort>(initialConfig().reasoningEffort);
// Types de fournisseur que les membres peuvent ajouter eux-mêmes (15 §12.2) ; absent côté serveur = tous.
const personalKinds = ref<PersonalProviderKind[]>([...allowedPersonalKinds(initialConfig())]);
const togglePersonalKind = (k: PersonalProviderKind) => {
    personalKinds.value = personalKinds.value.includes(k) ? personalKinds.value.filter(x => x !== k) : [...personalKinds.value, k];
};

// Service de recherche web de l'org (null = aucun) ; la clé n'est jamais relue, seulement `hasApiKey`.
const storedWebSearch = computed(() => readOrgWebSearch(openedOrg.value?.activeModules?.aiConfig));
const webSearchForm = reactive<WebSearchForm>({ provider: storedWebSearch.value?.provider ?? null, apiKey: '' });
const webSearchChanged = computed(() => webSearchForm.provider !== (storedWebSearch.value?.provider ?? null) || webSearchForm.apiKey.trim() !== '');
// Runtime actif : les recherches passent par lui seul (le réglage reste modifiable, il s'appliquera sans runtime).
const webVia = ref<'runtime' | 'api' | null>(null);
const loadWebVia = async () => {
    const orgId = openedOrg.value?.id;
    if (!orgId) return;
    try {
        webVia.value = (await fetchMyFeatures(runtimeDeps().api, orgId)).find(f => f.feature === 'web_access')?.via ?? null;
    } catch {
        webVia.value = null;
    }
};
onMounted(loadWebVia);

const enabledForms = computed(() => AI_PROVIDERS.filter(p => forms[p.id].enabled));
const aiIncluded = computed(() => !!openedOrg.value?.features?.includes('ai'));
// Le défaut en premier, puis l'ordre du registre ; une seule rangée ouverte à la fois.
const enabledOrdered = computed(() => [...enabledForms.value].sort((a, b) => Number(b.id === effectiveDefault.value) - Number(a.id === effectiveDefault.value)));
const disabledProviders = computed(() => AI_PROVIDERS.filter(p => !forms[p.id].enabled));
const openProvider = ref<AiProviderId | null>(null);
const enableProvider = (meta: AiProviderMeta) => {
    const f = forms[meta.id];
    f.enabled = true;
    if (!f.models.length && meta.defaultModel) {
        f.models = [meta.defaultModel];
        f.modelId = meta.defaultModel;
    }
    openProvider.value = meta.id === 'local' ? null : meta.id;
};
const defaultOptions = computed(() => enabledForms.value.map(m => ({ value: m.id, label: m.name })));
// La liste montre le défaut effectif (un défaut désactivé retombe sur le premier activé) ; choisir l'enregistre.
const defaultChoice = computed<AiProviderId>({
    get: () => effectiveDefault.value ?? enabledForms.value[0]!.id,
    set: (id) => { defaultProvider.value = id; },
});
// Un défaut désactivé ou jamais choisi retombe sur le premier fournisseur activé.
const effectiveDefault = computed<AiProviderId | null>(() =>
    forms[defaultProvider.value]?.enabled ? defaultProvider.value : (enabledForms.value[0]?.id ?? null));

type SnapForm = Pick<ProviderForm, 'enabled' | 'modelId' | 'models' | 'lightModelId' | 'strongModelId' | 'endpointUrl' | 'gatewayUrl' | 'acceptedCloud'>;

const snapshot = (f: Record<AiProviderId, SnapForm>, def: AiProviderId | null, effort: ReasoningEffort, kinds: readonly string[]) => JSON.stringify({
    def, effort, kinds: [...kinds].sort(),
    providers: AI_PROVIDERS.map(p => [p.id, f[p.id].enabled, f[p.id].modelId, f[p.id].models, f[p.id].lightModelId, f[p.id].strongModelId, f[p.id].endpointUrl, f[p.id].gatewayUrl, f[p.id].acceptedCloud]),
});

// Règle « Accès web » (page Recherche web) : enregistrée avec le reste, par la même barre.
type PolicyHandle = { saveAll: () => Promise<boolean>; cancel: () => void };
const webPolicy = ref<PolicyHandle | null>(null);
// Règle « Fournisseurs IA privés » (page Fournisseurs privés), même principe.
const keysPolicy = ref<PolicyHandle | null>(null);
const policyRef = () => webPolicy.value ?? keysPolicy.value;
const policyDirty = ref(false);
const policyMessage = ref<string | null>(null);

const configDirty = computed(() => {
    const initialForms = (() => {
        const cfg = initialConfig();
        return Object.fromEntries(AI_PROVIDERS.map(p => {
            const e = cfg.providers[p.id];
            return [p.id, { enabled: !!e?.enabled, modelId: e?.modelId || '', models: [...(e?.models ?? [])], lightModelId: e?.lightModelId || '', strongModelId: e?.strongModelId || '', endpointUrl: e?.endpointUrl || '', gatewayUrl: e?.gatewayUrl || '', acceptedCloud: !!e?.acceptedCloud }];
        })) as Record<AiProviderId, SnapForm>;
    })();
    const initial = initialConfig();
    const keysTouched = AI_PROVIDERS.some(p => forms[p.id].apiKey !== '' || forms[p.id].removeKey);
    return keysTouched || webSearchChanged.value || snapshot(forms, effectiveDefault.value, reasoningEffort.value, personalKinds.value) !== snapshot(initialForms, initial.defaultProvider, initial.reasoningEffort, allowedPersonalKinds(initial));
});

const hasChanges = computed(() => configDirty.value || policyDirty.value);
// Un type retiré efface les clés des membres de ce type à l'enregistrement (withdrawDisallowedKinds dans l'API).
const removedKinds = computed(() => allowedPersonalKinds(initialConfig()).filter(k => !personalKinds.value.includes(k)));
const overlayMessage = computed(() => {
    const parts: string[] = [];
    if (removedKinds.value.length) {
        const names = removedKinds.value.map(k => PERSONAL_KIND_META[k].name).join(', ');
        parts.push(`Les clés déjà ajoutées par les membres pour ${names} seront effacées.`);
    }
    if (policyDirty.value && policyMessage.value) parts.push(policyMessage.value);
    return parts.length ? parts.join(' ') : null;
});

const resetChanges = () => {
    policyRef()?.cancel();
    resetConfig();
};

/** Le formulaire revient à la configuration enregistrée (la règle Accès web n'est pas touchée). */
const resetConfig = () => {
    Object.assign(forms, buildForms());
    defaultProvider.value = initialConfig().defaultProvider;
    reasoningEffort.value = initialConfig().reasoningEffort;
    personalKinds.value = [...allowedPersonalKinds(initialConfig())];
    webSearchForm.provider = storedWebSearch.value?.provider ?? null;
    webSearchForm.apiKey = '';
};

const validate = (): string | null => {
    if (enabledForms.value.length === 0) return 'Activez au moins un fournisseur.';
    const fail = (meta: AiProviderMeta, msg: string) => { openProvider.value = meta.id; return msg; };
    const initial = initialConfig();
    for (const meta of enabledForms.value) {
        const f = forms[meta.id];
        const keyAvailable = !!f.apiKey || (f.hasApiKey && !f.removeKey);
        if (meta.needsKey && !keyAvailable) return fail(meta, `Il manque la clé API de ${meta.name}.`);
        if (meta.id === 'custom' && !f.endpointUrl) return fail(meta, `Il manque l'adresse du serveur pour ${meta.name}.`);
        if (meta.id === 'gateway' && !f.gatewayUrl) return fail(meta, "Il manque l'adresse de la passerelle Synco AI.");
        if (meta.id !== 'local' && (!f.models.length || !f.modelId)) return fail(meta, `Ajoutez au moins un modèle pour ${meta.name}.`);
        // Consentement demandé à l'activation d'un fournisseur cloud ou au changement de sa clé, pas à chaque enregistrement.
        const newlyEnabled = !initial.providers[meta.id]?.enabled;
        if (meta.category === 'cloud' && (newlyEnabled || !!f.apiKey) && !f.acceptedCloud) {
            return fail(meta, `Acceptez l'envoi des données à ${meta.name} (onglet Connexion).`);
        }
    }
    return null;
};

const saveSettings = async () => {
    if (!hasChanges.value) return;
    // La configuration d'abord (elle peut être refusée), puis la règle.
    if (configDirty.value && !(await saveConfig())) return;
    if (policyDirty.value) {
        saving.value = true;
        const ok = await policyRef()?.saveAll();
        saving.value = false;
        if (!ok) return;
    }
    toast.show('Réglages enregistrés.', 'success');
};

/** Enregistre aiConfig ; vrai si c'est fait. */
const saveConfig = async (): Promise<boolean> => {

    const problem = validate();
    if (problem) { toast.show(problem, 'error'); return false; }

    saving.value = true;

    try {
        const providers = Object.fromEntries(AI_PROVIDERS.map(meta => {
            const f = forms[meta.id];
            return [meta.id, {
                enabled: f.enabled,
                modelId: f.modelId,
                // Liste complète : ce qui est envoyé fait foi (un modèle retiré n'est plus autorisé).
                models: f.models,
                // Vide = palier absent (retombe sur le modèle habituel).
                lightModelId: f.lightModelId,
                strongModelId: f.strongModelId,
                endpointUrl: f.endpointUrl,
                gatewayUrl: f.gatewayUrl,
                // Case « J'accepte… » enregistrée : elle reste cochée au rechargement.
                ...(f.acceptedCloud && { acceptedCloud: true }),
                // undefined = clé inchangée, null = suppression explicite.
                ...(f.apiKey ? { apiKey: f.apiKey } : f.removeKey ? { apiKey: null } : {}),
            }];
        }));

        const aiConfig = {
            defaultProvider: effectiveDefault.value, reasoningEffort: reasoningEffort.value, providers,
            personalProviders: { allowedKinds: personalKinds.value },
            // Absent = inchangé ; envoyé seulement s'il a été touché (null = « Aucun », clés supprimées).
            ...(webSearchChanged.value && { webSearch: webSearchPayload(webSearchForm.provider, webSearchForm.apiKey) }),
        };
        // activeModules en entier, modules inchangés compris : une API antérieure à synco_api d846d1b remplace tout
        // activeModules quand aiConfig est présent (envoyer aiConfig seul y effaçait les modules). L'API actuelle
        // n'exige ORG_GENERAL que si un module change vraiment : ORG_AI suffit ici.
        const activeModules = { ...(openedOrg.value?.activeModules || {}), aiConfig };

        const res = await sfetch(`/api/orgs/${openedOrg.value?.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ activeModules })
        }).then(res => res.json());

        if (res.error) {
            toast.show(res.error, 'error');
            return false;
        } else {
            if (!openedOrg.value) return false;

            // La réponse porte la config telle que le serveur l'a normalisée (drapeaux hasApiKey recalculés).
            const saved = res.activeModules || activeModules;
            openedOrg.value.activeModules = saved;

            const currentOrg = organizations.value.find(org => org.id === openedOrg.value?.id);
            if (currentOrg) {
                currentOrg.activeModules = saved;
            }

            resetConfig();
            return true;
        }
    } catch (err) {
        console.error(err);
        toast.show("L'enregistrement a échoué. Réessayez.", 'error');
        return false;
    } finally {
        saving.value = false;
    }
};

watch(() => openedOrg.value?.id, () => { resetChanges(); void loadWebVia(); });


const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
/* Même surface que les autres pages des paramètres (dash-card de l'accueil). */
.ai-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
    overflow: hidden;
}
.ai-card-header {
    min-height: 3rem;
    padding: 0 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    border-bottom: 1px solid var(--border-color);
    font-size: 0.875rem;
    font-weight: 600;
}
.ai-group {
    padding: 0.875rem 1.25rem 0.25rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text2);
}
.ai-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    padding: 0.875rem 1.25rem;
}
.ai-row + .ai-row { border-top: 1px solid var(--border-color); }
.ai-row dt { flex: 1 1 16rem; min-width: 0; }
.add-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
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
.add-chip:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.kinds { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 0.5rem; padding: 0.75rem 1.25rem 1.25rem; }
.kind {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.625rem 0.75rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
}
.seg {
    display: inline-flex;
    gap: 0.125rem;
    padding: 0.125rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
}
.seg button {
    height: 1.875rem;
    padding: 0 0.875rem;
    border-radius: 0.625rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text2);
    cursor: pointer;
}
.seg button:hover { color: var(--text); }
.seg .seg-on { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
</style>
