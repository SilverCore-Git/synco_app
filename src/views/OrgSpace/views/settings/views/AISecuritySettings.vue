<template>
    <div class="space-y-6">

        <div v-if="!embedded" class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
                <h1 class="text-2xl font-bold text-(--text)">Sécurité</h1>
                <p class="mt-2 text-sm text-(--text2) max-w-2xl">Des réglages pratiques mais moins sûrs. Choisissez qui peut les utiliser ; chaque personne les active ensuite elle-même, après un avertissement.</p>
            </div>
            <button data-setting="ai-policy-journal" type="button" class="default flex items-center gap-2 whitespace-nowrap self-start sm:self-auto" @click="openJournal">
                <i class="bi bi-journal-text" />Journal
            </button>
        </div>

        <div v-if="loadError" class="p-5 rounded-2xl bg-(--bg2) border border-(--border-color) flex items-center gap-4">
            <i class="bi bi-wifi-off text-xl text-(--text2)"></i>
            <p class="flex-1 text-sm text-(--text)">Les politiques n'ont pas pu être chargées.</p>
            <button class="default px-4 py-2 rounded-xl text-sm font-medium" @click="load">Réessayer</button>
        </div>
        <div v-else-if="loading" class="space-y-4" aria-busy="true">
            <div v-for="n in Math.min(FEATURES.length, 3)" :key="n" class="h-44 rounded-2xl bg-(--bg2) animate-pulse"></div>
        </div>

        <template v-else>
            <FeaturePolicyCard
                v-for="p in policies" :key="p.feature" :ref="el => setCardRef(p.feature, el)"
                :summary="p" :api="deps.api" :org-id="orgId" :note="p.feature === 'web_access' && props.webNote ? webNote : undefined" @state="onState" />

            <p v-if="embedded" class="text-xs text-(--text2) flex items-center gap-2">
                <i class="bi bi-journal-text"></i>
                Chaque changement est inscrit au journal, gardé un an.
                <button type="button" class="text-(--primary) font-semibold hover:underline" @click="openJournal">Voir le journal</button>
            </p>
        </template>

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
            <button v-if="journalNext" class="default mt-4 px-4 py-2 rounded-xl text-sm font-medium" :disabled="journalLoading" @click="loadEvents(true)">Voir plus</button>
            <template #footer>
                <button class="primary px-6 py-2.5 rounded-xl text-sm font-medium" @click="journalOpen = false">Fermer</button>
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
    fetchMyFeatures, listPolicies, SECURITY_SCREEN_FEATURES, listPolicyEvents, webProviderLabel,
    type PolicyAnnouncement, type WebProvider, type PolicyEvent, type PolicyFeature, type PolicySummary,
} from '@/services/aiFeaturePolicies';
import FeaturePolicyCard from './components/FeaturePolicyCard.vue';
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
        /** Précision sur le service de recherche dans la carte Accès web ; inutile sur la page Recherche web, qui le montre. */
        webNote?: boolean;
    }>(),
    { features: undefined, embedded: false, journalFeatures: undefined, sharedSave: false, webNote: true },
);
const emit = defineEmits<{ dirty: [dirty: boolean, message: string | null] }>();
const FEATURES = props.features ?? SECURITY_SCREEN_FEATURES;
/** Le journal peut couvrir plus de règles que celles réglées sur la page (Sécurité : toutes les règles de Synco AI). */
const JOURNAL_FEATURES = props.journalFeatures ?? FEATURES;
const LABELS: Record<PolicyFeature, string> = { autonomous_mode: 'Mode autonome', runtime_mode: 'Mode runtime', tool_auto_accept: 'Toujours accepter', web_access: 'Accès web', subagents: 'Sous-agents', agent_memory: 'Mémoire', personal_ai_providers: 'Fournisseurs privés', call_transcription: 'Transcription des appels' };

/**
 * Service de recherche de l'org (`GET /me`, champ `provider`) : celui du runtime actif, sinon celui relié dans
 * Paramètres > Synco AI. L'ouvrir revient à l'accepter comme sous-traitant (12 §11.3, catalogue L14 §8.9).
 */
const webProvider = ref<WebProvider | null | undefined>(undefined);
/** Chemin des recherches : le runtime actif de l'org s'il y en a un, sinon le service relié par l'org (via l'API de Synco). */
const webVia = ref<'runtime' | 'api' | null>(null);
const webNote = computed(() => {
    if (webProvider.value === undefined) return undefined;
    if (webVia.value === 'api' && webProvider.value) {
        const name = webProviderLabel(webProvider.value);
        return `Les recherches partent chez ${name}, le service que votre organisation a relié avec sa propre clé (Paramètres > Synco AI, Recherche sur le web). Synco les transmet sans les enregistrer ; les pages lues voient l'adresse de Synco, jamais celle des membres. Ouvrir l'accès web revient à accepter ${name} comme sous-traitant de votre organisation. Si vous installez un runtime, les recherches passeront uniquement par lui.`;
    }
    if (webVia.value === 'runtime' && webProvider.value === null) return "Votre runtime n'a déclaré aucun service de recherche : tant qu'il n'en a pas, l'agent ne peut pas chercher sur internet, même autorisé.";
    if (webProvider.value === null) return "Aucun service de recherche n'est relié : choisissez-en un dans Paramètres > Synco AI, Recherche sur le web. D'ici là, l'agent ne peut pas chercher sur internet, même autorisé.";
    return `Les recherches partent chez ${webProviderLabel(webProvider.value)}, choisi dans la configuration de votre runtime. Ouvrir l'accès web revient à l'accepter comme sous-traitant de votre organisation (son contrat de traitement des données est à signer par vous).`;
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
        // Lecture du service sans bloquer les cartes : en cas d'échec, pas de précision affichée.
        void fetchMyFeatures(deps.api, orgId.value)
            .then(f => {
                const web = f.find(x => x.feature === 'web_access');
                webProvider.value = web?.provider ?? null;
                webVia.value = web?.via ?? null;
            })
            .catch(() => { webProvider.value = undefined; });
    } catch {
        loadError.value = true;
    } finally {
        loading.value = false;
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
