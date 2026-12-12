<template>
    <div class="space-y-10">

        <section class="space-y-4">
            <div class="flex items-start justify-between gap-4 flex-wrap">
                <div class="min-w-0">
                    <h3 class="text-lg font-black text-(--text)">Mes fournisseurs</h3>
                    <p class="text-xs text-(--text2) leading-relaxed mt-1 max-w-xl">
                        Ajoutez votre propre clé ou votre propre serveur IA ; vous le choisirez ensuite comme n'importe quel fournisseur de l'assistant.
                        Votre clé est chiffrée et n'est jamais montrée aux administrateurs.
                    </p>
                </div>
                <button v-if="allowed" type="button" class="primary px-5 py-2.5 rounded-xl text-sm font-medium shrink-0"
                    :disabled="atLimit || !kinds.length" @click="openForm">
                    <i class="bi bi-plus-lg mr-1.5"></i>Ajouter
                </button>
            </div>

            <div v-if="allowed && connectKinds.length && !loading && !loadError" class="flex flex-wrap gap-2" aria-label="Connexion guidée par clé">
                <a v-for="k in connectKinds" :key="k" :href="atLimit ? undefined : PROVIDER_KEY_PAGES[k].url" target="_blank" rel="noopener noreferrer"
                    class="connect" :class="atLimit ? 'pointer-events-none opacity-50' : ''" :aria-disabled="atLimit" @click="connect(k)">
                    <i class="bi" :class="PERSONAL_KIND_META[k].icon"></i>Connecter {{ PROVIDER_KEY_PAGES[k].label }}
                    <i class="bi bi-box-arrow-up-right text-[11px] opacity-70"></i>
                    <span class="sr-only"> (ouvre la page de création de clé dans un nouvel onglet)</span>
                </a>
            </div>

            <div v-if="loadError" class="card flex items-center gap-3" role="alert">
                <i class="bi bi-wifi-off text-xl text-(--text2)"></i>
                <p class="flex-1 text-sm">Vos fournisseurs n'ont pas pu être chargés.</p>
                <button class="default px-4 py-2 rounded-xl text-sm" @click="load">Réessayer</button>
            </div>

            <div v-else-if="loading" class="space-y-3" aria-busy="true">
                <div v-for="n in 2" :key="n" class="h-20 rounded-2xl bg-(--bg2) animate-pulse"></div>
            </div>

            <template v-else>
                <div v-if="!allowed" class="rounded-3xl border border-orange-500/30 bg-orange-500/5 p-6 flex flex-col sm:flex-row items-start gap-4">
                    <div class="w-12 h-12 rounded-2xl bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0">
                        <i class="bi bi-shield-lock-fill text-2xl"></i>
                    </div>
                    <div class="space-y-1 min-w-0">
                        <h4 class="font-black text-(--text)">Fournisseurs privés désactivés</h4>
                        <p class="text-sm text-(--text2) leading-relaxed">Votre organisation n'autorise pas, pour l'instant, les fournisseurs IA privés. Vous utilisez ceux que vos administrateurs ont activés ; demandez-leur si vous en avez besoin d'un autre.</p>
                    </div>
                </div>

                <div v-else-if="!providers.length" class="rounded-3xl border border-dashed border-(--border-color) bg-(--bg2) p-6 sm:p-8 flex flex-col items-start gap-5">
                    <div class="w-14 h-14 rounded-2xl bg-(--primary)/10 text-(--primary) flex items-center justify-center">
                        <i class="bi bi-key text-3xl"></i>
                    </div>
                    <div class="space-y-1.5 max-w-lg">
                        <h4 class="text-base font-black text-(--text)">Aucun fournisseur privé</h4>
                        <p class="text-sm text-(--text2) leading-relaxed">Branchez votre compte Claude, OpenAI, Mistral, Gemini ou un serveur que vous contrôlez : il apparaîtra ensuite dans le choix du fournisseur de l'assistant, pour vous seul.</p>
                    </div>
                    <div class="flex flex-wrap gap-2" aria-label="Types autorisés">
                        <span v-for="k in kinds" :key="k" class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-(--bg) border border-(--border-color) text-xs text-(--text2)">
                            <i class="bi" :class="PERSONAL_KIND_META[k].icon"></i>{{ PERSONAL_KIND_META[k].name }}
                        </span>
                    </div>
                </div>

                <ul v-if="allowed && providers.length" class="space-y-3">
                    <li v-for="p in providers" :key="p.id" class="rounded-2xl border bg-(--bg2) p-4 sm:p-5 flex flex-wrap items-start gap-x-4 gap-y-3"
                        :class="p.state === 'active' ? 'border-(--border-color)' : 'border-red-500/30'">
                        <div class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                            :class="p.state === 'active' ? 'bg-(--primary)/10 text-(--primary)' : 'bg-red-500/10 text-red-400'">
                            <i class="bi text-xl" :class="kindMeta(p.kind)?.icon ?? 'bi-cpu'"></i>
                        </div>
                        <div class="flex-1 min-w-0 basis-52 space-y-2">
                            <div class="flex items-center gap-2 flex-wrap">
                                <p class="font-bold text-sm text-(--text) truncate max-w-full">{{ p.label }}</p>
                                <span v-if="p.state !== 'active'" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-red-500/10 text-red-400">Interdit</span>
                                <span v-else-if="kindMeta(p.kind)?.cloud" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-orange-500/10 text-orange-500">Cloud externe</span>
                                <span v-else class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-(--primary)/10 text-(--primary)">Votre serveur</span>
                            </div>
                            <p class="text-xs text-(--text2)">{{ kindMeta(p.kind)?.name ?? p.kind }}<template v-if="p.createdAt"> · ajouté le {{ formatDate(p.createdAt) }}</template></p>
                            <div v-if="p.config" class="flex flex-wrap gap-1.5">
                                <span class="tier"><i class="bi bi-cpu"></i><b>Par défaut</b><code>{{ p.config.modelId }}</code></span>
                                <span v-if="(p.config.models?.length ?? 1) > 1" class="tier"><i class="bi bi-collection"></i><b>{{ p.config.models!.length }} modèles</b></span>
                                <span v-if="p.config.lightModelId" class="tier"><i class="bi bi-lightning-charge"></i><b>Économique</b><code>{{ p.config.lightModelId }}</code></span>
                                <span v-if="p.config.strongModelId" class="tier"><i class="bi bi-stars"></i><b>Puissant</b><code>{{ p.config.strongModelId }}</code></span>
                            </div>
                            <p v-if="p.state !== 'active'" class="text-xs text-red-400 leading-relaxed" role="status">
                                <i class="bi bi-slash-circle mr-1"></i>Fournisseur interdit par l'administrateur de votre organisation. Vous pouvez le supprimer.
                            </p>
                            <p v-else-if="kindMeta(p.kind)?.needsKey && !p.hasApiKey" class="text-xs text-amber-500 leading-relaxed"><i class="bi bi-exclamation-circle mr-1"></i>Aucune clé enregistrée : utilisez « Modifier » pour la ressaisir.</p>
                        </div>
                        <div class="flex items-center gap-1 shrink-0 ml-auto">
                            <button v-if="p.state === 'active' && p.config" type="button" class="act text-(--text2) hover:text-(--text)" @click="openEdit(p)">
                                <i class="bi bi-pencil"></i> Modifier
                            </button>
                            <button type="button" class="act text-red-400 hover:text-red-300" @click="toRemove = p">
                                <i class="bi bi-trash"></i> Supprimer
                            </button>
                        </div>
                    </li>
                </ul>
                <p v-if="allowed && atLimit" class="text-xs text-(--text2)">Vous avez atteint le maximum de {{ MAX_PER_MEMBER }} fournisseurs privés.</p>
            </template>
        </section>

        <section class="space-y-4">
            <div>
                <h3 class="text-lg font-black text-(--text)">Fournisseurs autorisés pour les sous-tâches</h3>
                <p class="text-xs text-(--text2) leading-relaxed mt-1 max-w-xl">
                    Quand vous choisissez « Toujours autoriser » sur une demande de Synco AI, l'accord apparaît ici. Il ne vaut que pour ce fournisseur et ce modèle ;
                    le retirer le fait redemander.
                </p>
            </div>
            <div v-if="grantsError" class="card flex items-center gap-3" role="alert">
                <p class="flex-1 text-sm">Les accords n'ont pas pu être chargés.</p>
                <button class="default px-4 py-2 rounded-xl text-sm" @click="loadGrants">Réessayer</button>
            </div>
            <div v-else-if="!grants.length" class="rounded-2xl border border-dashed border-(--border-color) bg-(--bg2) px-5 py-4 flex items-start gap-3">
                <i class="bi bi-hand-thumbs-up text-xl text-(--text2)"></i>
                <p class="text-sm text-(--text2) leading-relaxed">Aucun accord « toujours ». Synco AI vous demandera avant d'envoyer une sous-tâche chez un autre fournisseur.</p>
            </div>
            <ul v-else class="space-y-2">
                <li v-for="g in grants" :key="g.id" class="rounded-2xl border border-(--border-color) bg-(--bg2) px-4 py-3 flex items-center gap-3">
                    <div class="w-9 h-9 rounded-lg bg-orange-500/10 text-orange-500 flex items-center justify-center shrink-0"><i class="bi" :class="grantIcon(g.provider)"></i></div>
                    <div class="flex-1 min-w-0">
                        <p class="text-sm truncate"><span class="font-semibold">{{ grantName(g.provider) }}</span> <span class="text-(--text2)">/</span> <span class="font-mono text-xs">{{ g.modelId }}</span></p>
                        <p v-if="g.createdAt" class="text-[11px] text-(--text2)">Autorisé le {{ formatDate(g.createdAt) }}</p>
                    </div>
                    <button type="button" class="act text-red-400 hover:text-red-300 shrink-0" @click="grantToRevoke = g">
                        <i class="bi bi-x-circle"></i> Retirer
                    </button>
                </li>
            </ul>
        </section>

        <Popup :is-open="formOpen" @close="closeForm">
            <template #title>{{ editingId ? 'Modifier le fournisseur' : 'Ajouter un fournisseur' }}</template>
            <form class="space-y-4" @submit.prevent="submit">
                <label class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">Type</span>
                    <select v-model="form.kind" class="field" :disabled="!!editingId" @change="onKindChange">
                        <option v-for="k in kinds" :key="k" :value="k">{{ PERSONAL_KIND_META[k].name }}</option>
                    </select>
                    <span class="block text-[11px] text-(--text2)">{{ meta.desc }}</span>
                </label>

                <label class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">Nom</span>
                    <input v-model="form.label" type="text" maxlength="60" class="field" placeholder="Mon compte OpenAI" />
                </label>

                <label v-if="meta.urlField" class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">{{ meta.urlField === 'gatewayUrl' ? 'Adresse de la passerelle' : "Adresse du serveur" }}</span>
                    <input v-model="form.url" type="text" autocomplete="off" class="field" :placeholder="meta.urlField === 'gatewayUrl' ? 'https://ia-gateway.exemple.fr' : 'https://mon-serveur.local:11434/v1'" />
                </label>

                <div class="block space-y-1.5">
                    <div class="flex items-center justify-between gap-3 flex-wrap">
                        <label class="text-xs font-semibold text-(--text)" for="personal-model-field">Modèles</label>
                        <button v-if="connectable" type="button" class="text-xs font-medium text-(--primary) hover:underline disabled:opacity-50 disabled:no-underline"
                            :disabled="!modelKeySource || providerModels.loading.value" @click="loadModels(true)">
                            <i class="bi bi-arrow-repeat mr-1" :class="providerModels.loading.value ? 'animate-spin inline-block' : ''"></i>
                            {{ providerModels.models.value.length ? 'Actualiser la liste' : `Charger les modèles de ${meta.name}` }}
                        </button>
                    </div>
                    <span class="block text-[11px] text-(--text2)">Vous choisirez parmi ces modèles dans la conversation ; le modèle par défaut sert tant que vous n'en choisissez pas un autre.</span>
                    <ModelListEditor v-model:models="form.models" v-model:default-model="form.modelId" input-id="personal-model-field"
                        :options="modelOptions" :placeholder="meta.defaultModel ? `Ex : ${meta.defaultModel}` : 'Ex : llama3.1:8b'" />
                    <span v-if="connectable && providerModels.error.value" class="block text-[11px] text-red-400">{{ providerModels.error.value }}</span>
                    <span v-else-if="connectable" class="block text-[11px] text-(--text2)">
                        {{ providerModels.models.value.length ? `${providerModels.models.value.length} modèles disponibles avec cette clé.` : modelKeySource ? 'Suggestions par défaut.' : 'Collez votre clé pour charger tous les modèles disponibles.' }}
                        Vous pouvez aussi saisir n'importe quel identifiant.
                    </span>
                </div>

                <details v-if="form.models.length > 1" class="rounded-xl bg-(--bg2) px-4 py-3" :open="!!(form.lightModelId || form.strongModelId)">
                    <summary class="text-xs font-semibold text-(--text) cursor-pointer"><i class="bi bi-sliders mr-2"></i>Modèles économique et puissant (facultatif)</summary>
                    <p class="text-[11px] text-(--text2) leading-relaxed mt-2">Synco choisit automatiquement parmi ces modèles selon la difficulté de chaque sous-tâche ; sans choix, le modèle habituel sert partout.</p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                        <label class="block space-y-1">
                            <span class="text-[11px] font-semibold text-(--text)"><i class="bi bi-lightning-charge mr-1"></i>Économique</span>
                            <select v-model="form.lightModelId" class="field font-mono">
                                <option value="">Identique au modèle choisi</option>
                                <option v-for="m in form.models" :key="m" :value="m">{{ m }}</option>
                            </select>
                        </label>
                        <label class="block space-y-1">
                            <span class="text-[11px] font-semibold text-(--text)"><i class="bi bi-stars mr-1"></i>Puissant</span>
                            <select v-model="form.strongModelId" class="field font-mono">
                                <option value="">Identique au modèle choisi</option>
                                <option v-for="m in form.models" :key="m" :value="m">{{ m }}</option>
                            </select>
                        </label>
                    </div>
                </details>

                <ProviderKeyConnect v-if="connectable" v-model="form.apiKey" :kind="connectable" :org-id="orgId" @tested="ok => ok && loadModels(true)"
                    :placeholder="editingId ? 'Laisser vide pour garder la clé actuelle' : 'Collez votre clé'" />

                <label v-else-if="meta.cloud || meta.id === 'custom'" class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">Clé API<template v-if="!meta.needsKey || editingId"> (facultatif)</template></span>
                    <input v-model="form.apiKey" type="password" autocomplete="off" class="field font-mono" :placeholder="editingId ? 'Laisser vide pour garder la clé actuelle' : 'sk-...'" />
                    <span class="block text-[11px] text-(--text2)"><i class="bi bi-lock-fill mr-1"></i>Chiffrée, jamais montrée aux administrateurs.</span>
                </label>

                <div class="bg-orange-500/5 border border-orange-500/20 p-4 rounded-xl space-y-3">
                    <div class="flex items-start gap-3">
                        <i class="bi bi-exclamation-triangle-fill text-orange-500 mt-0.5"></i>
                        <p class="text-xs text-orange-500/90 leading-relaxed">{{ warningText }}</p>
                    </div>
                    <label class="flex items-center gap-3 cursor-pointer pt-3 border-t border-orange-500/10">
                        <input type="checkbox" v-model="form.understood" class="w-4 h-4 rounded accent-orange-500" />
                        <span class="text-xs font-medium text-(--text)">J'ai compris</span>
                    </label>
                </div>

                <p v-if="formError" class="text-xs text-red-400" role="alert">{{ formError }}</p>
            </form>
            <template #footer>
                <button type="button" class="default px-5 py-2.5 rounded-xl text-sm font-medium" @click="closeForm">Annuler</button>
                <button type="button" class="primary px-6 py-2.5 rounded-xl text-sm font-medium" :class="saving ? 'loader' : ''" :disabled="saving || !form.understood" @click="submit">{{ editingId ? 'Enregistrer' : 'Ajouter' }}</button>
            </template>
        </Popup>

        <ConfirmDelete :show="!!toRemove" :itemName="toRemove?.label || ''" itemType="le fournisseur" buttonText="Supprimer"
            message="Le fournisseur et sa clé seront supprimés de Synco. Les conversations déjà faites avec lui restent."
            @confirm="confirmRemove" @cancel="toRemove = null" />
        <ConfirmDelete :show="!!grantToRevoke" :itemName="grantToRevoke ? `${grantName(grantToRevoke.provider)} / ${grantToRevoke.modelId}` : ''" itemType="l'accord" buttonText="Retirer"
            title="Retirer cet accord ?"
            message="Synco AI vous demandera de nouveau avant d'envoyer une sous-tâche chez ce fournisseur avec ce modèle."
            @confirm="confirmRevoke" @cancel="grantToRevoke = null" />
    </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import ProviderKeyConnect from './ProviderKeyConnect.vue';
