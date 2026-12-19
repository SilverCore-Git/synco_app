<template>
    <div class="space-y-6">

        <div>
            <h1 class="text-2xl font-bold text-(--text)">Runtime</h1>
            <p class="mt-2 text-sm text-(--text2) max-w-2xl">Un serveur que vous hébergez, qui fait tourner l'agent même quand personne n'a l'app ouverte. Chaque membre décide de lui confier ses clés ; vous ne voyez jamais le contenu des conversations.</p>
        </div>

        <div v-if="loadFailed" class="rt-card flex items-center gap-4 px-5 py-4">
            <i class="bi bi-wifi-off text-lg text-(--text2)" />
            <p class="flex-1 text-sm text-(--text)">Le registre du runtime n'a pas pu être lu.</p>
            <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" @click="load">Réessayer</button>
        </div>
        <div v-else-if="!view" class="h-40 rounded-2xl bg-(--bg2) animate-pulse" aria-busy="true" />

        <template v-else>

            <div v-if="view.problem" class="px-5 py-4 rounded-2xl border flex items-start gap-3" :class="view.problem.severity === 'alert' ? 'bg-red-500/10 border-red-500/40' : 'bg-amber-500/10 border-amber-500/30'" role="alert">
                <i class="bi bi-shield-exclamation text-lg shrink-0" :class="view.problem.severity === 'alert' ? 'text-red-500' : 'text-amber-500'" />
                <div class="min-w-0 space-y-1">
                    <h2 class="font-semibold text-sm text-(--text)">{{ view.problem.title }}</h2>
                    <p class="text-[13px] text-(--text2) leading-relaxed">{{ view.problem.detail }}</p>
                    <p v-if="view.problem.pinnedFingerprint" class="text-xs text-(--text2)">Épinglée sur cet appareil : <code class="fpr">{{ view.problem.pinnedFingerprint }}</code></p>
                    <p v-if="view.problem.fingerprint" class="text-xs text-(--text2)">Présentée maintenant : <code class="fpr">{{ view.problem.fingerprint }}</code></p>
                </div>
            </div>

            <!-- ============ Serveur appairé ============ -->
            <section v-if="view.runtime" data-setting="ai-runtime" class="rt-card">
                <header class="rt-head">
                    Serveur
                    <span class="status" :class="view.runtime.online ? 'status-on' : 'status-off'"><span class="dot" />{{ view.runtime.online ? 'En ligne' : 'Hors ligne' }}</span>
                </header>
                <dl>
                    <div class="rt-row">
                        <dt>Adresse</dt>
                        <dd class="min-w-0 text-right">
                            <span class="block truncate font-medium">{{ hostOf(view.runtime.url) }}</span>
                            <span class="block text-xs text-(--text2) truncate">{{ view.runtime.url }}<template v-if="view.runtime.softwareVersion"> · version {{ view.runtime.softwareVersion }}</template></span>
                        </dd>
                    </div>
                    <div class="rt-row">
                        <dt>Empreinte de sa clé</dt>
                        <dd class="min-w-0 text-right">
                            <code v-if="view.runtime.fingerprint" class="fpr">{{ view.runtime.fingerprint }}</code>
                            <span v-else class="text-(--text2)">Non vérifiée</span>
                            <span v-if="view.runtime.pinState === 'match'" class="block mt-1 text-xs text-(--primary)"><i class="bi bi-check-circle-fill mr-1" />Identique à celle épinglée sur cet appareil</span>
                        </dd>
                    </div>
                    <div class="rt-row">
                        <dt>Certifié par</dt>
                        <dd class="font-medium">{{ view.runtime.signerId ? $p(personOf(view.runtime.signerId).name) : 'Inconnu' }}</dd>
                    </div>
                </dl>
            </section>

            <!-- ============ Appairage ============ -->
            <section v-else data-setting="ai-runtime" class="rt-card">
                <header class="rt-head">Appairer un runtime</header>
                <div class="px-5 py-4 space-y-4">
                    <p class="text-[13px] text-(--text2) leading-relaxed">Saisissez son adresse et le code qu'il affiche au démarrage. Le code est comparé à l'empreinte de sa clé : s'il ne correspond pas, rien n'est enregistré.</p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                            <label for="rt-url" class="field-label">Adresse</label>
                            <input id="rt-url" v-model.trim="pairUrl" type="url" inputmode="url" class="field" placeholder="https://runtime.exemple.fr" :disabled="pairing || !!preview" autocomplete="off" />
                        </div>
                        <div>
                            <label for="rt-code" class="field-label">Code d'appairage</label>
                            <input id="rt-code" v-model.trim="pairCode" type="text" class="field font-mono" placeholder="XXXX-XXXX-XXXX" :disabled="pairing || !!preview" autocomplete="off" spellcheck="false" />
                        </div>
                    </div>

                    <div v-if="preview" class="p-4 rounded-xl bg-(--primary)/8 border border-(--primary)/30 space-y-2">
                        <p class="text-sm font-semibold text-(--text)">Ce runtime présente cette empreinte</p>
                        <code class="fpr block">{{ preview.fingerprint }}</code>
                        <p class="text-xs text-(--text2) leading-relaxed">Comparez-la avec celle affichée par le runtime. En appairant, vous le certifiez pour toute l'organisation avec votre clé de signature.</p>
                    </div>

                    <p v-if="pairProblem" class="text-[13px] flex items-start gap-2" :class="pairProblem.severity === 'alert' ? 'text-red-500' : 'text-amber-500'" role="alert">
                        <i class="bi bi-exclamation-triangle-fill mt-0.5" /><span><strong>{{ pairProblem.title }}.</strong> {{ pairProblem.detail }}</span>
                    </p>

                    <div class="flex justify-end gap-2">
                        <button v-if="preview" type="button" class="default" :disabled="pairing" @click="resetPreview">Modifier</button>
                        <button v-if="!preview" type="button" class="primary flex items-center gap-2" :disabled="pairing || !pairUrl || !pairCode" @click="runPreview">
                            <i v-if="pairing" class="bi bi-arrow-repeat animate-spin" />Vérifier le runtime
                        </button>
                        <button v-else type="button" class="primary flex items-center gap-2" :disabled="pairing" @click="runPair">
                            <i v-if="pairing" class="bi bi-arrow-repeat animate-spin" />Appairer ce runtime
                        </button>
                    </div>
                </div>
            </section>

            <!-- ============ Utilisation ============ -->
            <section data-setting="ai-runtime-policy" class="rt-card">
                <header class="rt-head">Utilisation</header>
                <div class="rt-row">
                    <div class="min-w-0">
                        <p id="rt-enabled" class="text-sm text-(--text)">Autoriser le mode runtime</p>
                        <p class="mt-0.5 text-xs text-(--text2)">Coupé, aucune conversation ne tourne sur le runtime et les délégations sont refusées.</p>
                    </div>
                    <ToggleSwitch v-model="draft.enabled" aria-labelledby="rt-enabled" />
                </div>
                <div class="rt-row flex-wrap">
                    <div class="min-w-0 flex-1 basis-64">
                        <p class="text-sm text-(--text)">Durée maximale d'une délégation</p>
                        <p class="mt-0.5 text-xs text-(--text2)">Sans ouverture de l'app pendant ce délai, le runtime perd l'accès aux clés du membre.</p>
                    </div>
                    <div class="seg" role="radiogroup" aria-label="Durée maximale d'une délégation">
                        <button v-for="d in DURATIONS" :key="d.days" type="button" role="radio" :aria-checked="draft.maxDelegationDays === d.days"
                            :class="{ 'seg-on': draft.maxDelegationDays === d.days }" @click="draft.maxDelegationDays = d.days">{{ d.label }}</button>
                    </div>
                </div>

                <div class="border-t border-(--border-color) px-5 py-4 space-y-3">
                    <div>
                        <p class="text-sm text-(--text)">Outils, quand le membre est absent</p>
                        <p class="mt-0.5 text-xs text-(--text2)">Sans réglage, chaque outil attend la confirmation du membre.</p>
                    </div>
                    <ul v-if="toolNames.length" class="tools">
                        <li v-for="name in toolNames" :key="name" class="tool">
                            <i class="bi text-(--text2) w-4 text-center" :class="toolLabel(name).icon" />
                            <span class="flex-1 min-w-0">
                                <span class="block text-[13px] font-medium text-(--text) truncate">{{ toolLabel(name).label }}</span>
                                <span v-if="toolLabel(name).label !== name" class="block text-[11px] text-(--text2) font-mono truncate">{{ name }}</span>
                            </span>
                            <SelectMenu :model-value="draft.toolPolicy[name] ?? 'ask'" :options="toolOptions(name)" align="right" :aria-label="`Politique de ${toolLabel(name).label}`"
                                @update:model-value="v => setTool(name, v)" />
                            <button type="button" class="w-7 h-7 rounded-lg grid place-items-center text-(--text2) hover:text-(--text) hover:bg-(--text)/10 cursor-pointer" :aria-label="`Retirer ${toolLabel(name).label}`" @click="dropTool(name)">
                                <i class="bi bi-x-lg text-xs" />
                            </button>
                        </li>
                    </ul>
                    <div class="relative max-w-sm">
                        <i class="bi bi-plus-lg absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs" />
                        <label for="rt-tool" class="sr-only">Ajouter un outil</label>
                        <input id="rt-tool" v-model="toolQuery" type="text" class="field pl-8" placeholder="Régler un outil" autocomplete="off" @focus="loadTools" />
                        <ul v-if="toolQuery && toolMatches.length" class="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto rounded-xl bg-(--bg) border border-(--border-color) shadow-xl p-1">
                            <li v-for="t in toolMatches" :key="t">
                                <button type="button" class="w-full flex items-center gap-2.5 text-left px-2.5 py-2 rounded-lg text-[13px] hover:bg-(--text)/5 cursor-pointer" @click="addTool(t)">
                                    <i class="bi text-(--text2)" :class="toolLabel(t).icon" />{{ toolLabel(t).label }}
                                </button>
                            </li>
                        </ul>
                    </div>
                </div>

                <p v-if="policyProblem" class="px-5 pb-4 text-[13px] text-red-500 flex items-start gap-2" role="alert"><i class="bi bi-exclamation-octagon-fill mt-0.5" /><span>{{ policyProblem }}</span></p>
            </section>

            <!-- Qui peut s'en servir : la règle « Mode runtime », enregistrée avec le reste (une seule barre). -->
            <AISecuritySettings ref="modePolicy" :features="['runtime_mode']" embedded shared-save @dirty="(d, m) => { modeDirty = d; modeMessage = m; }" />

            <!-- Désappairer : l'API révoque les délégations et ramène les conversations en local. -->
            <section v-if="view.runtime" class="rounded-2xl border border-red-500/25 bg-red-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div>
                    <h2 class="text-sm font-bold text-red-500">Désappairer le runtime</h2>
                    <p class="mt-1.5 text-[13px] text-(--text2) leading-relaxed">Les conversations qui tournent dessus reviennent en local et toutes les délégations sont révoquées.</p>
                </div>
                <button type="button" class="danger flex items-center justify-center gap-2 whitespace-nowrap" @click="confirmUnpair = true">
                    <i class="bi bi-plug" />Désappairer
                </button>
            </section>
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
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import AISecuritySettings from './AISecuritySettings.vue';
import { toolLabel } from '@/views/OrgSpace/components/ai/agentTypes';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { loadToolManifest } from '@/services/agent/clientAgent';
import { pairRuntime, previewPairing, unpairRuntime, type PairingPreview } from '@/services/aiRuntime';
import { explainRuntimeError, runtimeDeps, type RuntimeAdminView, loadRuntimeAdminView, type RuntimeProblem, type ToolPolicyValue } from '@/services/aiRuntimeUi';
import { personOf } from './components/policyMembers';

