<template>
    <div class="flex flex-col h-full w-full overflow-clip bg-(--bg3) text-(--text)">
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="mx-auto max-w-5xl space-y-6">
                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Transcription</h1>
                    <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                </div>

                <SettingsSection data-setting="ai-transcription-default" title="Par défaut" desc="Le moteur utilisé tant qu'un membre n'a rien choisi.">
                    <div class="set-list">
                        <div class="set-row">
                            <SelectMenu v-model="defaultChoice" :options="defaultOptions" prefix="Moteur" aria-label="Moteur de transcription par défaut" />
                            <label class="flex items-center gap-3 text-[13px] text-(--text2)">
                                <span id="stt-member-choice">Chaque membre peut choisir le sien</span>
                                <ToggleSwitch v-model="allowMemberChoice" aria-labelledby="stt-member-choice" />
                            </label>
                        </div>
                    </div>
                </SettingsSection>

                <SettingsSection data-setting="ai-transcription-providers" title="Moteurs permis" desc="Chaque personne transcrit sa propre voix pendant un appel ; pour un vocal, c'est la personne qui l'écoute.">
                    <div class="set-list">
                        <div v-for="meta in ordered" :key="meta.id" class="stt-row" :data-setting="`ai-transcription-${meta.id}`">
                            <div class="flex items-center gap-3">
                                <i class="bi text-(--text2) w-5 text-center" :class="meta.icon" aria-hidden="true" />
                                <div class="min-w-0 flex-1">
                                    <p :id="`stt-${meta.id}`" class="text-sm font-medium text-(--text)">
                                        {{ meta.name }}
                                        <span class="ml-1.5 text-[11px] font-normal text-(--text2)">{{ LOCATION_LABEL[meta.location] }}{{ meta.origin ? ` · ${meta.origin}` : '' }}</span>
                                        <span v-if="meta.outsideEu" class="ml-1.5 text-[11px] font-normal text-amber-500">· hors UE</span>
                                    </p>
                                    <p class="text-xs text-(--text2)">{{ meta.desc }}</p>
                                </div>
                                <ToggleSwitch :model-value="forms[meta.id].enabled" :aria-labelledby="`stt-${meta.id}`" @update:model-value="v => toggle(meta, v)" />
                            </div>

                            <div v-if="forms[meta.id].enabled" class="mt-4 ml-8 space-y-4">
                                <!-- Local : modèles du catalogue (épinglés), cochés ; « Automatique » par défaut. -->
                                <template v-if="meta.id === 'local'">
                                    <fieldset class="space-y-1.5">
                                        <legend class="text-xs font-medium text-(--text2) mb-1">Modèles que les membres peuvent choisir</legend>
                                        <label v-for="m in LOCAL_MODELS" :key="m.id" class="flex items-start gap-2.5 text-sm text-(--text)">
                                            <input type="checkbox" class="mt-1" :checked="localAllowed(m.id)" @change="toggleLocal(m.id)" />
                                            <span>
                                                {{ m.name }} <span class="text-[11px] text-(--text2)">{{ sizes(m.id) }}</span>
                                                <span class="block text-xs text-(--text2)">{{ m.desc }}</span>
                                            </span>
                                        </label>
                                    </fieldset>
                                    <SelectMenu v-model="forms.local.modelId" :options="localDefaultOptions" prefix="Par défaut" aria-label="Modèle local par défaut" />
                                </template>

                                <label v-if="meta.id === 'custom'" class="block space-y-1">
                                    <span class="text-xs font-medium text-(--text2)">Adresse du serveur (compatible OpenAI)</span>
                                    <input v-model.trim="forms.custom.endpointUrl" class="stt-field" placeholder="https://transcription.mon-org.fr/v1" spellcheck="false" />
                                    <span class="block text-[11px] text-(--text2)">HTTPS, ou http://localhost. Le navigateur de chaque membre l'appelle : autorisez l'origine de Synco (CORS).</span>
                                </label>
                                <label v-if="meta.id === 'gateway'" class="block space-y-1">
                                    <span class="text-xs font-medium text-(--text2)">Adresse de la passerelle</span>
                                    <input v-model.trim="forms.gateway.gatewayUrl" class="stt-field" placeholder="https://passerelle.mon-org.fr" spellcheck="false" />
                                </label>

                                <!-- Modèles d'un moteur distant : liste libre, un défaut. -->
                                <div v-if="meta.id !== 'local'" class="space-y-2">
                                    <p class="text-xs font-medium text-(--text2)">Modèles</p>
                                    <div class="flex flex-wrap gap-1.5">
                                        <span v-for="m in forms[meta.id].models" :key="m" class="stt-chip" :class="{ 'stt-chip-on': forms[meta.id].modelId === m }">
                                            <button type="button" class="cursor-pointer" :title="forms[meta.id].modelId === m ? 'Modèle par défaut' : 'Choisir par défaut'" @click="forms[meta.id].modelId = m">
                                                <i v-if="forms[meta.id].modelId === m" class="bi bi-star-fill mr-1 text-[10px]" />{{ m }}
                                            </button>
                                            <button type="button" class="cursor-pointer text-(--text2) hover:text-red-500" :aria-label="`Retirer ${m}`" @click="removeModel(meta.id, m)"><i class="bi bi-x" /></button>
                                        </span>
                                        <button v-for="m in suggested(meta)" :key="`s-${m}`" type="button" class="stt-chip stt-chip-add" @click="addModel(meta.id, m)">
                                            <i class="bi bi-plus" />{{ m }}
                                        </button>
                                    </div>
                                    <form class="flex gap-2" @submit.prevent="addModel(meta.id, newModel[meta.id] ?? '')">
                                        <input v-model.trim="newModel[meta.id]" class="stt-field max-w-xs" placeholder="Identifiant du modèle" spellcheck="false" :aria-label="`Ajouter un modèle à ${meta.name}`" />
                                        <button type="submit" class="set-btn" :disabled="!newModel[meta.id]">Ajouter</button>
                                    </form>
                                </div>

                                <!-- Cloud : clé, test, accord de l'admin. -->
                                <template v-if="meta.needsKey && meta.keyPage">
                                    <StoredKeyRow v-if="forms[meta.id].hasApiKey && !replacing[meta.id]" :name="meta.name" :removed="forms[meta.id].removeKey"
                                        @replace="replacing[meta.id] = true" @remove="forms[meta.id].removeKey = true" @keep="forms[meta.id].removeKey = false" />
                                    <ProviderKeyConnect v-else v-model="forms[meta.id].apiKey" :org-id="orgId" :page="meta.keyPage" :stored-key="forms[meta.id].hasApiKey"
                                        :tester="(k: string) => testKey(meta.id, k)" placeholder="Collez votre clé" />
                                    <p v-if="meta.outsideEu" class="flex items-start gap-1.5 text-xs text-amber-500">
                                        <i class="bi bi-exclamation-triangle-fill mt-px" aria-hidden="true" />{{ OUTSIDE_EU_WARNING }}
                                    </p>
                                    <label class="flex items-start gap-2.5 text-[13px] text-(--text)">
                                        <input v-model="forms[meta.id].acceptedCloud" type="checkbox" class="mt-0.5" />
                                        <span>J'accepte que la voix des membres qui choisissent ce moteur soit envoyée à {{ meta.name }}, par le serveur de Synco, hors du chiffrement de bout en bout. Synco n'en garde rien.</span>
                                    </label>
                                </template>

                                <div class="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-(--text)">
                                    <label class="flex items-center gap-2"><input v-model="forms[meta.id].calls" type="checkbox" />Appels</label>
                                    <label class="flex items-center gap-2" :title="isCloud(meta.id) ? 'La personne qui écoute enverrait la voix de quelqu\'un d\'autre au fournisseur.' : undefined">
                                        <input v-model="forms[meta.id].voiceNotes" type="checkbox" />Messages vocaux
                                        <i v-if="isCloud(meta.id) && forms[meta.id].voiceNotes" class="bi bi-exclamation-triangle text-amber-500" aria-label="Voix d'un tiers envoyée au cloud" />
                                    </label>
                                </div>
                            </div>
                        </div>
                    </div>
                </SettingsSection>

                <SettingsSection data-setting="ai-transcription-cloud" title="Qui peut transcrire dans le cloud" desc="Seulement avec un fournisseur cloud activé ci-dessus ; chaque appel demande encore l'accord de la personne.">
                    <AISecuritySettings ref="cloudPolicy" :features="['cloud_transcription']" embedded shared-save
                        @loaded="ps => policySummary = ps[0] ?? null" @dirty="(d, m) => { policyDirty = d; policyMessage = m; }" />
                    <p v-if="usage && anyCloud" class="mt-3 text-[13px] text-(--text2)">
                        Cette heure : {{ minutes(usage.seconds) }} d'audio envoyées, sur {{ minutes(usage.limit) }} permises pour l'organisation.
                    </p>
                </SettingsSection>
            </div>
        </main>

        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :message="policyDirty ? policyMessage : null" :attention="unsaved.attention.value" @close="resetChanges" @save="save" />
    </div>
