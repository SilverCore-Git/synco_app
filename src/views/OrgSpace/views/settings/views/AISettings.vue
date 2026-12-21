<template>

    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl space-y-6">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">{{ PART_HEADERS[part].title }}</h1>
                    <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                </div>

                <p v-if="!aiIncluded" class="set-panel flex items-start gap-3 text-sm text-(--text2)" role="status">
                    <i class="bi bi-lock-fill mt-0.5" />
                    <span>Synco AI n'est pas inclus dans l'offre de l'organisation : ces réglages sont en lecture seule.</span>
                </p>

                <div :class="{ 'opacity-60 pointer-events-none': !aiIncluded }" :inert="!aiIncluded || undefined">

                    <!-- ============ Fournisseurs ============ -->
                    <SettingsSection v-if="part === 'providers'" data-setting="ai-default-provider" title="Par défaut" desc="Ce que l'assistant utilise tant qu'un membre n'a rien choisi.">
                        <div class="set-list">
                            <div class="set-row">
                                <SelectMenu v-if="enabledForms.length" v-model="defaultChoice" :options="defaultOptions" prefix="Fournisseur" aria-label="Fournisseur par défaut" />
                                <span v-else class="text-[13px] text-red-500">Activez au moins un fournisseur</span>
                                <div class="flex items-center gap-3" data-setting="ai-reasoning">
                                    <span id="ai-reasoning-label" class="text-[13px] text-(--text2)">Réflexion</span>
                                    <div class="set-seg" role="radiogroup" aria-labelledby="ai-reasoning-label" :title="REASONING_NOTE">
                                        <button
                                            v-for="level in reasoningLevels"
                                            :key="level.id"
                                            type="button"
                                            role="radio"
                                            :aria-checked="reasoningEffort === level.id"
                                            :class="{ 'set-seg-on': reasoningEffort === level.id }"
                                            :title="level.desc"
                                            @click="reasoningEffort = level.id"
                                        >
                                            {{ level.name }}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </SettingsSection>

                    <SettingsSection v-if="part === 'providers'" data-setting="ai-providers" title="Activés" desc="Chaque membre choisit ensuite parmi eux, dans l'assistant.">
                        <div class="set-list">
                            <AiProviderCard v-for="meta in enabledOrdered" :key="meta.id" :meta="meta" :form="forms[meta.id]"
                                :is-default="effectiveDefault === meta.id" :open="openProvider === meta.id"
                                @update:open="o => openProvider = o ? meta.id : null" @learn-more="showLearnMorePopup = true" />
                            <p v-if="!enabledForms.length" class="px-5 py-5 text-sm text-(--text2)">
                                Aucun fournisseur activé : Synco AI n'est utilisable qu'avec au moins un.
                            </p>
                            <!-- Les fournisseurs non activés : un seul bouton et son menu, leurs noms écrits à côté. -->
                            <div v-if="disabledProviders.length" class="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4">
                                <DropDown align="left" content-iner-t-w="min-w-[300px]">
                                    <template #trigger>
                                        <button type="button" class="set-btn"><i class="bi bi-plus-lg" />Ajouter un fournisseur</button>
                                    </template>
                                    <template #content>
                                        <button
                                            v-for="meta in disabledProviders"
                                            :key="meta.id"
                                            :data-setting="`ai-provider-${meta.id}`"
                                            type="button"
                                            class="dropdown-item-style gap-2.5"
                                            :title="meta.desc"
                                            @click="enableProvider(meta)"
                                        >
                                            <i class="bi text-(--text2)" :class="meta.icon" />{{ meta.name }}
                                        </button>
                                    </template>
                                </DropDown>
                                <span class="text-[13px] text-(--text2)">{{ disabledProviders.map(p => p.name).join(', ') }}</span>
                            </div>
                        </div>
                    </SettingsSection>

                    <!-- Fournisseurs privés : la liste d'abord ; la règle et les types permis partagent la barre (sharedSave). -->
                    <SettingsSection v-if="part === 'member-keys'" title="Ajoutés" desc="Vous voyez qui a branché quoi, jamais la clé ni les conversations.">
                        <PersonalProvidersAdmin @summary="x => privateSummary = x" />
                    </SettingsSection>
                    <SettingsSection v-if="part === 'member-keys'" title="Qui peut en ajouter" desc="Leurs conversations partent chez ce fournisseur, hors de votre choix.">
                        <AISecuritySettings ref="keysPolicy" :features="['personal_ai_providers']" embedded shared-save
                            @loaded="ps => policySummary = ps[0] ?? null" @dirty="(d, m) => { policyDirty = d; policyMessage = m; }" />
                    </SettingsSection>
                    <SettingsSection v-if="part === 'member-keys'" data-setting="ai-personal-kinds" title="Types permis" desc="Retirer un type efface les clés déjà ajoutées de ce type.">
                        <ul class="set-list kinds">
                            <li v-for="k in PERSONAL_PROVIDER_KINDS" :key="k" class="kind">
                                <i class="bi text-(--text2) text-center" :class="PERSONAL_KIND_META[k].icon" />
                                <span :id="`kind-${k}`" class="min-w-0 truncate text-sm font-medium text-(--text)" :title="PERSONAL_KIND_META[k].desc">{{ PERSONAL_KIND_META[k].name }}</span>
                                <ToggleSwitch :model-value="personalKinds.includes(k)" :aria-labelledby="`kind-${k}`" @update:model-value="togglePersonalKind(k)" />
                            </li>
                        </ul>
                    </SettingsSection>


                    <!-- Règle « Accès web » et service : une seule barre d'enregistrement pour les deux (sharedSave). -->
                    <SettingsSection v-if="part === 'web-search'" data-setting="ai-web-search" title="Qui peut l'activer" desc="Chacun l'active ensuite pour lui, après un avertissement.">
                        <AISecuritySettings ref="webPolicy" :features="['web_access']" embedded shared-save
                            @loaded="ps => policySummary = ps[0] ?? null" @dirty="(d, m) => { policyDirty = d; policyMessage = m; }" />
                    </SettingsSection>
                    <SettingsSection v-if="part === 'web-search'" title="Service" desc="Les recherches partent chez lui, avec la clé de l'organisation, et il les facture.">
                        <WebSearchServiceCard :form="webSearchForm" :stored="storedWebSearch" :org-id="openedOrg?.id ?? ''" :runtime-active="webVia === 'runtime'" />
                    </SettingsSection>
                </div>

            </div>
        </main>

        <!-- Modifications non enregistrées : Annuler ou Enregistrer, et pas de sortie de la page avant. -->
        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :message="overlayMessage" :attention="unsaved.attention.value" @close="resetChanges" @save="saveSettings" />


    <Popup :is-open="showLearnMorePopup" @close="showLearnMorePopup = false">
        <template #title>Utilisation de services Cloud externes</template>
        <div class="space-y-3 text-sm text-(--text) leading-relaxed">
            <p>Avec un fournisseur cloud (OpenAI, Google Gemini, Mistral AI, Anthropic), les conversations, les documents lus et les historiques sont envoyés à ce fournisseur, hors du chiffrement de bout en bout de Synco, et traités selon sa politique de confidentialité.</p>
            <p>N'y envoyez pas de données sensibles sans accord d'entreprise avec lui.</p>
            <p>Pour une confidentialité complète : WebGPU (local), votre propre serveur ou une passerelle Synco AI.</p>
        </div>
        <template #footer>
            <button type="button" class="primary" @click="showLearnMorePopup = false">J'ai compris</button>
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
import DropDown from '@/components/DropDown.vue';
import SettingsSection from './components/SettingsSection.vue';
import { openedOrg, organizations } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import AiProviderCard, { type ProviderForm } from './components/AiProviderCard.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import PersonalProvidersAdmin from './components/PersonalProvidersAdmin.vue';
import WebSearchServiceCard, { type WebSearchForm } from './components/WebSearchServiceCard.vue';
import { ORG_WEB_SEARCH_META, readOrgWebSearch, webSearchPayload } from '@/services/orgWebSearch';
import { fetchMyFeatures, type PolicySummary } from '@/services/aiFeaturePolicies';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    AI_PROVIDERS, PERSONAL_PROVIDER_KINDS, allowedPersonalKinds, normalizeAiConfig, type AiProviderId, type AiProviderMeta, type PersonalProviderKind, type ReasoningEffort,
} from '@/services/aiProviders';
import { PERSONAL_KIND_META } from '@/services/aiPersonalProviders';

