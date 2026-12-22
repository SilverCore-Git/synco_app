<template>
    <div>

        <div>
            <h1 class="text-2xl font-bold text-(--text)">Runtime</h1>
            <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
        </div>

        <div v-if="loadFailed" class="mt-6 set-panel flex items-center gap-4">
            <i class="bi bi-wifi-off text-lg text-(--text2)" />
            <p class="flex-1 text-sm text-(--text)">Le registre du runtime n'a pas pu être lu.</p>
            <button type="button" class="set-btn" @click="load">Réessayer</button>
        </div>
        <div v-else-if="!view" class="mt-6 h-40 rounded-2xl bg-(--bg2)" :class="{ 'animate-pulse': animationsEnabled }" aria-busy="true" />

        <template v-else>

            <!-- Ce qui demande d'agir, en tête. -->
            <div v-if="view.problem" class="mt-6 px-5 py-4 rounded-2xl border flex items-start gap-3" :class="view.problem.severity === 'alert' ? 'bg-red-500/10 border-red-500/40' : 'bg-amber-500/10 border-amber-500/30'" role="alert">
                <i class="bi bi-shield-exclamation text-lg shrink-0" :class="view.problem.severity === 'alert' ? 'text-red-500' : 'text-amber-500'" />
                <div class="min-w-0 space-y-1">
                    <h2 class="font-semibold text-sm text-(--text)">{{ view.problem.title }}</h2>
                    <p class="text-[13px] text-(--text2) leading-relaxed">{{ view.problem.detail }}</p>
                    <p v-if="view.problem.pinnedFingerprint" class="text-xs text-(--text2)">Épinglée sur cet appareil : <code class="fpr">{{ view.problem.pinnedFingerprint }}</code></p>
                    <p v-if="view.problem.fingerprint" class="text-xs text-(--text2)">Présentée maintenant : <code class="fpr">{{ view.problem.fingerprint }}</code></p>
                </div>
            </div>

            <!-- ============ Serveur ============ -->
            <SettingsSection data-setting="ai-runtime" title="Serveur" desc="Un serveur que vous hébergez. Il poursuit les conversations quand l'app est fermée ; vous n'en voyez jamais le contenu.">
                <div v-if="view.runtime" class="set-list">
                    <div class="set-row">
                        <div class="min-w-0">
                            <p class="flex items-center gap-2 text-sm font-semibold text-(--text)">
                                <span class="truncate">{{ hostOf(view.runtime.url) }}</span>
                                <span class="set-pill" :class="{ 'rt-off': !view.runtime.online }">{{ view.runtime.online ? 'En ligne' : 'Hors ligne' }}</span>
                                <DevId :id="view.runtime.runtimeId" />
                            </p>
                            <p class="set-sub">{{ view.runtime.url }}<template v-if="view.runtime.softwareVersion"> · version {{ view.runtime.softwareVersion }}</template></p>
                        </div>
                    </div>
                    <div class="set-row">
                        <div class="min-w-0">
                            <p class="set-row-label">Empreinte de sa clé</p>
                            <p class="set-sub">
                                <template v-if="view.runtime.pinState === 'match'"><i class="bi bi-check-circle-fill text-(--primary) mr-1" />Identique à celle épinglée sur cet appareil · </template>
                                certifié par {{ view.runtime.signerId ? $p(personOf(view.runtime.signerId).name) : 'une personne inconnue' }}
                            </p>
                        </div>
                        <code v-if="view.runtime.fingerprint" class="fpr">{{ view.runtime.fingerprint }}</code>
                        <span v-else class="text-[13px] text-(--text2)">Non vérifiée</span>
                    </div>
                </div>

                <!-- Appairage : l'adresse et le code, puis l'empreinte présentée, à comparer avant de certifier. -->
                <div v-else class="set-panel space-y-4">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="rt-url" class="field-label">Adresse</label>
                            <input id="rt-url" v-model.trim="pairUrl" type="url" inputmode="url" class="field" placeholder="https://runtime.exemple.fr" :disabled="pairing || !!preview" autocomplete="off" />
                        </div>
                        <div>
                            <label for="rt-code" class="field-label">Code affiché au démarrage</label>
                            <input id="rt-code" v-model.trim="pairCode" type="text" class="field font-mono" placeholder="XXXX-XXXX-XXXX" :disabled="pairing || !!preview" autocomplete="off" spellcheck="false" />
                        </div>
                    </div>

                    <div v-if="preview" class="rt-fp">
                        <p class="text-sm font-semibold text-(--text)">Empreinte présentée par ce runtime</p>
                        <p class="rt-fp-groups">{{ preview.fingerprint }}</p>
                        <p class="text-xs text-(--text2)">Comparez-la avec celle qu'il affiche. En appairant, vous le certifiez pour toute l'organisation.</p>
                    </div>

                    <p v-if="pairProblem" class="text-[13px] flex items-start gap-2" :class="pairProblem.severity === 'alert' ? 'text-red-500' : 'text-amber-500'" role="alert">
                        <i class="bi bi-exclamation-triangle-fill mt-0.5" /><span><strong>{{ pairProblem.title }}.</strong> {{ pairProblem.detail }}</span>
                    </p>

                    <div class="flex justify-end gap-2">
                        <button v-if="preview" type="button" class="set-btn" :disabled="pairing" @click="resetPreview">Modifier</button>
                        <button v-if="!preview" type="button" class="primary rt-primary" :disabled="pairing || !pairUrl || !pairCode" @click="runPreview">
                            <i v-if="pairing" class="bi bi-arrow-repeat" :class="{ 'animate-spin': animationsEnabled }" />Vérifier le runtime
                        </button>
                        <button v-else type="button" class="primary rt-primary" :disabled="pairing" @click="runPair">
                            <i class="bi" :class="pairing ? ['bi-arrow-repeat', { 'animate-spin': animationsEnabled }] : 'bi-link-45deg'" />Appairer ce runtime
                        </button>
                    </div>
                </div>
            </SettingsSection>

            <!-- ============ Utilisation ============ -->
            <!-- Qui peut s'en servir : la règle « Mode runtime » ; « Personne » coupe aussi aiConfig.runtime.enabled. Une
                 seule barre pour tout (la règle est en sharedSave). -->
            <SettingsSection data-setting="ai-runtime-policy" title="Utilisation" desc="Chaque personne autorisée décide ensuite de lui confier ses clés.">
                <div class="set-list">
                    <AISecuritySettings ref="modePolicy" :features="['runtime_mode']" embedded shared-save layout="row"
                        @loaded="ps => savedMode = ps[0]?.mode ?? null" @mode="onMode"
                        @dirty="(d, m) => { modeDirty = d; modeMessage = m; }" />
                    <p v-if="switchedOff" class="set-row text-[13px] text-amber-500" role="status">
                        <span><i class="bi bi-pause-circle mr-1.5" />Le mode runtime est coupé pour toute l'organisation.</span>
                        <button type="button" class="set-btn" @click="draft.enabled = true">Réactiver</button>
                    </p>
                    <div class="set-row" title="Sans ouverture de l'app pendant ce délai, le runtime perd l'accès aux clés du membre.">
                        <p id="rt-duration" class="set-row-label">Durée maximale d'une délégation</p>
                        <div class="set-seg" role="radiogroup" aria-labelledby="rt-duration">
                            <button v-for="d in DURATIONS" :key="d.days" type="button" role="radio" :aria-checked="draft.maxDelegationDays === d.days"
                                :class="{ 'set-seg-on': draft.maxDelegationDays === d.days }" @click="draft.maxDelegationDays = d.days">{{ d.label }}</button>
                        </div>
                    </div>
                    <p v-if="policyProblem" class="set-row text-[13px] text-red-500" role="alert"><span><i class="bi bi-exclamation-octagon-fill mr-1.5" />{{ policyProblem }}</span></p>
                </div>
            </SettingsSection>

            <!-- ============ Outils ============ -->
            <SettingsSection title="Outils, en l'absence du membre" desc="Sans réglage, chaque outil attend la confirmation du membre.">
                <div class="set-list">
                    <div v-for="name in toolNames" :key="name" class="rt-tool">
                        <i class="bi text-(--text2) text-center" :class="toolLabel(name).icon" />
                        <span class="min-w-0">
                            <span class="flex items-center gap-2 text-sm text-(--text)"><span class="truncate">{{ toolLabel(name).label }}</span><DevId :id="name" full /></span>
                        </span>
                        <SelectMenu :model-value="draft.toolPolicy[name] ?? 'ask'" :options="toolOptions(name)" align="right" :aria-label="`Politique de ${toolLabel(name).label}`"
                            @update:model-value="v => setTool(name, v)" />
                        <button type="button" class="set-kebab" :aria-label="`Retirer ${toolLabel(name).label}`" @click="dropTool(name)">
                            <i class="bi bi-x-lg text-xs" />
                        </button>
                    </div>
                    <div class="rt-tool relative">
                        <i class="bi bi-plus-lg text-(--text2) text-center" />
                        <label for="rt-tool" class="sr-only">Régler un outil</label>
                        <input id="rt-tool" v-model="toolQuery" type="text" class="rt-add" placeholder="Régler un outil" autocomplete="off" @focus="loadTools" />
                        <ul v-if="toolQuery && toolMatches.length" class="absolute left-12 right-5 top-full z-20 -mt-1 max-h-56 overflow-y-auto rounded-xl bg-(--bg) border border-(--border-color) shadow-xl p-1">
                            <li v-for="t in toolMatches" :key="t">
                                <button type="button" class="w-full flex items-center gap-2.5 text-left px-2.5 py-2 rounded-lg text-[13px] hover:bg-(--text)/5 cursor-pointer" @click="addTool(t)">
                                    <i class="bi text-(--text2)" :class="toolLabel(t).icon" />{{ toolLabel(t).label }}
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>
            </SettingsSection>

            <!-- ============ Zone de danger ============ -->
            <!-- Désappairer : l'API révoque les délégations et ramène les conversations en local. -->
            <SettingsSection v-if="view.runtime" title="Désappairer" danger desc="Les conversations qui tournent dessus reviennent en local et toutes les délégations sont révoquées.">
                <div class="set-panel flex items-center justify-between gap-4 flex-wrap">
                    <span class="text-[13px] text-(--text2)">{{ hostOf(view.runtime.url) }}</span>
                    <button type="button" class="set-btn rt-danger" @click="confirmUnpair = true"><i class="bi bi-plug" />Désappairer</button>
                </div>
            </SettingsSection>
        </template>

        <SaveUpdateOverlay teleport :show="policyDirty || modeDirty" :saving="savingPolicy" :message="modeDirty ? modeMessage : null" :attention="unsaved.attention.value" @close="cancelAll" @save="saveAll" />

        <ConfirmDelete
            :show="confirmUnpair" :itemName="view?.runtime ? hostOf(view.runtime.url) : ''" itemType="le runtime"
            title="Désappairer le runtime ?" buttonText="Désappairer" :loading="unpairing"
            message="Les conversations qui tournent sur le runtime reviennent en local et toutes les délégations sont révoquées. Chaque membre devra revérifier l'empreinte d'un futur runtime."
            @confirm="runUnpair" @cancel="confirmUnpair = false" />

    </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { openedOrg, organizations } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import SelectMenu from '@/components/common/SelectMenu.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import SettingsSection from './components/SettingsSection.vue';
