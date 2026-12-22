<template>
    <Popup :is-open="isOpen" width="lg" @close="emit('close')">
        <template #title>
            <span class="flex items-center gap-2.5">
                <button v-if="step === 'form' && !editing" type="button" class="icon-btn -ml-2" aria-label="Choisir un autre fournisseur" @click="goBack">
                    <i class="bi bi-arrow-left"></i>
                </button>
                <template v-if="step === 'pick'">Ajouter un fournisseur</template>
                <template v-else>
                    <i class="bi text-base text-(--text2)" :class="meta.icon" aria-hidden="true"></i>
                    {{ editing ? `Modifier « ${editing.label} »` : connectable ? `Connecter ${PROVIDER_KEY_PAGES[connectable].label}` : `Ajouter ${articleName}` }}
                </template>
            </span>
        </template>

        <!-- Premier temps : le type, rangé selon l'endroit où partent les conversations. Second temps : la clé (ou
             l'adresse) d'abord, puis les modèles, le nom et l'accord. Pas de commentaire dans la Transition : il la bloquerait. -->
        <Transition :name="dir === 'fwd' ? 'ap-fwd' : 'ap-back'" :mode="outIn" :css="animationsEnabled">
        <div v-if="step === 'pick'" key="pick" class="space-y-5">
            <div v-for="g in groups" :key="g.title">
                <h4 class="text-[13px] font-medium text-(--text2) mb-2">{{ g.title }}</h4>
                <div class="pick">
                    <button v-for="k in g.kinds" :key="k" type="button" class="opt" @click="choose(k)">
                        <i class="bi text-[17px] text-(--text2) text-center" :class="PERSONAL_KIND_META[k].icon" aria-hidden="true"></i>
                        <span class="min-w-0 text-left">
                            <span class="block text-sm font-semibold text-(--text)">{{ PERSONAL_KIND_META[k].name }}</span>
                            <span class="block text-[13px] text-(--text2) truncate mt-0.5">{{ kindHint(k) }}</span>
                        </span>
                        <i class="bi bi-chevron-right go text-xs text-(--text2)" aria-hidden="true"></i>
                    </button>
                </div>
            </div>
        </div>

        <form v-else key="form" class="space-y-[22px]" @submit.prevent="submit">

            <div v-if="meta.urlField">
                <div class="lbl">
                    <label :for="ids.url">{{ meta.urlField === 'gatewayUrl' ? 'Adresse de la passerelle' : 'Adresse du serveur' }}</label>
                    <em>https, ou localhost</em>
                </div>
                <input :id="ids.url" v-model="form.url" type="text" autocomplete="off" spellcheck="false" class="field"
                    :placeholder="meta.urlField === 'gatewayUrl' ? 'https://ia-gateway.exemple.fr' : 'https://mon-serveur.exemple.fr/v1'" />
            </div>

            <div v-if="form.kind === 'custom'">
                <div class="lbl"><label :for="ids.key">Clé API</label><em>{{ editedHasKey ? 'enregistrée' : 'facultatif' }}</em></div>
                <input :id="ids.key" :value="form.apiKey" type="password" autocomplete="off" spellcheck="false" class="field"
                    :placeholder="editedHasKey ? 'Laisser vide pour garder la clé actuelle' : 'Si le serveur en demande une'"
                    @input="form.apiKey = ($event.target as HTMLInputElement).value.trim()" />
            </div>

            <div v-if="connectable">
                <div class="lbl">
                    <label :for="ids.key">Clé API</label>
                    <a v-if="!storedKeyOnly" :href="PROVIDER_KEY_PAGES[connectable].url" target="_blank" rel="noopener noreferrer" class="lk">
                        Créer une clé sur {{ PROVIDER_KEY_PAGES[connectable].host }}<i class="bi bi-box-arrow-up-right text-[11px]"></i>
                        <span class="sr-only"> (nouvel onglet)</span>
                    </a>
                    <em v-else>enregistrée</em>
                </div>
                <div class="field key" :class="{ ok: keyState === 'ok', ko: keyState === 'ko' }">
                    <input :id="ids.key" :value="form.apiKey" :type="showKey ? 'text' : 'password'" autocomplete="off" spellcheck="false"
                        :placeholder="editedHasKey ? 'Collez une nouvelle clé pour remplacer l\'actuelle' : 'Collez votre clé'"
                        :aria-describedby="ids.keyHelp" @input="form.apiKey = ($event.target as HTMLInputElement).value.trim()" />
                    <Transition name="ap-pop" :mode="outIn" :css="animationsEnabled">
                    <span v-if="keyState === 'testing'" class="st text-(--text2)" role="status"><i class="bi bi-arrow-repeat animate-spin inline-block"></i>Vérification…</span>
                    <span v-else-if="keyState === 'ok'" class="st text-(--primary)" role="status"><i class="bi bi-check-circle-fill"></i>Clé valide</span>
                    </Transition>
                    <button type="button" class="icon-btn" :aria-label="showKey ? 'Masquer la clé' : 'Afficher la clé'" @click="showKey = !showKey">
                        <i class="bi" :class="showKey ? 'bi-eye-slash' : 'bi-eye'"></i>
                    </button>
                </div>
                <Transition name="ap-fade" :mode="outIn" :css="animationsEnabled">
                <p v-if="keyState === 'ko'" :id="ids.keyHelp" class="help text-red-400" role="alert">{{ keyTestMessage(keyCode, PROVIDER_KEY_PAGES[connectable].label) }}</p>
                <p v-else :id="ids.keyHelp" class="help"><i class="bi bi-lock mr-1.5 text-xs"></i>Chiffrée ; jamais montrée aux administrateurs.</p>
                </Transition>
            </div>

            <div>
                <div class="lbl">
                    <label :for="ids.models">Modèles</label>
                    <Transition name="ap-fade" :mode="outIn" :css="animationsEnabled"><em v-if="modelsHint" :key="modelsHint">{{ modelsHint }}</em></Transition>
                </div>
                <ModelPickList v-model:models="form.models" v-model:default-model="form.modelId" :input-id="ids.models" aria-label="Modèle par défaut"
                    :options="modelOptions" :placeholder="meta.defaultModel ? `Ex : ${meta.defaultModel}` : 'Ex : llama3.1:8b'" />
                <Transition name="ap-fade" :css="animationsEnabled">
                    <p v-if="connectable && providerModels.error.value" class="help text-red-400">{{ providerModels.error.value }}</p>
                </Transition>
            </div>

            <div v-if="form.models.length > 1">
                <button type="button" class="fold" :aria-expanded="tiersOpen" @click="tiersOpen = !tiersOpen">
                    Selon la difficulté
                    <span class="ml-auto text-[13px] font-normal text-(--text2) truncate">{{ tiersSummary }}</span>
                    <i class="bi bi-chevron-down chev text-[11px] text-(--text2)" :class="{ 'rotate-180': tiersOpen }"></i>
                </button>
                <Transition name="ap-fold" :css="animationsEnabled">
                <div v-if="tiersOpen" class="pt-3 space-y-3">
                    <p class="text-[13px] text-(--text2) leading-relaxed">Synco choisit parmi ces modèles selon la difficulté de chaque sous-tâche.</p>
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <SelectMenu v-model="form.lightModelId" :options="tierOptions" prefix="Économique" aria-label="Modèle économique" :z-index="2100" />
                        <SelectMenu v-model="form.strongModelId" :options="tierOptions" prefix="Puissant" aria-label="Modèle puissant" :z-index="2100" />
                    </div>
                </div>
                </Transition>
            </div>

            <div>
                <div class="lbl"><label :for="ids.label">Nom</label></div>
                <input :id="ids.label" v-model="form.label" type="text" maxlength="60" class="field" placeholder="Mon compte OpenAI" />
            </div>

            <label class="consent">
                <input v-model="form.understood" type="checkbox" class="w-[18px] h-[18px] mt-px accent-(--primary) shrink-0 cursor-pointer" />
                <span>
                    <span class="block text-sm font-medium text-(--text) leading-snug">{{ consentTitle }}</span>
                    <span class="block text-[13px] text-(--text2) leading-relaxed mt-1">{{ consentDetail }}</span>
                </span>
            </label>

            <Transition name="ap-fade" :css="animationsEnabled">
                <p v-if="formError" class="text-[13px] text-red-400" role="alert">{{ formError }}</p>
            </Transition>
        </form>
        </Transition>

        <template #footer>
            <template v-if="step === 'pick'">
                <span class="mr-auto self-center text-[13px] text-(--text2) tabular-nums">{{ count }} sur {{ max }} fournisseurs privés</span>
                <button type="button" class="default px-5 py-2.5 rounded-xl text-sm font-medium" @click="emit('close')">Annuler</button>
            </template>
            <template v-else>
                <span v-if="!form.understood" class="mr-auto self-center text-[13px] text-(--text2)">Cochez l'accord pour {{ editing ? 'enregistrer' : 'ajouter' }}.</span>
                <button type="button" class="default px-5 py-2.5 rounded-xl text-sm font-medium" @click="emit('close')">Annuler</button>
                <button type="button" class="primary px-6 py-2.5 rounded-xl text-sm font-medium" :class="saving ? 'loader' : ''"
                    :disabled="saving || !form.understood" @click="submit">{{ submitLabel }}</button>
            </template>
        </template>
    </Popup>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ModelPickList from './ModelPickList.vue';