</template>

<script lang="ts" setup>
/**
 * Moteurs de transcription de l'org (TRANSCRIPTION_PROVIDERS_FEATURE.md §8) : `aiConfig.transcription`, enregistré avec
 * le reste d'`aiConfig` (renvoyé tel quel : l'API garde les clés absentes), et la règle `cloud_transcription`.
 */
import { computed, onMounted, reactive, ref, watch } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import SettingsSection from './components/SettingsSection.vue';
import StoredKeyRow from './components/StoredKeyRow.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import { openedOrg, organizations } from '@/assets/var';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import type { PolicySummary } from '@/services/aiFeaturePolicies';
import { LOCAL_STT_MODELS, LOCAL_STT_MODEL_IDS, downloadBytes, type LocalSttModelId } from '@/services/transcription/localModels';
import {
    OUTSIDE_EU_WARNING, STT_PROVIDERS, STT_PROVIDER_IDS, defaultUses, isSttCloudProvider, readSttConfig, type SttProviderId, type SttProviderMeta,
} from '@/services/transcription/sttProviders';
import { fetchSttUsage, formOf, sttPayload, testSttKey, validateSttForms, type SttProviderForm, type SttUsage } from '@/services/transcription/sttAdmin';
import type { EngineLocation } from '@/services/transcription/speechEngine';

