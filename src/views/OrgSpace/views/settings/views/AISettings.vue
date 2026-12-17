<template>

    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="max-w-5xl mx-auto space-y-12">

                <div class="mb-8">
                    <h3 class="text-2xl font-black text-(--text) mb-2">{{ PART_HEADERS[part].title }}</h3>
                    <p class="text-sm text-(--text2) max-w-2xl">{{ PART_HEADERS[part].desc }}</p>
                </div>

                <div v-if="!openedOrg?.features?.includes('ai')" class="mb-8 p-6 bg-(--bg2) border border-(--border-color) rounded-2xl shadow-sm flex items-start gap-4">
                    <div class="w-10 h-10 rounded-xl bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                        <i class="bi bi-shield-lock-fill text-xl"></i>
                    </div>
                    <div>
                        <h4 class="text-(--text) font-bold text-sm">Module non inclus</h4>
                        <p class="text-(--text2) text-xs mt-1">Le module Synco AI n'est pas inclus dans votre abonnement actuel. Vous ne pouvez pas modifier ces paramètres.</p>
                    </div>
                </div>

                <div class="space-y-12" :class="{'opacity-50 pointer-events-none grayscale': !openedOrg?.features?.includes('ai')}">

                    <section v-if="part === 'providers'" data-setting="ai-local-providers" class="space-y-4">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Local / Auto-hébergé</h4>
                        <AiProviderCard v-for="meta in localProviders" :key="meta.id" :meta="meta" :form="forms[meta.id]"
                            :is-default="effectiveDefault === meta.id" @learn-more="showLearnMorePopup = true" />
                    </section>

                    <section v-if="part === 'providers'" data-setting="ai-cloud-providers" class="space-y-4">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Fournisseurs API Cloud</h4>
                        <AiProviderCard v-for="meta in cloudProviders" :key="meta.id" :meta="meta" :form="forms[meta.id]"
                            :is-default="effectiveDefault === meta.id" @learn-more="showLearnMorePopup = true" />
                    </section>

                    <section v-if="part === 'providers'" data-setting="ai-default-provider" class="space-y-4">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Fournisseur par défaut</h4>
                        <p class="text-xs text-(--text2) leading-relaxed -mt-2">
                            Utilisé tant qu'un membre n'a pas choisi un autre fournisseur dans l'assistant. Chaque membre peut
                            en changer pour lui-même parmi ceux que vous avez activés.
                        </p>
                        <div v-if="enabledForms.length" class="relative max-w-md">
                            <select v-model="defaultProvider"
                                class="w-full bg-(--bg) border border-(--border-color) px-4 py-3 text-sm focus:outline-none rounded-xl focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-all shadow-inner text-(--text)">
                                <option v-for="meta in enabledForms" :key="meta.id" :value="meta.id">{{ meta.name }}</option>
                            </select>
                        </div>
                        <p v-else class="text-xs text-red-400">Activez au moins un fournisseur pour que l'assistant soit utilisable.</p>
                    </section>

                    <!-- Qui peut en ajouter : la règle « Fournisseurs IA privés » n'est réglable qu'ici. -->
                    <AISecuritySettings v-if="part === 'member-keys'" :features="['personal_ai_providers']" embedded />

                    <section v-if="part === 'member-keys'" data-setting="ai-personal-kinds" class="space-y-4">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Types permis</h4>
                        <p class="text-xs text-(--text2) leading-relaxed -mt-2">
                            Les membres autorisés peuvent brancher leur propre clé ou leur propre serveur, parmi les types cochés ici.
                        </p>
                        <div class="flex flex-wrap gap-2">
                            <label v-for="k in PERSONAL_PROVIDER_KINDS" :key="k"
                                class="relative flex items-center gap-2 px-4 py-2 rounded-full border text-sm cursor-pointer transition-colors"
                                :class="personalKinds.includes(k) ? 'border-(--primary) bg-(--primary)/10 text-(--primary)' : 'border-(--border-color) text-(--text2)'">
                                <input type="checkbox" class="sr-only" :checked="personalKinds.includes(k)" @change="togglePersonalKind(k)" />
                                <i class="bi" :class="personalKinds.includes(k) ? 'bi-check-circle-fill' : 'bi-circle'"></i>{{ PERSONAL_KIND_META[k].name }}
                            </label>
                        </div>
                    </section>

                    <PersonalProvidersAdmin v-if="part === 'member-keys'" />

                    <section v-if="part === 'web-search'" data-setting="ai-web-search" class="space-y-4">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Recherche sur le web</h4>
                        <p class="text-xs text-(--text2) leading-relaxed -mt-2">
                            Permet à Synco AI de chercher sur internet et de lire des pages publiques. Sans runtime, les recherches partent
                            chez le service que vous reliez ci-dessous, avec votre clé ; avec un runtime, elles passent uniquement par lui. Chaque membre autorisé l'active ensuite
                            lui-même, après un avertissement, et confirme tout envoi qui semble contenir une information de Synco.
                        </p>
                        <!-- La règle « Accès web » n'est réglable qu'ici (plus dans Sécurité). -->
                        <AISecuritySettings :features="['web_access']" embedded />
                        <WebSearchServiceCard :form="webSearchForm" :stored="storedWebSearch" :org-id="openedOrg?.id ?? ''" :runtime-active="webVia === 'runtime'" />
                    </section>

                    <section v-if="part === 'providers'" data-setting="ai-reasoning" class="space-y-6">
                        <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2) mb-4">Profondeur de réflexion par défaut</h4>
                        <p class="text-xs text-(--text2) leading-relaxed -mt-2">
                            Contrôle combien l'IA réfléchit avant de répondre. Chaque membre peut l'ajuster pour lui-même depuis
                            l'assistant. Les fournisseurs avec un réglage natif (OpenAI o*/GPT-5, Gemini 2.5+) l'utilisent
                            directement ; les autres suivent une consigne adaptée dans le prompt système — l'effet dépend alors
                            aussi du modèle choisi.
                        </p>

                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <label v-for="level in reasoningLevels" :key="level.id"
                                class="relative flex flex-col p-5 border rounded-2xl cursor-pointer transition-all hover:shadow-md group"
                                :class="reasoningEffort === level.id ? 'border-(--primary) bg-(--primary)/5 shadow-sm' : 'border-(--border-color) bg-(--bg2) hover:border-(--text)/20'">

                                <input type="radio" :value="level.id" v-model="reasoningEffort" name="reasoningEffort" class="sr-only">

                                <div class="flex items-center justify-between mb-3">
                                    <span class="font-bold text-sm text-(--text)">{{ level.name }}</span>
                                    <div class="w-5 h-5 rounded-full border flex items-center justify-center transition-colors"
                                         :class="reasoningEffort === level.id ? 'border-(--primary) bg-(--primary)' : 'border-(--text)/30 group-hover:border-(--text)/50 bg-transparent'">
                                        <i v-if="reasoningEffort === level.id" class="bi bi-check text-white text-xs"></i>
                                    </div>
                                </div>
                                <p class="text-xs text-(--text2) leading-relaxed">{{ level.desc }}</p>

                            </label>
                        </div>
                    </section>

                </div>

            </div>
        </main>

        <!-- Modifications non enregistrées : Annuler ou Enregistrer, et pas de sortie de la page avant. -->
        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :attention="unsaved.attention.value" @close="resetChanges" @save="saveSettings" />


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
    AI_PROVIDERS, PERSONAL_PROVIDER_KINDS, allowedPersonalKinds, normalizeAiConfig, type AiProviderId, type PersonalProviderKind, type ReasoningEffort,
} from '@/services/aiProviders';
import { PERSONAL_KIND_META } from '@/services/aiPersonalProviders';

