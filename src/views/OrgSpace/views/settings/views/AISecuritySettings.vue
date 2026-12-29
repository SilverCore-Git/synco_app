<template>
    <div>

        <div v-if="!embedded" class="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
            <div>
                <h1 class="text-2xl font-bold text-(--text)">Sécurité</h1>
                <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
            </div>
            <button data-setting="ai-policy-journal" type="button" class="set-btn self-start" @click="openJournal">
                <i class="bi bi-journal-text" />Journal
            </button>
        </div>

        <div v-if="loadError" class="set-panel flex items-center gap-4">
            <i class="bi bi-wifi-off text-xl text-(--text2)"></i>
            <p class="flex-1 text-sm text-(--text)">Les règles n'ont pas pu être chargées.</p>
            <button type="button" class="set-btn" @click="load">Réessayer</button>
        </div>
        <div v-else-if="loading" class="space-y-4" aria-busy="true">
            <div v-for="n in (embedded ? 1 : 2)" :key="n" class="h-28 rounded-2xl bg-(--bg2) animate-pulse"></div>
        </div>

        <!-- Intégrée (Recherche web, Fournisseurs privés, Runtime) : la page hôte porte le titre de la section. -->
        <div v-else-if="embedded" :class="layout === 'panel' ? 'space-y-4' : ''">
            <FeaturePolicyCard v-for="p in policies" :key="p.feature" :ref="el => setCardRef(p.feature, el)"
                :summary="p" :api="deps.api" :org-id="orgId" :layout="layout" @state="onState" @mode="(f, m) => emit('mode', f, m)" />
        </div>

        <!-- Page Sécurité : les règles en deux groupes, une ligne chacune. -->
        <div v-else>
            <SettingsSection v-for="g in groups" :key="g.title" :title="g.title" :desc="g.desc">
                <div class="set-list">
                    <FeaturePolicyCard v-for="p in g.policies" :key="p.feature" :ref="el => setCardRef(p.feature, el)"
                        :summary="p" :api="deps.api" :org-id="orgId" layout="row" :note="noteFor(p.feature)" @state="onState" />
                </div>
            </SettingsSection>
        </div>

        <!-- Modifications non enregistrées : Annuler ou Enregistrer, et pas de sortie de la page avant. Le message dit
             ce que le changement implique (personnes qui perdent l'accès…). -->
        <SaveUpdateOverlay v-if="!sharedSave" teleport :show="dirtyFeatures.length > 0" :saving="saving" :message="overlayMessage" :attention="unsaved.attention.value" @close="cancel" @save="saveAll" />

        <Popup :is-open="journalOpen" @close="journalOpen = false">
            <template #title>Journal des politiques</template>
            <!-- zIndex au-dessus de la Popup (2000), sinon la liste s'ouvre dessous (DropDown.vue). -->
            <div v-if="JOURNAL_FEATURES.length > 1" class="mb-3">
                <SelectMenu :model-value="journalFeature" :options="journalOptions" :z-index="2100" aria-label="Règle du journal" @update:model-value="selectJournal" />
            </div>
            <p v-if="journalError" class="text-sm text-red-500">Le journal n'a pas pu être chargé.</p>
            <ul class="space-y-2">
                <li v-for="e in events" :key="e.id" class="text-sm text-(--text) leading-snug">
                    <span class="text-(--text2) text-xs block">{{ formatDate(e.createdAt) }}</span>
                    {{ describeEvent(e) }}
                </li>
            </ul>
            <p v-if="!events.length && !journalLoading && !journalError" class="text-sm text-(--text2)">Aucun changement enregistré.</p>
            <button v-if="journalNext" type="button" class="set-btn mt-4" :disabled="journalLoading" @click="loadEvents(true)">Voir plus</button>
            <template #footer>
                <button type="button" class="primary" @click="journalOpen = false">Fermer</button>
            </template>
        </Popup>

    </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, watch, type ComponentPublicInstance } from 'vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import Popup from '@/components/Popup.vue';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import {
    listPolicies, SECURITY_SCREEN_FEATURES, listPolicyEvents,
    type PolicyAnnouncement, type PolicyEvent, type PolicyFeature, type PolicyMode, type PolicySummary,
} from '@/services/aiFeaturePolicies';
import FeaturePolicyCard from './components/FeaturePolicyCard.vue';
import SettingsSection from './components/SettingsSection.vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { personOf } from './components/policyMembers';

const toast = useToast();
const deps = runtimeDeps();
const orgId = computed(() => openedOrg.value?.id ?? '');

/**
 * Par défaut, toutes les politiques (page Sécurité). Avec `features`, seulement celles-là, sans le titre de la page
 * (`embedded`) : la page « Fournisseurs des membres » y montre la politique `personal_ai_providers`.
 */