const toast = useToast();
const LOCATION_LABEL: Record<EngineLocation, string> = { device: 'sur l\'appareil', org: 'serveur de l\'organisation', cloud: 'cloud' };
const LOCAL_MODELS = LOCAL_STT_MODEL_IDS.map(id => LOCAL_STT_MODELS[id]);
const ordered = STT_PROVIDER_IDS.map(id => STT_PROVIDERS[id]);
const NAMES = Object.fromEntries(STT_PROVIDER_IDS.map(id => [id, STT_PROVIDERS[id].name])) as Record<SttProviderId, string>;

const orgId = computed(() => openedOrg.value?.id ?? '');
const stored = computed(() => readSttConfig(openedOrg.value?.activeModules?.aiConfig));
const buildForms = () => Object.fromEntries(STT_PROVIDER_IDS.map(id => [id, formOf(id, stored.value.providers[id], defaultUses(id))])) as Record<SttProviderId, SttProviderForm>;

const forms = reactive<Record<SttProviderId, SttProviderForm>>(buildForms());
const defaultProvider = ref<SttProviderId>(stored.value.defaultProvider);
const allowMemberChoice = ref(stored.value.allowMemberChoice);
const replacing = reactive<Partial<Record<SttProviderId, boolean>>>({});
const newModel = reactive<Partial<Record<SttProviderId, string>>>({});
const saving = ref(false);