import ModelListEditor from './ModelListEditor.vue';
import { useProviderModels } from './useProviderModels';
import type { ModelKeySource } from '@/services/aiPersonalProviders';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { setMyPersonalProviders } from '@/services/AIService';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import {
    allowedPersonalKinds, getProviderMeta, isConnectableKind, isProviderId, normalizeAiConfig, PERSONAL_PROVIDER_KINDS, PROVIDER_KEY_PAGES,
    type ConnectableKind, type PersonalProviderKind,
} from '@/services/aiProviders';
import {
    PERSONAL_KIND_META, PersonalProviderApiError, addPersonalProvider, kindMeta, listMyPersonalProviders,
    personalProviderErrorMessage, removePersonalProvider, updatePersonalProvider, type PersonalProvider,
} from '@/services/aiPersonalProviders';
import { listAlwaysGrants, revokeAlwaysGrant, type AlwaysGrant } from '@/services/aiModelGrants';

const MAX_PER_MEMBER = 5;
const toast = useToast();
const api = runtimeDeps().api;
const orgId = computed(() => openedOrg.value?.id ?? '');

const loading = ref(true);
const loadError = ref(false);
const allowed = ref(false);
const providers = ref<PersonalProvider[]>([]);
const grants = ref<AlwaysGrant[]>([]);
const grantsError = ref(false);