import DevId from '@/components/common/DevId.vue';
import useMotion from '@/composables/useMotion';
import type { PolicyFeature, PolicyMode } from '@/services/aiFeaturePolicies';
import { toolLabel } from '@/views/OrgSpace/components/ai/agentTypes';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { loadToolManifest } from '@/services/agent/clientAgent';
import { pairRuntime, previewPairing, unpairRuntime, type PairingPreview } from '@/services/aiRuntime';
import { explainRuntimeError, runtimeDeps, type RuntimeAdminView, loadRuntimeAdminView, type RuntimeProblem, type ToolPolicyValue } from '@/services/aiRuntimeUi';
import { personOf } from './components/policyMembers';

const toast = useToast();
const { animationsEnabled } = useMotion();
const deps = runtimeDeps();
const orgId = computed(() => openedOrg.value?.id ?? '');

const view = ref<RuntimeAdminView | null>(null);
const loadFailed = ref(false);
const draft = reactive<{ enabled: boolean; maxDelegationDays: number; toolPolicy: Record<string, ToolPolicyValue> }>({ enabled: false, maxDelegationDays: 7, toolPolicy: {} });

const DURATIONS = [
    { days: 1 / 24, label: '1 heure' },
    { days: 1, label: '1 jour' },
    { days: 7, label: '7 jours' },
    { days: 30, label: '30 jours' },
];