/** Trois pages du registre (Fournisseurs, Recherche web, Fournisseurs privés) partagent ce formulaire et son enregistrement. */
type AiSettingsPart = 'providers' | 'web-search' | 'member-keys';
const props = withDefaults(defineProps<{ part?: AiSettingsPart }>(), { part: 'providers' });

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


const REASONING_NOTE = "Chaque membre peut la changer pour lui dans l'assistant. Elle utilise le réglage natif du fournisseur quand il en a un (OpenAI o* et GPT-5, Gemini 2.5 et plus), sinon une consigne dont l'effet dépend du modèle.";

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
const fmt = (n: number) => n.toLocaleString('fr-FR');
const memberCount = computed(() => openedOrg.value?.stats?.memberCount ?? openedOrg.value?.members?.length ?? 0);
/** Sous le titre, avec les vrais chiffres ; la phrase de PART_HEADERS pour les pages qui n'en ont pas encore. */
const headline = computed(() => {
    if (props.part === 'providers') {
        const n = enabledForms.value.length;
        if (!n) return "Aucun fournisseur activé : Synco AI n'est pas utilisable.";
        const def = effectiveDefault.value ? AI_PROVIDERS.find(p => p.id === effectiveDefault.value)?.name : null;
        return `${n} fournisseur${n > 1 ? 's' : ''} activé${n > 1 ? 's' : ''} pour les ${fmt(memberCount.value)} membres${def ? ` ; ${def} par défaut` : ''}.`;
    }
    if (props.part === 'web-search') {
        const via = webVia.value === 'runtime' ? 'Les recherches passent par le runtime'
            : storedWebSearch.value ? `${ORG_WEB_SEARCH_META[storedWebSearch.value.provider].name} relié` : 'Aucun service relié';
        const p = policySummary.value;
        if (!p) return `${via}.`;
        if (p.mode === 'none') return `${via} ; personne ne peut laisser l'agent chercher sur internet.`;
        const who = p.mode === 'all' ? 'tout le monde peut' : `${fmt(p.memberCount)} personne${p.memberCount > 1 ? 's peuvent' : ' peut'}`;
        return `${via} ; ${who} laisser l'agent chercher sur internet, ${fmt(p.enabledCount)} le ${p.enabledCount > 1 ? 'font' : 'fait'}.`;
    }
    const x = privateSummary.value;
    if (!x) return PART_HEADERS['member-keys'].desc;
    if (!x.count) return 'Aucun membre n’a branché sa propre IA.';
    const n = `${x.more ? 'Plus de ' : ''}${fmt(x.count)}`;
    return `${n} IA branchée${x.count > 1 ? 's' : ''} par des membres avec leur propre clé ou serveur${x.blocked ? ` ; ${fmt(x.blocked)} bloquée${x.blocked > 1 ? 's' : ''}` : ''}.`;
});
/** La règle de la page (Accès web, Fournisseurs IA privés), lue par AISecuritySettings : sert à la phrase d'en-tête. */
const policySummary = ref<PolicySummary | null>(null);
/** Les fournisseurs privés listés sans filtre (PersonalProvidersAdmin), pour la phrase d'en-tête. */
const privateSummary = ref<{ count: number; more: boolean; blocked: number } | null>(null);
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
/* Types permis : deux colonnes d'interrupteurs dans une seule liste, sans boîte par type. */
.kinds { display: grid; grid-template-columns: minmax(0, 1fr); }
.kinds > * + * { border-top: 0; }
.kind { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.75rem; min-height: 3.25rem; padding: 0.5rem 1.25rem; border-top: 1px solid var(--border-color); }
.kind:first-child { border-top: 0; }
@media (min-width: 640px) {
    .kinds { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kind:nth-child(2) { border-top: 0; }
    .kind:nth-child(even) { border-left: 1px solid var(--border-color); }
}
</style>