const kinds = computed<PersonalProviderKind[]>(() => {
    const ok = allowedPersonalKinds(normalizeAiConfig(openedOrg.value?.activeModules?.aiConfig));
    return PERSONAL_PROVIDER_KINDS.filter(k => ok.includes(k));
});
const atLimit = computed(() => providers.value.length >= MAX_PER_MEMBER);
// « Connecter Claude / Mistral / Gemini » : les types cloud permis par l'admin pour lesquels on sait créer et tester une clé.
const CONNECT_ORDER: ConnectableKind[] = ['anthropic', 'mistral', 'gemini'];
const connectKinds = computed(() => CONNECT_ORDER.filter(k => kinds.value.includes(k)));
const connectable = computed<ConnectableKind | null>(() => (isConnectableKind(form.kind) ? form.kind : null));

const grantName = (provider: string): string => {
    if (isProviderId(provider)) return getProviderMeta(provider).name;
    return kindMeta(provider)?.name ?? provider;
};

const grantIcon = (provider: string): string => (isProviderId(provider) ? getProviderMeta(provider).icon : kindMeta(provider)?.icon) ?? 'bi-box-arrow-up-right';
const formatDate = (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};

const load = async () => {
    if (!orgId.value) return;
    loading.value = true;
    loadError.value = false;
    try {
        const features = await fetchMyFeatures(api, orgId.value);
        allowed.value = features.find(f => f.feature === 'personal_ai_providers')?.allowed === true;
        providers.value = await listMyPersonalProviders(api, orgId.value);
    } catch {
        loadError.value = true;
    } finally {
        loading.value = false;
    }
};