import { useProviderModels } from './useProviderModels';
import useMotion from '@/composables/useMotion';
import { openedOrg } from '@/assets/var';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    getProviderMeta, isConnectableKind, isProviderId, PROVIDER_KEY_PAGES, type ConnectableKind, type PersonalProviderKind,
} from '@/services/aiProviders';
import {
    PERSONAL_KIND_META, PersonalProviderApiError, addPersonalProvider, keyTestMessage, kindMeta, personalProviderErrorMessage,
    testProviderKey, updatePersonalProvider, type KeyTestCode, type ModelKeySource, type PersonalProvider,
} from '@/services/aiPersonalProviders';

/**
 * Ajout (ou modification) d'un fournisseur IA privé, en deux temps : choisir le type, puis le connecter.
 * Une clé collée est testée tout de suite ; si elle est bonne, les modèles du compte se chargent.
 */
const props = defineProps<{
    isOpen: boolean;
    orgId: string;
    /** Types que l'organisation permet, dans l'ordre de PERSONAL_PROVIDER_KINDS. */
    kinds: PersonalProviderKind[];
    count: number;
    max: number;
    /** Fournisseur à modifier : on ouvre directement le second temps. */
    editing?: PersonalProvider | null;
    /** Type à ouvrir directement (ex. depuis l'état vide). */
    initialKind?: PersonalProviderKind | null;
}>();
const emit = defineEmits<{ (e: 'close'): void; (e: 'saved', message: string): void }>();

