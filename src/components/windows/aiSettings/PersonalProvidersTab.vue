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

            <div v-if="loadError" class="card flex items-center gap-3" role="alert">
                <i class="bi bi-wifi-off text-xl text-(--text2)"></i>
                <p class="flex-1 text-sm">Vos fournisseurs n'ont pas pu être chargés.</p>
                <button class="default px-4 py-2 rounded-xl text-sm" @click="load">Réessayer</button>
            </div>

            <div v-else-if="loading" class="space-y-3" aria-busy="true">
                <div v-for="n in 2" :key="n" class="h-20 rounded-2xl bg-(--bg2) animate-pulse"></div>
            </div>

            <template v-else>
                <div v-if="!allowed" class="card flex items-start gap-3">
                    <i class="bi bi-shield-lock text-xl text-(--text2) mt-0.5"></i>
                    <p class="text-sm text-(--text2) leading-relaxed">Votre organisation n'autorise pas, pour l'instant, les fournisseurs IA privés.</p>
                </div>

                <p v-else-if="!providers.length" class="card text-sm text-(--text2) leading-relaxed">
                    Aucun fournisseur privé. Utilisez « Ajouter » pour brancher votre compte OpenAI, Mistral, Gemini ou un serveur que vous contrôlez.
                </p>

                <ul v-if="providers.length" class="space-y-3">
                    <li v-for="p in providers" :key="p.id" class="rounded-2xl border bg-(--bg2) p-4 flex items-start gap-4"
                        :class="p.state === 'active' ? 'border-(--border-color)' : 'border-red-500/30'">
                        <div class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            :class="p.state === 'active' ? 'bg-(--primary)/10 text-(--primary)' : 'bg-red-500/10 text-red-400'">
                            <i class="bi text-lg" :class="kindMeta(p.kind)?.icon ?? 'bi-cpu'"></i>
                        </div>
                        <div class="flex-1 min-w-0 space-y-1">
                            <p class="font-bold text-sm text-(--text) truncate">{{ p.label }}</p>
                            <p class="text-xs text-(--text2)">{{ kindMeta(p.kind)?.name ?? p.kind }}<template v-if="p.config"> · <span class="font-mono">{{ p.config.modelId }}</span></template></p>
                            <p v-if="p.state !== 'active'" class="text-xs text-red-400 leading-relaxed pt-1" role="status">
                                <i class="bi bi-slash-circle mr-1"></i>Fournisseur interdit par l'administrateur de votre organisation. Vous pouvez le supprimer.
                            </p>
                            <p v-else-if="kindMeta(p.kind)?.needsKey && !p.hasApiKey" class="text-xs text-amber-500 pt-1">Aucune clé enregistrée : ressaisissez-la en supprimant puis en ajoutant de nouveau ce fournisseur.</p>
                        </div>
                        <div class="flex flex-col items-end gap-2 shrink-0">
                            <button v-if="p.state === 'active' && p.config" type="button" class="text-xs text-(--text2) hover:text-(--text) flex items-center gap-1" @click="openEdit(p)">
                                <i class="bi bi-pencil"></i> Modifier
                            </button>
                            <button type="button" class="text-xs text-red-400 hover:text-red-300 flex items-center gap-1" @click="toRemove = p">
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
            <p v-else-if="!grants.length" class="card text-sm text-(--text2)">Aucun accord « toujours ». Synco AI vous demandera avant d'envoyer une sous-tâche chez un autre fournisseur.</p>
            <ul v-else class="space-y-2">
                <li v-for="g in grants" :key="g.id" class="rounded-2xl border border-(--border-color) bg-(--bg2) px-4 py-3 flex items-center gap-3">
                    <i class="bi bi-box-arrow-up-right text-(--text2)"></i>
                    <p class="flex-1 min-w-0 text-sm truncate">{{ grantName(g.provider) }} <span class="text-(--text2)">/</span> <span class="font-mono text-xs">{{ g.modelId }}</span></p>
                    <button type="button" class="text-xs text-red-400 hover:text-red-300 flex items-center gap-1 shrink-0" @click="grantToRevoke = g">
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

                <label class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">Modèle</span>
                    <input v-model="form.modelId" type="text" class="field font-mono" :placeholder="meta.defaultModel || 'llama3.1:8b'" />
                </label>

                <details class="rounded-xl bg-(--bg2) px-4 py-3">
                    <summary class="text-xs font-semibold text-(--text) cursor-pointer">Modèles économique et puissant (facultatif)</summary>
                    <p class="text-[11px] text-(--text2) leading-relaxed mt-2">Synco choisit automatiquement parmi ces modèles selon la difficulté de chaque sous-tâche ; sans choix, le modèle habituel sert partout.</p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                        <input v-model="form.lightModelId" type="text" class="field font-mono" placeholder="Modèle économique" aria-label="Modèle économique" />
                        <input v-model="form.strongModelId" type="text" class="field font-mono" placeholder="Modèle puissant" aria-label="Modèle puissant" />
                    </div>
                </details>

                <label v-if="meta.cloud || meta.id === 'custom'" class="block space-y-1.5">
                    <span class="text-xs font-semibold text-(--text)">Clé API<template v-if="!meta.needsKey || editingId"> (facultatif)</template></span>
                    <input v-model="form.apiKey" type="password" autocomplete="off" class="field font-mono" :placeholder="editingId ? 'Laisser vide pour garder la clé actuelle' : 'sk-...'" />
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
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import {
    allowedPersonalKinds, getProviderMeta, isProviderId, normalizeAiConfig, PERSONAL_PROVIDER_KINDS, type PersonalProviderKind,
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

const grantName = (provider: string): string => {
    if (isProviderId(provider)) return getProviderMeta(provider).name;
    return kindMeta(provider)?.name ?? provider;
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

onMounted(() => { void load(); void loadGrants(); });
watch(orgId, () => { void load(); void loadGrants(); });

// ---------------------------------------------------------------------------
// Ajout
// ---------------------------------------------------------------------------

const formOpen = ref(false);
const saving = ref(false);
const formError = ref('');
const form = reactive({
    kind: 'openai' as PersonalProviderKind, label: '', modelId: '', lightModelId: '', strongModelId: '', url: '', apiKey: '', understood: false,
});
const meta = computed(() => PERSONAL_KIND_META[form.kind]);

const hostOf = (raw: string): string => {
    try { return new URL(raw).host; } catch { return 'l\'adresse saisie'; }
};
const warningText = computed(() => meta.value.cloud
    ? `Vos conversations Synco AI avec ce fournisseur partent chez ${meta.value.name}, sous votre propre compte. Votre organisation n'a pas de contrat avec lui pour ces données. Les administrateurs Synco AI voient que vous l'avez ajouté et peuvent le bloquer.`
    : `Vos conversations Synco AI avec ce serveur partent à l'adresse ${form.url ? hostOf(form.url) : 'que vous allez saisir'}. S'il n'est pas à vous ou à votre organisation, c'est un service tiers. Les administrateurs Synco AI voient que vous l'avez ajouté et peuvent le bloquer.`);

const onKindChange = () => { form.apiKey = ''; form.url = ''; if (!form.modelId) form.modelId = meta.value.defaultModel ?? ''; };

const editingId = ref('');
const openEdit = (p: PersonalProvider) => {
    const m = kindMeta(p.kind);
    if (!m || !p.config) return;
    Object.assign(form, {
        kind: m.id, label: p.label, modelId: p.config.modelId, lightModelId: p.config.lightModelId ?? '', strongModelId: p.config.strongModelId ?? '',
        url: (m.urlField && p.config[m.urlField]) || '', apiKey: '', understood: false,
    });
    editingId.value = p.id;
    formError.value = '';
    formOpen.value = true;
};

const openForm = () => {
    editingId.value = '';
    Object.assign(form, {
        kind: kinds.value[0] ?? 'openai', label: '', modelId: '', lightModelId: '', strongModelId: '', url: '', apiKey: '', understood: false,
    });
    form.modelId = meta.value.defaultModel ?? '';
    formError.value = '';
    formOpen.value = true;
};
const closeForm = () => { formOpen.value = false; form.apiKey = ''; editingId.value = ''; };

const submit = async () => {
    if (saving.value || !form.understood) return;
    const m = meta.value;
    if (!form.label.trim()) return void (formError.value = 'Donnez un nom à ce fournisseur.');
    if (!form.modelId.trim()) return void (formError.value = 'Indiquez le modèle à utiliser.');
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
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
</style>