const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return url; } };

const resetDraft = () => {
    if (!view.value) return;
    draft.enabled = view.value.policy.enabled;
    draft.maxDelegationDays = view.value.policy.maxDelegationDays;
    draft.toolPolicy = { ...view.value.policy.toolPolicy };
};

const load = async () => {
    if (!orgId.value) return;
    loadFailed.value = false;
    try {
        view.value = await loadRuntimeAdminView(deps, orgId.value);
        resetDraft();
    } catch {
        loadFailed.value = true;
    }
};
onMounted(async () => { await load(); await loadTools(); });
// Changement d'org : les outils et les sensibles de l'org précédente ne valent plus (PC86), on recharge tout.
watch(orgId, async () => {
    view.value = null;
    tools.value = [];
    sensitiveTools.value = new Set();
    toolQuery.value = '';
    await load();
    await loadTools();
});

const policyDirty = computed(() => !!view.value && (
    draft.enabled !== view.value.policy.enabled
    || draft.maxDelegationDays !== view.value.policy.maxDelegationDays
    || JSON.stringify(Object.entries(draft.toolPolicy).sort()) !== JSON.stringify(Object.entries(view.value.policy.toolPolicy).sort())));

// Appairage
const pairUrl = ref('');
const pairCode = ref('');
const pairing = ref(false);
const preview = ref<PairingPreview | null>(null);
const pairProblem = ref<RuntimeProblem | null>(null);