const props = withDefaults(
    defineProps<{
        features?: readonly PolicyFeature[]; embedded?: boolean; journalFeatures?: readonly PolicyFeature[];
        /** La page hôte enregistre tout d'un coup (une seule barre) : état via `dirty`, enregistrement via `saveAll`. */
        sharedSave?: boolean;
        /** Intégrée : `panel` (le choix seul, dans un panneau) ou `row` (une rangée, dans la liste de la page hôte). */
        layout?: 'panel' | 'row';
    }>(),
    { features: undefined, embedded: false, journalFeatures: undefined, sharedSave: false, layout: 'panel' },
);
const emit = defineEmits<{ dirty: [dirty: boolean, message: string | null]; loaded: [policies: PolicySummary[]]; mode: [feature: PolicyFeature, mode: PolicyMode] }>();
const FEATURES = props.features ?? SECURITY_SCREEN_FEATURES;
/** Le journal peut couvrir plus de règles que celles réglées sur la page (Sécurité : toutes les règles de Synco AI). */
const JOURNAL_FEATURES = props.journalFeatures ?? FEATURES;
const LABELS: Record<PolicyFeature, string> = { autonomous_mode: 'Mode autonome', runtime_mode: 'Mode runtime', tool_auto_accept: 'Toujours accepter', web_access: 'Accès web', subagents: 'Sous-agents', agent_memory: 'Mémoire', personal_ai_providers: 'Fournisseurs privés', call_transcription: 'Transcription des appels', voice_note_transcription: 'Transcription des vocaux', cloud_transcription: 'Transcription dans le cloud' };

/** Les règles de la page Sécurité, en deux groupes ; une règle inconnue d'eux va dans le dernier. */
const GROUP_DEFS: Array<{ title: string; desc: string; features: readonly PolicyFeature[] }> = [
    { title: "Ce que l'agent fait seul", desc: "Pratique, mais un message piégé peut l'y pousser.", features: ['autonomous_mode', 'tool_auto_accept', 'subagents'] },
    { title: "Ce que l'agent garde", desc: "Ce qui reste d'une conversation ou d'un appel à l'autre.", features: ['agent_memory', 'call_transcription', 'voice_note_transcription'] },
];
const groups = computed(() => {
    const placed = new Set(GROUP_DEFS.flatMap(g => g.features));
    return GROUP_DEFS.map((g, i) => ({
        ...g,
        policies: policies.value.filter(p => g.features.includes(p.feature) || (i === GROUP_DEFS.length - 1 && !placed.has(p.feature))),
    })).filter(g => g.policies.length);
});

/** Runtime appairé ou non : les sous-agents ne tournent que sur lui (runtimeInternal/conversations.ts côté API). */
const runtimePaired = ref<boolean | null>(null);
const noteFor = (f: PolicyFeature) => (f === 'subagents' && runtimePaired.value === false ? "Sans effet tant qu'aucun runtime n'est appairé" : undefined);

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
/** Sous le titre : ce qui est ouvert, et à qui. */
const headline = computed(() => {
    const ps = policies.value;
    if (!ps.length) return 'Des réglages pratiques mais moins sûrs : choisissez qui peut les utiliser.';
    const all = ps.filter(p => p.mode === 'all').length;
    const lists = ps.filter(p => p.mode === 'list');
    const closed = ps.filter(p => p.mode === 'none').length;
    const open: string[] = [];
    if (all) open.push(`${plural(all, 'réglage', 'réglages')} à tout le monde`);
    if (lists.length === 1) open.push(`${open.length ? '1' : '1 réglage'} à ${plural(lists[0]!.memberCount, 'personne', 'personnes')}`);
    else if (lists.length > 1) open.push(`${open.length ? lists.length : plural(lists.length, 'réglage', 'réglages')} à une liste de personnes`);
    const head = open.length ? `Ouverts : ${open.join(', ')}.` : 'Aucun réglage ouvert.';
    return closed && open.length ? `${head} Fermés : ${closed}.` : head;
});

const policies = ref<PolicySummary[]>([]);
const loading = ref(true);
const loadError = ref(false);

const load = async () => {
    if (!orgId.value) return;
    loading.value = true;
    loadError.value = false;
    try {
        const all = await listPolicies(deps.api, orgId.value);
        policies.value = FEATURES.flatMap(f => all.filter(p => p.feature === f));
        emit('loaded', policies.value);
        if (!props.embedded) void loadRuntimePaired();
    } catch {
        loadError.value = true;
    } finally {
        loading.value = false;
    }
};
const loadRuntimePaired = async () => {
    try {
        const res = await deps.api.request('GET', `/api/orgs/${encodeURIComponent(orgId.value)}/ai/runtime`);
        const body = res.body as { runtime?: { runtimeId?: unknown } | null } | null;
        runtimePaired.value = res.status === 200 ? typeof body?.runtime?.runtimeId === 'string' : null;
    } catch {
        runtimePaired.value = null;
    }
};
onMounted(load);
watch(orgId, () => { cardStates.value = {}; void load(); });