const loadGrants = async () => {
    if (!orgId.value) return;
    grantsError.value = false;
    try { grants.value = await listAlwaysGrants(api, orgId.value); } catch { grantsError.value = true; }
};

// Le sélecteur de la conversation suit chaque ajout, modification ou suppression faite ici.
watch(providers, (rows) => { if (orgId.value) setMyPersonalProviders(orgId.value, rows); });

onMounted(() => { void load(); void loadGrants(); });
watch(orgId, () => { void load(); void loadGrants(); });

// ---------------------------------------------------------------------------
// Ajout
// ---------------------------------------------------------------------------

const formOpen = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({
    kind: 'openai' as PersonalProviderKind, label: '', modelId: '', models: [] as string[], lightModelId: '', strongModelId: '', url: '', apiKey: '', understood: false,
});
const meta = computed(() => PERSONAL_KIND_META[form.kind]);

const hostOf = (raw: string): string => {
    try { return new URL(raw).host; } catch { return 'l\'adresse saisie'; }
};
const warningText = computed(() => meta.value.cloud
    ? `Vos conversations Synco AI avec ce fournisseur partent chez ${meta.value.name}, sous votre propre compte. Votre organisation n'a pas de contrat avec lui pour ces données. Les administrateurs Synco AI voient que vous l'avez ajouté et peuvent le bloquer.`
    : `Vos conversations Synco AI avec ce serveur partent à l'adresse ${form.url ? hostOf(form.url) : 'que vous allez saisir'}. S'il n'est pas à vous ou à votre organisation, c'est un service tiers. Les administrateurs Synco AI voient que vous l'avez ajouté et peuvent le bloquer.`);