const runPreview = async () => {
    pairing.value = true;
    pairProblem.value = null;
    try {
        preview.value = await previewPairing(deps, orgId.value, pairUrl.value, pairCode.value);
    } catch (e) {
        pairProblem.value = explainRuntimeError(e);
    } finally {
        pairing.value = false;
    }
};
/** Les champs sont figés pendant l'aperçu : « Modifier » efface l'aperçu, et seulement lui. */
const resetPreview = () => { preview.value = null; pairProblem.value = null; };
const runPair = async () => {
    const shown = preview.value?.fingerprint;
    if (!shown) return;
    pairing.value = true;
    pairProblem.value = null;
    try {
        // L'admin certifie l'empreinte qu'il vient de comparer : si le runtime en présente une autre, rien n'est signé.
        await pairRuntime(deps, orgId.value, pairUrl.value, pairCode.value, shown);
        toast.show('Runtime appairé.', 'success');
        preview.value = null;
        pairUrl.value = '';
        pairCode.value = '';
        await load();
    } catch (e) {
        pairProblem.value = explainRuntimeError(e);
    } finally {
        pairing.value = false;
    }
};

// Désappairage
const confirmUnpair = ref(false);
const unpairing = ref(false);
const runUnpair = async () => {
    unpairing.value = true;
    try {
        const { sessions } = await unpairRuntime(deps, orgId.value);
        toast.show(sessions ? `Runtime désappairé ; ${sessions} conversation${sessions > 1 ? 's sont revenues' : ' est revenue'} en local.` : 'Runtime désappairé.', 'success');
        confirmUnpair.value = false;
        await load();
    } catch (e) {
        toast.show(explainRuntimeError(e).detail, 'error');
    } finally {
        unpairing.value = false;
    }
};