/** Trois pages du registre (Fournisseurs, Recherche web, Clés des membres) partagent ce formulaire et son enregistrement. */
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
        title: 'Clés des membres',
        desc: "Choisissez qui peut brancher sa propre clé ou son propre serveur. Vous voyez ensuite qui a ajouté quoi, jamais la clé ni l'usage. Bloquer un fournisseur l'interdit aussitôt et efface sa clé ; le membre voit seulement qu'il est interdit par l'administrateur, et peut le supprimer.",
    },
};

const toast = useToast();


const saving = ref<boolean>(false);
const showLearnMorePopup = ref<boolean>(false);

const localProviders = AI_PROVIDERS.filter(p => p.category === 'local');
const cloudProviders = AI_PROVIDERS.filter(p => p.category === 'cloud');

const reasoningLevels: Array<{ id: ReasoningEffort; name: string; desc: string }> = [
    { id: 'low', name: 'Bas', desc: 'Réponses rapides et directes, raisonnement minimal, moins de tokens consommés.' },
    { id: 'medium', name: 'Moyen', desc: "Comportement par défaut : bon équilibre entre rapidité et pertinence." },
    { id: 'high', name: 'Haut', desc: "Réflexion plus poussée avant de répondre : réponses plus pertinentes, mais plus lentes et plus coûteuses en tokens." },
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
// Un défaut désactivé ou jamais choisi retombe sur le premier fournisseur activé.
const effectiveDefault = computed<AiProviderId | null>(() =>
    forms[defaultProvider.value]?.enabled ? defaultProvider.value : (enabledForms.value[0]?.id ?? null));

type SnapForm = Pick<ProviderForm, 'enabled' | 'modelId' | 'models' | 'lightModelId' | 'strongModelId' | 'endpointUrl' | 'gatewayUrl' | 'acceptedCloud'>;

const snapshot = (f: Record<AiProviderId, SnapForm>, def: AiProviderId | null, effort: ReasoningEffort, kinds: readonly string[]) => JSON.stringify({
    def, effort, kinds: [...kinds].sort(),
    providers: AI_PROVIDERS.map(p => [p.id, f[p.id].enabled, f[p.id].modelId, f[p.id].models, f[p.id].lightModelId, f[p.id].strongModelId, f[p.id].endpointUrl, f[p.id].gatewayUrl, f[p.id].acceptedCloud]),
});

const hasChanges = computed(() => {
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

const resetChanges = () => {
    Object.assign(forms, buildForms());
    defaultProvider.value = initialConfig().defaultProvider;
    reasoningEffort.value = initialConfig().reasoningEffort;
    personalKinds.value = [...allowedPersonalKinds(initialConfig())];
    webSearchForm.provider = storedWebSearch.value?.provider ?? null;
    webSearchForm.apiKey = '';
};

const validate = (): string | null => {
    if (enabledForms.value.length === 0) return 'Activez au moins un fournisseur.';
    const initial = initialConfig();
    for (const meta of enabledForms.value) {
        const f = forms[meta.id];
        const keyAvailable = !!f.apiKey || (f.hasApiKey && !f.removeKey);
        if (meta.needsKey && !keyAvailable) return `Veuillez entrer une clé API pour ${meta.name}.`;
        if (meta.id === 'custom' && !f.endpointUrl) return "Veuillez entrer l'URL de l'endpoint pour le serveur custom.";
        if (meta.id === 'gateway' && !f.gatewayUrl) return "Veuillez entrer l'URL de votre Synco AI Gateway.";
        if (meta.id !== 'local' && (!f.models.length || !f.modelId)) return `Ajoutez au moins un modèle pour ${meta.name}.`;
        // Consentement demandé à l'activation d'un fournisseur cloud ou au changement de sa clé, pas à chaque enregistrement.
        const newlyEnabled = !initial.providers[meta.id]?.enabled;
        if (meta.category === 'cloud' && (newlyEnabled || !!f.apiKey) && !f.acceptedCloud) {
            return `Vous devez accepter les conditions d'utilisation de ${meta.name} (service cloud externe).`;
        }
    }
    return null;
};

const saveSettings = async () => {

    if (!hasChanges.value) return;

    const problem = validate();
    if (problem) return toast.show(problem, 'error');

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
        const activeModules = { ...(openedOrg.value?.activeModules || {}), aiConfig };

        const res = await sfetch(`/api/orgs/${openedOrg.value?.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ activeModules })
        }).then(res => res.json());

        if (res.error) {
            toast.show(res.error, 'error');
        } else {
            if (!openedOrg.value) return;

            // La réponse porte la config telle que le serveur l'a normalisée (drapeaux hasApiKey recalculés).
            const saved = res.activeModules || activeModules;
            openedOrg.value.activeModules = saved;

            const currentOrg = organizations.value.find(org => org.id === openedOrg.value?.id);
            if (currentOrg) {
                currentOrg.activeModules = saved;
            }

            resetChanges();
            toast.show('Configuration IA sauvegardée avec succès.', 'success');
        }
    } catch (err) {
        console.error(err);
        toast.show('Erreur lors de la sauvegarde.', 'error');
    } finally {
        saving.value = false;
    }
};

watch(() => openedOrg.value?.id, () => { resetChanges(); void loadWebVia(); });


const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
.animate-fade-in {
    animation: fadeIn 0.3s ease-out forwards;
}
@keyframes fadeIn {
    from { opacity: 0; transform: translateY(-5px); }
    to { opacity: 1; transform: translateY(0); }
}
</style>