const toast = useToast();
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
/* Même surface que les autres cartes des paramètres. */
.rt-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); }
.rt-head { min-height: 3rem; padding: 0 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; border-bottom: 1px solid var(--border-color); font-size: 0.875rem; font-weight: 600; }
.rt-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem 1.5rem; min-height: 3.25rem; padding: 0.75rem 1.25rem; font-size: 0.875rem; }
.rt-row + .rt-row { border-top: 1px solid var(--border-color); }
dl .rt-row dt { color: var(--text2); flex-shrink: 0; }
.fpr { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.75rem; padding: 0.125rem 0.5rem; border-radius: 0.5rem; background: var(--bg); border: 1px solid var(--border-color); word-break: break-all; }
.field-label { display: block; margin-bottom: 0.375rem; font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.field { width: 100%; height: 2.5rem; padding: 0 0.875rem; font-size: 0.875rem; border-radius: 0.75rem; background: var(--bg); border: 1px solid var(--border-color); color: var(--text); outline: none; }
.field:focus { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.field::placeholder { color: var(--text2); }
.field:disabled { opacity: 0.6; }
.status { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.125rem 0.5rem; border-radius: 999px; font-size: 0.6875rem; font-weight: 600; }
.status-on { color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent); }
.status-off { color: var(--text2); background: color-mix(in srgb, var(--text) 8%, transparent); }
.dot { width: 0.375rem; height: 0.375rem; border-radius: 999px; background: currentColor; }
.seg { display: inline-flex; gap: 0.125rem; padding: 0.125rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); }
.seg button { height: 1.875rem; padding: 0 0.75rem; border-radius: 0.625rem; font-size: 0.8125rem; font-weight: 500; color: var(--text2); white-space: nowrap; cursor: pointer; }
.seg button:hover { color: var(--text); }
.seg .seg-on { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.tools { border: 1px solid var(--border-color); border-radius: 0.75rem; background: var(--bg); }
.tool { display: flex; align-items: center; gap: 0.75rem; padding: 0.5rem 0.5rem 0.5rem 0.875rem; }
.tool + .tool { border-top: 1px solid var(--border-color); }
</style>