const headline = computed(() => {
    const r = view.value?.runtime;
    if (!view.value) return 'Un serveur que vous hébergez, qui fait tourner l’agent quand l’app est fermée.';
    if (!r) return "Aucun runtime appairé : les conversations tournent dans l'app de chaque membre.";
    return `Appairé : ${hostOf(r.url)}, ${r.online ? 'en ligne' : 'hors ligne'}.`;
});

// Qui peut s'en servir : « Personne » coupe aussi le mode runtime, un autre choix le rallume. Seul un choix de l'admin
// compte (un retour au mode enregistré, par Annuler, rend l'état enregistré).
const savedMode = ref<PolicyMode | null>(null);
const onMode = (feature: PolicyFeature, mode: PolicyMode) => {
    if (feature !== 'runtime_mode' || !view.value) return;
    draft.enabled = mode === savedMode.value ? view.value.policy.enabled : mode !== 'none';
};
/** Ancien format : mode coupé alors que la règle laisse des personnes s'en servir. */
const switchedOff = computed(() => !!view.value && !draft.enabled && !!savedMode.value && savedMode.value !== 'none');

// Politique
const savingPolicy = ref(false);
// Règle « Mode runtime » : même barre que la politique (AISecuritySettings en sharedSave).
const modePolicy = ref<{ saveAll: () => Promise<boolean>; cancel: () => void } | null>(null);
const modeDirty = ref(false);
const modeMessage = ref<string | null>(null);
const unsaved = useUnsavedChanges(() => policyDirty.value || modeDirty.value);
const cancelAll = () => { resetDraft(); modePolicy.value?.cancel(); };
const saveAll = async () => {
    if (policyDirty.value && !(await savePolicy())) return;
    if (modeDirty.value) {
        savingPolicy.value = true;
        const ok = await modePolicy.value?.saveAll();
        savingPolicy.value = false;
        if (!ok) return;
    }
    toast.show('Réglages du runtime enregistrés.', 'success');
};
const policyProblem = ref('');
const savePolicy = async (): Promise<boolean> => {
    const org = openedOrg.value;
    if (!org) return false;
    savingPolicy.value = true;
    policyProblem.value = '';
    try {
        const aiConfig = (org.activeModules?.aiConfig ?? {}) as Record<string, unknown>;
        const currentRuntime = (typeof aiConfig.runtime === 'object' && aiConfig.runtime !== null ? aiConfig.runtime : {}) as Record<string, unknown>;
        const runtime = { members: 'all', ...currentRuntime, enabled: draft.enabled, maxDelegationDays: draft.maxDelegationDays, toolPolicy: { ...draft.toolPolicy } };
        const activeModules = { ...(org.activeModules || {}), aiConfig: { ...aiConfig, runtime } };
        const res = await sfetch(`/api/orgs/${org.id}`, { method: 'PATCH', body: JSON.stringify({ activeModules }) }).then(r => r.json());
        if (res.error) { policyProblem.value = String(res.error); return false; }
        const saved = res.activeModules || activeModules;
        org.activeModules = saved;
        const listed = organizations.value.find(o => o.id === org.id);
        if (listed) listed.activeModules = saved;
        await load();
        return true;
    } catch {
        policyProblem.value = "L'enregistrement a échoué. Réessayez.";
        return false;
    } finally {
        savingPolicy.value = false;
    }
};