/** Liste de départ d'un nouveau fournisseur : le modèle par défaut du type, s'il en a un. */
const startModels = (k: PersonalProviderKind) => {
    const d = PERSONAL_KIND_META[k].defaultModel ?? '';
    form.modelId = d;
    form.models = d ? [d] : [];
    form.lightModelId = '';
    form.strongModelId = '';
};
const onKindChange = () => { form.apiKey = ''; form.url = ''; if (!editingId.value) startModels(form.kind); };

const editingId = ref('');
const openEdit = (p: PersonalProvider) => {
    const m = kindMeta(p.kind);
    if (!m || !p.config) return;
    Object.assign(form, {
        kind: m.id, label: p.label, modelId: p.config.modelId, models: [...(p.config.models ?? [p.config.modelId])], lightModelId: p.config.lightModelId ?? '', strongModelId: p.config.strongModelId ?? '',
        url: (m.urlField && p.config[m.urlField]) || '', apiKey: '', understood: false,
    });
    editingId.value = p.id;
    formError.value = '';
    formOpen.value = true;
};

const openForm = () => {
    editingId.value = '';
    Object.assign(form, {
        kind: kinds.value[0] ?? 'openai', label: '', modelId: '', models: [], lightModelId: '', strongModelId: '', url: '', apiKey: '', understood: false,
    });
    startModels(form.kind);
    formError.value = '';
    formOpen.value = true;
};
/** Le lien s'ouvre dans un nouvel onglet (navigation native du <a>) ; le formulaire s'ouvre en même temps, prêt à recevoir la clé. */
const connect = (k: ConnectableKind) => {
    if (atLimit.value) return;
    openForm();
    form.kind = k;
    startModels(k);
    form.label = `Mon compte ${PROVIDER_KEY_PAGES[k].label}`;
};
// Un palier qui pointe vers un modèle retiré de la liste retombe sur le modèle choisi.
watch(() => form.models, (models) => {
    if (form.lightModelId && !models.includes(form.lightModelId)) form.lightModelId = '';
    if (form.strongModelId && !models.includes(form.strongModelId)) form.strongModelId = '';
});
const closeForm = () => { formOpen.value = false; form.apiKey = ''; editingId.value = ''; };