const isCloud = (id: SttProviderId) => isSttCloudProvider(id);
const enabled = computed(() => STT_PROVIDER_IDS.filter(id => forms[id].enabled));
const anyCloud = computed(() => enabled.value.some(isSttCloudProvider));
const effectiveDefault = computed<SttProviderId>(() => (forms[defaultProvider.value].enabled ? defaultProvider.value : enabled.value[0] ?? 'local'));
const defaultChoice = computed<SttProviderId>({ get: () => effectiveDefault.value, set: (id) => { defaultProvider.value = id; } });
const defaultOptions = computed(() => enabled.value.map(id => ({ value: id, label: NAMES[id] })));

const toggle = (meta: SttProviderMeta, on: boolean) => {
    const f = forms[meta.id];
    f.enabled = on;
    if (on && meta.id !== 'local' && !f.models.length && meta.defaultModel) {
        f.models = [meta.defaultModel];
        f.modelId = meta.defaultModel;
    }
};

// --- Local : liste vide = tous les modèles du catalogue ----------------------------------------------------------------
const localAllowed = (id: LocalSttModelId) => !forms.local.models.length || forms.local.models.includes(id);
const toggleLocal = (id: LocalSttModelId) => {
    const current = forms.local.models.length ? [...forms.local.models] : [...LOCAL_STT_MODEL_IDS];
    const next = current.includes(id) ? current.filter(m => m !== id) : [...current, id];
    if (!next.length) { toast.show('Gardez au moins un modèle local.', 'error'); return; }
    forms.local.models = next.length === LOCAL_STT_MODEL_IDS.length ? [] : LOCAL_STT_MODEL_IDS.filter(m => next.includes(m));
    if (forms.local.modelId !== 'auto' && !localAllowed(forms.local.modelId as LocalSttModelId)) forms.local.modelId = 'auto';
};
const localDefaultOptions = computed(() => [
    { value: 'auto', label: 'Automatique (selon l\'appareil)' },
    ...LOCAL_MODELS.filter(m => localAllowed(m.id)).map(m => ({ value: m.id, label: m.name })),
]);
const mb = (b: number | null) => (b === null ? null : `${Math.round(b / 1e6)} Mo`);
const sizes = (id: LocalSttModelId) => {
    const gpu = mb(downloadBytes(id, 'webgpu'));
    const cpu = mb(downloadBytes(id, 'wasm'));
    return [gpu && `${gpu} (carte graphique)`, cpu ? `${cpu} (sans)` : 'carte graphique requise'].filter(Boolean).join(' · ');
};

// --- Modèles des moteurs distants ---------------------------------------------------------------------------------------
const addModel = (id: SttProviderId, raw: string) => {
    const m = raw.trim();
    if (!m || /\s/.test(m) || m.length > 200) return;
    const f = forms[id];
    if (!f.models.includes(m)) f.models.push(m);
    if (!f.modelId) f.modelId = m;
    newModel[id] = '';
};
const removeModel = (id: SttProviderId, m: string) => {
    const f = forms[id];
    f.models = f.models.filter(x => x !== m);
    if (f.modelId === m) f.modelId = f.models[0] ?? '';
};
const suggested = (meta: SttProviderMeta) => (meta.recommendedModels ?? []).filter(m => !forms[meta.id].models.includes(m));

const testKey = (id: SttProviderId, key: string) => testSttKey(runtimeDeps().api, orgId.value, id, key || undefined, forms[id].modelId || undefined);