const api = runtimeDeps().api;
const uid = useId();
const ids = { url: `ap-url-${uid}`, key: `ap-key-${uid}`, keyHelp: `ap-keyhelp-${uid}`, models: `ap-models-${uid}`, label: `ap-label-${uid}` };

const CLOUD_ORDER: PersonalProviderKind[] = ['anthropic', 'openai', 'mistral', 'gemini'];
const SERVER_ORDER: PersonalProviderKind[] = ['custom', 'gateway'];
/** Qui reçoit les conversations d'un fournisseur cloud (la société, pas le produit). */
const COMPANY: Record<ConnectableKind, string> = { anthropic: 'Anthropic', openai: 'OpenAI', mistral: 'Mistral AI', gemini: 'Google' };

const groups = computed(() => [
    { title: 'Avec votre clé API', kinds: CLOUD_ORDER.filter(k => props.kinds.includes(k)) },
    { title: 'Votre serveur', kinds: SERVER_ORDER.filter(k => props.kinds.includes(k)) },
].filter(g => g.kinds.length));

const kindHint = (k: PersonalProviderKind): string => {
    if (isConnectableKind(k)) return `Clé créée sur ${PROVIDER_KEY_PAGES[k].host}`;
    return k === 'custom' ? 'Ollama, vLLM, LM Studio…' : 'Votre passerelle auto-hébergée';
};

const step = ref<'pick' | 'form'>('pick');
// Animations (Paramètres › Apparence) : le second temps arrive de droite, le retour de gauche.
const { animationsEnabled } = useMotion();
const dir = ref<'fwd' | 'back'>('fwd');
// Sans animation, pas de mode out-in : avec :css=false, Vue termine la sortie pendant le rendu et plante (parentNode null).
const outIn = computed(() => (animationsEnabled.value ? 'out-in' : undefined));
const goBack = () => { dir.value = 'back'; step.value = 'pick'; };
const saving = ref(false);
const formError = ref('');
const tiersOpen = ref(false);
const showKey = ref(false);
const form = reactive({
    kind: 'openai' as PersonalProviderKind, label: '', modelId: '', models: [] as string[], lightModelId: '', strongModelId: '', url: '', apiKey: '', understood: false,
});
const meta = computed(() => PERSONAL_KIND_META[form.kind]);
const connectable = computed<ConnectableKind | null>(() => (isConnectableKind(form.kind) ? form.kind : null));
const articleName = computed(() => (form.kind === 'gateway' ? 'une passerelle' : 'un serveur'));
const editedHasKey = computed(() => !!props.editing?.hasApiKey);
/** Modification sans nouvelle clé collée : la clé enregistrée reste. */
const storedKeyOnly = computed(() => editedHasKey.value && !form.apiKey);