// Modèles cloud : lus chez le fournisseur (via synco_api) avec la clé collée, ou la clé enregistrée du fournisseur modifié.
const providerModels = useProviderModels();
const editedHasKey = computed(() => !!editingId.value && providers.value.some(p => p.id === editingId.value && p.hasApiKey));
const modelKeySource = computed<ModelKeySource | null>(() => {
    if (!connectable.value) return null;
    if (form.apiKey.trim().length >= 8) return { apiKey: form.apiKey.trim() };
    if (editedHasKey.value) return { providerId: editingId.value };
    return null;
});
const loadModels = (force = false) => {
    const source = modelKeySource.value;
    if (!connectable.value || !orgId.value || !source) return;
    void providerModels.load(orgId.value, form.kind, meta.value.name, source, force);
};
const modelOptions = computed(() => (providerModels.models.value.length ? providerModels.models.value : (isProviderId(form.kind) ? getProviderMeta(form.kind).recommendedModels : undefined) ?? []));
// Changer de type ou de fournisseur efface la liste ; un fournisseur déjà enregistré charge la sienne (cache de session).
watch(() => [formOpen.value, form.kind, editingId.value] as const, ([open]) => {
    providerModels.reset();
    if (open && editedHasKey.value) loadModels();
});

const submit = async () => {
    if (saving.value || !form.understood) return;
    const m = meta.value;
    if (!form.label.trim()) return void (formError.value = 'Donnez un nom à ce fournisseur.');
    if (!form.models.length || !form.modelId.trim()) return void (formError.value = 'Ajoutez au moins un modèle.');
    if (m.urlField && !form.url.trim()) return void (formError.value = "Indiquez l'adresse.");
    if (m.needsKey && !form.apiKey && !editingId.value) return void (formError.value = 'Saisissez votre clé API.');
    saving.value = true;
    formError.value = '';
    try {
        if (editingId.value) {
            await updatePersonalProvider(api, orgId.value, editingId.value, {
                label: form.label,
                config: {
                    modelId: form.modelId.trim(),
                    models: form.models,
                    ...(form.lightModelId.trim() && { lightModelId: form.lightModelId.trim() }),
                    ...(form.strongModelId.trim() && { strongModelId: form.strongModelId.trim() }),
                    ...(m.urlField && { [m.urlField]: form.url.trim() }),
                },
                apiKey: form.apiKey,
            });
            closeForm();
            toast.show('Fournisseur modifié.', 'success');
            await load();
            return;
        }
        await addPersonalProvider(api, orgId.value, {
            kind: form.kind,
            label: form.label,
            config: {
                modelId: form.modelId.trim(),
                models: form.models,
                ...(form.lightModelId.trim() && { lightModelId: form.lightModelId.trim() }),
                ...(form.strongModelId.trim() && { strongModelId: form.strongModelId.trim() }),
                ...(m.urlField && { [m.urlField]: form.url.trim() }),
            },
            apiKey: m.cloud || m.id === 'custom' ? form.apiKey || null : null,
        });
        closeForm();
        toast.show('Fournisseur ajouté.', 'success');
        await load();
    } catch (e) {
        formError.value = personalProviderErrorMessage(e instanceof PersonalProviderApiError ? e.code : '');
    } finally {
        saving.value = false;
    }
};