// --- Règle cloud et consommation ---------------------------------------------------------------------------------------
type PolicyHandle = { saveAll: () => Promise<boolean>; cancel: () => void };
const cloudPolicy = ref<PolicyHandle | null>(null);
const policySummary = ref<PolicySummary | null>(null);
const policyDirty = ref(false);
const policyMessage = ref<string | null>(null);
const usage = ref<SttUsage | null>(null);
const minutes = (s: number) => `${Math.round(s / 60).toLocaleString('fr-FR')} min`;
const loadUsage = async () => { if (orgId.value) usage.value = await fetchSttUsage(runtimeDeps().api, orgId.value); };
onMounted(loadUsage);

const headline = computed(() => {
    const where = enabled.value.map(id => NAMES[id]).join(', ');
    const cloud = anyCloud.value
        ? (policySummary.value?.mode === 'none' ? ' ; personne ne peut encore transcrire dans le cloud' : '')
        : ' ; aucun audio ne quitte les appareils ou vos serveurs';
    return `Moteurs permis : ${where}. ${NAMES[effectiveDefault.value]} par défaut${cloud}.`;
});

// --- Modifications et enregistrement -----------------------------------------------------------------------------------
const snapshot = () => JSON.stringify(sttPayload(forms, effectiveDefault.value, allowMemberChoice.value));
const initialSnapshot = ref(snapshot());
const configDirty = computed(() => snapshot() !== initialSnapshot.value);
const hasChanges = computed(() => configDirty.value || policyDirty.value);

const resetConfig = () => {
    Object.assign(forms, buildForms());
    defaultProvider.value = stored.value.defaultProvider;
    allowMemberChoice.value = stored.value.allowMemberChoice;
    for (const k of Object.keys(replacing)) delete replacing[k as SttProviderId];
    initialSnapshot.value = snapshot();
};
const resetChanges = () => { cloudPolicy.value?.cancel(); resetConfig(); };

const saveConfig = async (): Promise<boolean> => {
    const problem = validateSttForms(forms, NAMES, stored.value);
    if (problem) { toast.show(problem, 'error'); return false; }
    const org = openedOrg.value;
    if (!org) return false;
    saving.value = true;
    try {
        // `aiConfig` renvoyé tel qu'enregistré (sans clé) : l'API garde les clés et réglages absents de la requête.
        const aiConfig = { ...(org.activeModules?.aiConfig ?? {}), transcription: sttPayload(forms, effectiveDefault.value, allowMemberChoice.value) };
        const activeModules = { ...(org.activeModules || {}), aiConfig };
        const res = await sfetch(`/api/orgs/${org.id}`, { method: 'PATCH', body: JSON.stringify({ activeModules }) }).then(r => r.json());
        if (res.error) { toast.show(res.error, 'error'); return false; }
        const saved = res.activeModules || activeModules;
        org.activeModules = saved;
        const listed = organizations.value.find(o => o.id === org.id);
        if (listed) listed.activeModules = saved;
        resetConfig();
        return true;
    } catch {
        toast.show("L'enregistrement a échoué. Réessayez.", 'error');
        return false;
    } finally {
        saving.value = false;
    }
};

const save = async () => {
    if (configDirty.value && !(await saveConfig())) return;
    if (policyDirty.value) {
        saving.value = true;
        const ok = await cloudPolicy.value?.saveAll();
        saving.value = false;
        if (!ok) return;
    }
    toast.show('Réglages enregistrés.', 'success');
    void loadUsage();
};

watch(orgId, () => { resetChanges(); void loadUsage(); });
const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
@reference "@/style.css";

.stt-row { @apply px-5 py-4 border-t border-(--border-color); }
.stt-row:first-child { @apply border-t-0; }
.stt-field { @apply w-full bg-(--bg) border border-(--border-color) rounded-lg px-3 py-2 text-sm text-(--text) outline-none focus:border-(--primary); }
.stt-chip { @apply inline-flex items-center gap-1 rounded-full border border-(--border-color) bg-(--bg) px-2.5 py-1 text-xs text-(--text); }
.stt-chip-on { @apply border-(--primary) text-(--primary); }
.stt-chip-add { @apply border-dashed text-(--text2) hover:text-(--text) cursor-pointer; }
</style>