const defaultLabel = (k: PersonalProviderKind): string => {
    if (isConnectableKind(k)) return `Mon compte ${PROVIDER_KEY_PAGES[k].label}`;
    return k === 'custom' ? 'Mon serveur' : 'Ma passerelle';
};
const startModels = (k: PersonalProviderKind) => {
    const d = PERSONAL_KIND_META[k].defaultModel ?? '';
    form.modelId = d;
    form.models = d ? [d] : [];
    form.lightModelId = '';
    form.strongModelId = '';
};

const choose = (k: PersonalProviderKind) => {
    if (form.kind !== k || !form.label) {
        Object.assign(form, { kind: k, url: '', apiKey: '', understood: false, label: defaultLabel(k) });
        startModels(k);
    }
    formError.value = '';
    tiersOpen.value = false;
    dir.value = 'fwd';
    step.value = 'form';
};

// À chaque ouverture : le fournisseur modifié, le type demandé, ou le choix du type.
watch(() => props.isOpen, (open) => {
    if (!open) { form.apiKey = ''; return; }
    formError.value = '';
    showKey.value = false;
    const p = props.editing;
    const m = p ? kindMeta(p.kind) : null;
    if (p && m && p.config) {
        Object.assign(form, {
            kind: m.id, label: p.label, modelId: p.config.modelId, models: [...(p.config.models ?? [p.config.modelId])],
            lightModelId: p.config.lightModelId ?? '', strongModelId: p.config.strongModelId ?? '',
            url: (m.urlField && p.config[m.urlField]) || '', apiKey: '', understood: false,
        });
        tiersOpen.value = !!(form.lightModelId || form.strongModelId);
        step.value = 'form';
        return;
    }
    Object.assign(form, { kind: props.kinds[0] ?? 'openai', label: '', url: '', apiKey: '', understood: false });
    if (props.initialKind && props.kinds.includes(props.initialKind)) choose(props.initialKind);
    else step.value = 'pick';
});

// ---------------------------------------------------------------------------
// Clé : testée dès qu'elle est collée (après une courte pause de frappe)
// ---------------------------------------------------------------------------

const keyState = ref<'idle' | 'testing' | 'ok' | 'ko'>('idle');
const keyCode = ref<KeyTestCode>('ok');
let keyTimer: ReturnType<typeof setTimeout> | undefined;
let keySeq = 0;
watch(() => [form.apiKey, form.kind] as const, ([key]) => {
    clearTimeout(keyTimer);
    const mine = ++keySeq;
    keyState.value = 'idle';
    if (!connectable.value || key.length < 8 || !props.orgId) return;
    keyTimer = setTimeout(async () => {
        keyState.value = 'testing';
        const r = await testProviderKey(api, props.orgId, form.kind, key);
        if (mine !== keySeq) return;
        keyCode.value = r.code;
        keyState.value = r.ok ? 'ok' : 'ko';
        if (r.ok) loadModels(true);
    }, 600);
});
onBeforeUnmount(() => clearTimeout(keyTimer));

// ---------------------------------------------------------------------------
// Modèles : ceux du compte (clé collée et valide, ou clé enregistrée du fournisseur modifié)
// ---------------------------------------------------------------------------

const providerModels = useProviderModels();
const modelKeySource = computed<ModelKeySource | null>(() => {
    if (!connectable.value) return null;
    if (form.apiKey.length >= 8) return { apiKey: form.apiKey };
    if (editedHasKey.value && props.editing) return { providerId: props.editing.id };
    return null;
});
const loadModels = (force = false) => {
    const source = modelKeySource.value;
    if (!connectable.value || !props.orgId || !source) return;
    void providerModels.load(props.orgId, form.kind, meta.value.name, source, force);
};
const modelOptions = computed(() => (providerModels.models.value.length
    ? providerModels.models.value
    : (isProviderId(form.kind) ? getProviderMeta(form.kind).recommendedModels : undefined) ?? []));