// ---------------------------------------------------------------------------
// Suppression, révocation
// ---------------------------------------------------------------------------

const toRemove = ref<PersonalProvider | null>(null);
const confirmRemove = async () => {
    const p = toRemove.value;
    toRemove.value = null;
    if (!p) return;
    try {
        await removePersonalProvider(api, orgId.value, p.id);
        providers.value = providers.value.filter(x => x.id !== p.id);
    } catch (e) {
        toast.show(personalProviderErrorMessage(e instanceof PersonalProviderApiError ? e.code : ''), 'error');
    }
};

const grantToRevoke = ref<AlwaysGrant | null>(null);
const confirmRevoke = async () => {
    const g = grantToRevoke.value;
    grantToRevoke.value = null;
    if (!g) return;
    try {
        await revokeAlwaysGrant(api, orgId.value, g.id);
        grants.value = grants.value.filter(x => x.id !== g.id);
    } catch {
        toast.show("L'accord n'a pas pu être retiré.", 'error');
    }
};
</script>

<style scoped>
.field {
    width: 100%;
    background: var(--bg);
    border: 1px solid var(--border-color);
    padding: 0.75rem 1rem;
    font-size: 0.875rem;
    border-radius: 0.75rem;
    color: var(--text);
}
.connect { display: inline-flex; align-items: center; gap: 0.5rem; font-size: 0.8125rem; font-weight: 600; padding: 0.6rem 1rem; border-radius: 0.875rem; color: var(--text); background: var(--bg2); border: 1px solid var(--border-color); transition: border-color .15s, background-color .15s; }
.connect:hover { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 8%, var(--bg2)); }
.connect:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.act { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.75rem; padding: 0.375rem 0.625rem; border-radius: 0.625rem; transition: background-color .15s; }
.act:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
.tier { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 11px; padding: 0.2rem 0.6rem; border-radius: 9999px; background: var(--bg); border: 1px solid var(--border-color); color: var(--text2); max-width: 100%; }
.tier b { font-weight: 600; color: var(--text); }
.tier code { font-family: ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
</style>