type CardHandle = { save: () => Promise<boolean>; reset: () => void };
const cards = new Map<PolicyFeature, CardHandle>();
const setCardRef = (feature: PolicyFeature, el: Element | ComponentPublicInstance | null) => {
    if (el && 'save' in el) cards.set(feature, el as unknown as CardHandle);
    else cards.delete(feature);
};

const cardStates = ref<Partial<Record<PolicyFeature, { dirty: boolean; announcement: PolicyAnnouncement }>>>({});
const onState = (feature: PolicyFeature, dirty: boolean, announcement: PolicyAnnouncement) => {
    cardStates.value = { ...cardStates.value, [feature]: { dirty, announcement } };
};
const dirtyFeatures = computed(() => FEATURES.filter(f => cardStates.value[f]?.dirty));
const announcements = computed(() => dirtyFeatures.value
    .map(feature => ({ feature, text: cardStates.value[feature]?.announcement.text ?? null }))
    .filter((a): a is { feature: PolicyFeature; text: string } => !!a.text));

const saving = ref(false);
// Avec sharedSave, la page hôte garde la sortie de page (un seul garde, une seule barre qui secoue).
const unsaved = props.sharedSave ? { attention: ref(0) } : useUnsavedChanges(() => dirtyFeatures.value.length > 0);
/** Ce que l'enregistrement implique, en une ligne ; sinon le message par défaut de la barre. */
const overlayMessage = computed(() => (announcements.value.length ? announcements.value.map(a => a.text).join(' ') : null));
watch([() => dirtyFeatures.value.length > 0, overlayMessage], ([d, m]) => emit('dirty', d, m), { immediate: true });
const cancel = () => { for (const f of dirtyFeatures.value) cards.get(f)?.reset(); };
const saveAll = async (): Promise<boolean> => {
    saving.value = true;
    let failed = false;
    try {
        for (const f of dirtyFeatures.value) {
            const ok = await cards.get(f)?.save();
            if (ok === false) failed = true;
        }
    } finally {
        saving.value = false;
    }
    if (failed) {
        toast.show("Certaines politiques n'ont pas pu être enregistrées.", 'error');
        return false;
    }
    if (!props.sharedSave) toast.show('Politiques enregistrées.', 'success');
    await load();
    return true;
};

defineExpose({ saveAll, cancel });

const journalOpen = ref(false);
const journalFeature = ref<PolicyFeature>(JOURNAL_FEATURES[0] ?? 'autonomous_mode');
const events = ref<PolicyEvent[]>([]);
const journalNext = ref<string | null>(null);
const journalLoading = ref(false);
const journalError = ref(false);

const loadEvents = async (more = false) => {
    journalLoading.value = true;
    journalError.value = false;
    try {
        const page = await listPolicyEvents(deps.api, orgId.value, journalFeature.value, more ? journalNext.value ?? undefined : undefined);
        events.value = more ? [...events.value, ...page.events] : page.events;
        journalNext.value = page.next;
    } catch {
        journalError.value = true;
    } finally {
        journalLoading.value = false;
    }
};
const journalOptions = JOURNAL_FEATURES.map(f => ({ value: f as string, label: LABELS[f] }));
const selectJournal = (f: PolicyFeature | string) => { journalFeature.value = f as PolicyFeature; events.value = []; journalNext.value = null; void loadEvents(); };
const openJournal = () => { journalOpen.value = true; selectJournal(journalFeature.value); };

const MODE_WORD: Record<string, string> = { all: 'Tout le monde', none: 'Personne', list: 'Personne sauf…' };
const formatDate = (iso: string) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '');
const describeEvent = (e: PolicyEvent): string => {
    const actor = personOf(e.actorId).name;
    switch (e.type) {
        case 'mode_changed':
            return `${actor} a passé « ${MODE_WORD[e.fromMode ?? ''] ?? '?'} » à « ${MODE_WORD[e.toMode ?? ''] ?? '?'} »${e.removedCount ? ` (${e.removedCount} personne${e.removedCount > 1 ? 's' : ''} retirée${e.removedCount > 1 ? 's' : ''} de la liste)` : ''}.`;
        case 'member_added':
            return `${actor} a ajouté ${e.userId ? personOf(e.userId).name : 'une personne'} à la liste.`;
        case 'member_removed':
            return `${actor} a retiré ${e.userId ? personOf(e.userId).name : 'une personne'} de la liste.`;
        case 'opt_in':
            return `${actor} a activé la fonctionnalité pour lui-même.`;
        case 'opt_out':
            return `${actor} a désactivé la fonctionnalité pour lui-même.`;
        case 'revoked':
            return `${e.userId ? personOf(e.userId).name : 'Une personne'} a perdu la fonctionnalité (retrait par ${actor}).`;
        default:
            return `${actor} : ${e.type.replace(/_/g, ' ')}.`;
    }
};
</script>