const modelsHint = computed(() => {
    if (!connectable.value) return '';
    if (providerModels.loading.value) return 'Chargement…';
    const n = providerModels.models.value.length;
    if (n) return `${n} disponible${n > 1 ? 's' : ''} avec cette clé`;
    return modelKeySource.value ? '' : 'Collez la clé pour voir ceux de votre compte';
});
watch(() => [props.isOpen, form.kind, props.editing?.id] as const, ([open]) => {
    providerModels.reset();
    if (open && step.value === 'form' && editedHasKey.value) loadModels();
});
// Un palier qui pointe vers un modèle retiré de la liste retombe sur le modèle par défaut.
watch(() => form.models, (models) => {
    if (form.lightModelId && !models.includes(form.lightModelId)) form.lightModelId = '';
    if (form.strongModelId && !models.includes(form.strongModelId)) form.strongModelId = '';
});

const tierOptions = computed(() => [{ value: '', label: 'Le modèle par défaut' }, ...form.models.map(m => ({ value: m, label: m }))]);
const tiersSummary = computed(() => {
    if (!form.lightModelId && !form.strongModelId) return 'Le modèle par défaut partout';
    return [form.lightModelId && `Économique : ${form.lightModelId}`, form.strongModelId && `Puissant : ${form.strongModelId}`].filter(Boolean).join(' · ');
});

// ---------------------------------------------------------------------------
// Accord et enregistrement
// ---------------------------------------------------------------------------

const orgName = computed(() => openedOrg.value?.name || 'votre organisation');
const hostOf = (raw: string): string | null => {
    try { return new URL(raw.trim()).host || null; } catch { return null; }
};
const consentTitle = computed(() => {
    if (connectable.value) return `Mes conversations avec ce fournisseur partent chez ${COMPANY[connectable.value]}, sous mon compte.`;
    const host = hostOf(form.url);
    return host ? `Mes conversations avec ce serveur partent à ${host}.` : "Mes conversations avec ce serveur partent à l'adresse saisie.";
});
const consentDetail = computed(() => (connectable.value
    ? `${orgName.value} n'a pas de contrat avec lui pour ces données. Les administrateurs Synco AI voient cet ajout et peuvent le bloquer.`
    : `S'il n'est ni à vous ni à ${orgName.value}, c'est un service tiers. Les administrateurs Synco AI voient cet ajout et peuvent le bloquer.`));

const submitLabel = computed(() => {
    if (props.editing) return 'Enregistrer';
    if (connectable.value) return `Ajouter ${PROVIDER_KEY_PAGES[connectable.value].label}`;
    return form.kind === 'gateway' ? 'Ajouter la passerelle' : 'Ajouter le serveur';
});

const submit = async () => {
    if (saving.value || !form.understood) return;
    const m = meta.value;
    if (m.urlField && !form.url.trim()) return void (formError.value = "Indiquez l'adresse.");
    if (m.needsKey && !form.apiKey && !props.editing) return void (formError.value = 'Collez votre clé API.');
    if (!form.models.length || !form.modelId.trim()) return void (formError.value = 'Ajoutez au moins un modèle.');
    if (!form.label.trim()) return void (formError.value = 'Donnez un nom à ce fournisseur.');
    saving.value = true;
    formError.value = '';
    const config = {
        modelId: form.modelId.trim(),
        models: form.models,
        ...(form.lightModelId.trim() && { lightModelId: form.lightModelId.trim() }),
        ...(form.strongModelId.trim() && { strongModelId: form.strongModelId.trim() }),
        ...(m.urlField && { [m.urlField]: form.url.trim() }),
    };
    try {
        if (props.editing) {
            await updatePersonalProvider(api, props.orgId, props.editing.id, { label: form.label, config, apiKey: form.apiKey });
            emit('saved', 'Fournisseur modifié.');
        } else {
            await addPersonalProvider(api, props.orgId, {
                kind: form.kind, label: form.label, config, apiKey: m.cloud || m.id === 'custom' ? form.apiKey || null : null,
            });
            emit('saved', 'Fournisseur ajouté.');
        }
    } catch (e) {
        formError.value = personalProviderErrorMessage(e instanceof PersonalProviderApiError ? e.code : '');
    } finally {
        saving.value = false;
    }
};
</script>