// Outils
const tools = ref<string[]>([]);
/** Outils sensibles (R3, R4, RP) : jamais « Automatique » (PC86), l'API refuse de l'enregistrer. */
const sensitiveTools = ref<Set<string>>(new Set());
const toolQuery = ref('');
const toolNames = computed(() => Object.keys(draft.toolPolicy).sort());
const loadTools = async () => {
    if (tools.value.length || !orgId.value) return;
    try {
        const asked = orgId.value;
        const manifest = await loadToolManifest(asked);
        if (asked !== orgId.value) return; // l'org a changé pendant le chargement : réponse périmée
        tools.value = manifest.map(t => t.name).sort();
        sensitiveTools.value = new Set(manifest.filter(t => t.sensitive).map(t => t.name));
        for (const name of Object.keys(draft.toolPolicy)) if (sensitiveTools.value.has(name) && draft.toolPolicy[name] === 'auto') draft.toolPolicy = { ...draft.toolPolicy, [name]: 'ask' };
    } catch { tools.value = []; }
};
const toolMatches = computed(() => {
    const q = toolQuery.value.trim().toLowerCase();
    return tools.value.filter(t => !(t in draft.toolPolicy) && t.toLowerCase().includes(q)).slice(0, 12);
});
const toolOptions = (name: string) => [
    { value: 'ask', label: 'Demander' },
    // Outil sensible (R3, R4, RP) : jamais « Automatique », l'API refuse de l'enregistrer.
    ...(sensitiveTools.value.has(name) ? [] : [{ value: 'auto', label: 'Automatique' }]),
    { value: 'deny', label: 'Refuser' },
];
const addTool = (name: string) => { draft.toolPolicy = { ...draft.toolPolicy, [name]: 'ask' }; toolQuery.value = ''; };
const setTool = (name: string, v: string) => { if (v === 'auto' && sensitiveTools.value.has(name)) return; if (v === 'auto' || v === 'ask' || v === 'deny') draft.toolPolicy = { ...draft.toolPolicy, [name]: v }; };
const dropTool = (name: string) => { const next = { ...draft.toolPolicy }; delete next[name]; draft.toolPolicy = next; };
</script>

<style scoped>
.fpr { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.75rem; padding: 0.125rem 0.5rem; border-radius: 0.5rem; background: var(--bg); border: 1px solid var(--border-color); word-break: break-all; }
.field-label { display: block; margin-bottom: 0.375rem; font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.field { width: 100%; height: 2.5rem; padding: 0 0.875rem; font-size: 0.875rem; border-radius: 0.75rem; background: var(--bg); border: 1px solid var(--border-color); color: var(--text); outline: none; }
.field:focus { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.field::placeholder { color: var(--text2); }
.field:disabled { opacity: 0.6; }
/* L'empreinte à comparer, en grand. */
.rt-fp { display: flex; flex-direction: column; gap: 0.625rem; padding: 1rem; border-radius: 0.75rem; background: var(--bg); border: 1px solid color-mix(in srgb, var(--primary) 45%, transparent); }
.rt-fp-groups { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 1.0625rem; letter-spacing: 0.04em; word-spacing: 0.35em; color: var(--text); word-break: break-word; }
.rt-primary { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; font-size: 0.875rem; }
.rt-off { color: var(--text2); background: color-mix(in srgb, var(--text) 8%, transparent); }
.rt-danger { color: #ef4444; border-color: rgb(239 68 68 / 0.35); background: rgb(239 68 68 / 0.08); }
.rt-danger .bi { color: #ef4444; }
.rt-danger:hover:not(:disabled) { background: rgb(239 68 68 / 0.16); }
.rt-tool { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto auto; align-items: center; gap: 0.75rem; min-height: 3.5rem; padding: 0.5rem 1rem 0.5rem 1.25rem; }
.rt-tool:last-child { grid-template-columns: 1.25rem minmax(0, 1fr); }
.rt-add { height: 2.25rem; width: 100%; max-width: 20rem; padding: 0; font-size: 0.875rem; background: transparent; border: 0; outline: none; color: var(--text); }
.rt-add::placeholder { color: var(--text2); }
</style>