<style scoped>
.pick { border: 1px solid var(--border-color); border-radius: 0.875rem; background: var(--bg2); overflow: hidden; }
.opt {
    width: 100%; display: grid; grid-template-columns: 20px minmax(0, 1fr) auto; gap: 0.875rem; align-items: center;
    min-height: 3.625rem; padding: 0.625rem 1rem; transition: background-color .15s;
}
.opt + .opt { border-top: 1px solid var(--border-color); }
.opt:hover { background: color-mix(in srgb, var(--text) 5%, transparent); }
.opt:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
.lbl { display: flex; justify-content: space-between; align-items: baseline; gap: 0.75rem; margin-bottom: 0.5rem; font-size: 0.875rem; font-weight: 500; color: var(--text); }
.lbl em { font-style: normal; font-weight: 400; font-size: 0.8125rem; color: var(--text2); }
.lk { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.8125rem; font-weight: 500; color: var(--primary); text-align: right; }
.lk:hover { text-decoration: underline; }
.field {
    width: 100%; height: 2.75rem; padding: 0 0.875rem; border-radius: 0.75rem; border: 1px solid var(--border-color);
    background: var(--bg2); color: var(--text); font-size: 0.875rem; transition: border-color .15s, box-shadow .15s;
}
.field::placeholder, .field.key input::placeholder { color: var(--text2); }
.field:focus, .field.key:focus-within { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.field.key { display: flex; align-items: center; gap: 0.625rem; padding-right: 0.375rem; }
.field.key input { flex: 1; min-width: 0; height: 100%; background: transparent; outline: none; letter-spacing: 0.02em; }
.field.key.ok { border-color: color-mix(in srgb, var(--primary) 55%, transparent); }
.field.key.ko { border-color: rgba(248, 113, 113, .6); }
.st { display: inline-flex; align-items: center; gap: 0.375rem; flex-shrink: 0; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.help { margin-top: 0.5rem; font-size: 0.8125rem; line-height: 1.45; color: var(--text2); }
.icon-btn { width: 2rem; height: 2rem; flex-shrink: 0; border-radius: 0.5rem; display: grid; place-items: center; color: var(--text2); transition: color .15s, background-color .15s; }
.icon-btn:hover { color: var(--text); background: color-mix(in srgb, var(--text) 6%, transparent); }
.icon-btn:focus-visible, .fold:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.fold {
    width: 100%; display: flex; align-items: center; gap: 0.75rem; height: 2.875rem; padding: 0 0.875rem; border-radius: 0.75rem;
    border: 1px solid var(--border-color); font-size: 0.875rem; font-weight: 500; color: var(--text); text-align: left; transition: background-color .15s;
}
.fold:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
.consent { display: flex; gap: 0.75rem; padding: 0.875rem 1rem; border-radius: 0.75rem; cursor: pointer; background: color-mix(in srgb, var(--text) 5%, transparent); }
.opt .go { transition: transform .2s ease, color .15s; }
.opt:hover .go { transform: translateX(3px); color: var(--text); }
.chev { transition: transform .2s ease; }

/* Changement de temps : glissement court, dans le sens du parcours. */
.ap-fwd-enter-active, .ap-fwd-leave-active, .ap-back-enter-active, .ap-back-leave-active { transition: opacity .18s ease, transform .22s cubic-bezier(.2, .8, .2, 1); }
.ap-fwd-enter-from, .ap-back-leave-to { opacity: 0; transform: translateX(24px); }
.ap-fwd-leave-to, .ap-back-enter-from { opacity: 0; transform: translateX(-24px); }
/* Statut de la clé, messages, repli des paliers. */
.ap-pop-enter-active { transition: opacity .18s ease, transform .25s cubic-bezier(.34, 1.56, .64, 1); }
.ap-pop-leave-active { transition: opacity .12s ease; }
.ap-pop-enter-from { opacity: 0; transform: scale(.85); }
.ap-pop-leave-to { opacity: 0; }
.ap-fade-enter-active, .ap-fade-leave-active { transition: opacity .15s ease, transform .15s ease; }
.ap-fade-enter-from, .ap-fade-leave-to { opacity: 0; transform: translateY(-3px); }
.ap-fold-enter-active, .ap-fold-leave-active { transition: opacity .18s ease, transform .2s ease; }
.ap-fold-enter-from, .ap-fold-leave-to { opacity: 0; transform: translateY(-6px); }

/* Animations coupées (Paramètres › Apparence, ou réglage du système) : plus aucun mouvement ni fondu. */
:global(html.motion-off) .opt, :global(html.motion-off) .opt .go, :global(html.motion-off) .chev, :global(html.motion-off) .field,
:global(html.motion-off) .icon-btn, :global(html.motion-off) .fold { transition: none; }
:global(html.motion-off) .opt:hover .go { transform: none; }
:global(html.motion-off) .animate-spin { animation: none; }
</style>
