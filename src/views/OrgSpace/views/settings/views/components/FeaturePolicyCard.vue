<template>
    <!-- Une règle « qui peut » : le choix en boutons groupés, les visages de la liste dessous. Le risque complet est en
         infobulle. `row` (page Sécurité) : nom et une ligne à gauche, le choix à droite ; `panel` : le choix seul, dans
         la section qui porte déjà le titre. -->
    <div :data-setting="`ai-policy-${summary.feature}`" class="pol" :class="layout === 'row' ? 'pol-row' : 'set-panel'" :title="meta.risk">

        <div class="pol-top">
            <div v-if="layout === 'row'" class="min-w-0">
                <h3 :id="`pol-${summary.feature}`" class="flex flex-wrap items-center gap-2 text-sm font-semibold text-(--text)">{{ meta.title }}<DevId :id="summary.feature" full /></h3>
                <p class="set-sub" :class="{ 'pol-note': !!note }"><i v-if="note" class="bi bi-hdd-rack mr-1" />{{ note || meta.short }}</p>
            </div>
            <div class="set-seg" role="radiogroup" :aria-label="`Qui peut utiliser : ${meta.title}`">
                <label v-for="o in options" :key="o.mode" :class="{ 'set-seg-on': draftMode === o.mode }" :title="o.hint">
                    <input type="radio" class="sr-only" :name="`mode-${summary.feature}`" :value="o.mode" v-model="draftMode" :disabled="saving" />
                    {{ o.label }}
                </label>
            </div>
            <p v-if="layout === 'panel' && usage" class="pol-use">{{ usage }}<DevId :id="summary.feature" full class="ml-2" /></p>
        </div>

        <div v-if="draftMode === 'list'" class="mt-3.5">
            <div class="flex flex-wrap items-center gap-2">
                <span v-for="p in visibleChips" :key="p.userId" class="chip" :class="p.removed ? 'chip-removed' : ''">
                    <img :src="personOf(p.userId).avatar" alt="" class="w-6 h-6 rounded-full object-cover" />
                    <span :class="p.removed ? 'line-through' : ''">{{ $p(personOf(p.userId).name) }}</span>
                    <button v-if="!p.removed" type="button" class="chip-x" :aria-label="`Retirer ${personOf(p.userId).name}`" :disabled="saving" @click="removeChip(p.userId)"><i class="bi bi-x-lg"></i></button>
                    <button v-else type="button" class="chip-x" :aria-label="`Garder ${personOf(p.userId).name}`" :disabled="saving" @click="undoRemove(p.userId)"><i class="bi bi-arrow-counterclockwise"></i></button>
                </span>
                <button v-if="hiddenCount > 0 || listNext" type="button" class="chip chip-more" @click="toggleExpanded">
                    {{ expanded ? 'Voir moins' : `+${hiddenCount}${listNext ? '…' : ''}` }}
                </button>
                <MemberPicker :exclude="excluded" :disabled="saving" @pick="addPerson" />
            </div>
            <div v-if="expanded" class="mt-3 flex flex-wrap items-center gap-3">
                <input v-model="memberQuery" type="search" class="search" placeholder="Chercher dans la liste" autocomplete="off" :aria-label="`Chercher dans la liste : ${meta.title}`" />
                <button v-if="moreAvailable" type="button" class="chip chip-more" :disabled="loadingList" @click="loadMore">Voir la suite</button>
                <span v-if="loadingList" class="text-xs text-(--text2)">Chargement…</span>
            </div>
            <p v-if="expanded && memberQuery.trim() && !searchedChips.length && !loadingList" class="text-xs text-(--text2) mt-2">Personne ne correspond dans la liste.</p>
            <p v-if="!allChips.length" class="text-xs text-(--text2) mt-3">Aucune personne choisie : c'est équivalent à « Personne ».</p>
        </div>

        <p v-if="error" class="mt-3 text-sm text-red-500 flex items-start gap-2" role="alert"><i class="bi bi-exclamation-octagon-fill mt-0.5"></i>{{ error }}</p>
    </div>
</template>

<script setup lang="ts">
import DevId from '@/components/common/DevId.vue';
import { computed, onMounted, ref, watch } from 'vue';
import type { ApiPort } from '@/services/aiRuntime/ports';
import {
    applyPolicyChange, listPolicyMembers, policyAnnouncement, PolicyApiError,
    type PolicyAnnouncement, type PolicyFeature, type PolicyMember, type PolicyMode, type PolicySummary,
} from '@/services/aiFeaturePolicies';
import MemberPicker from './MemberPicker.vue';
import { personOf } from './policyMembers';

interface Meta {
    /** `short` : la ligne grise sous le nom (page Sécurité) ; `risk` : le détail, en infobulle. */
    title: string; short: string; risk: string; showUsage: boolean;
    all: string; none: string;
}
const METAS: Record<PolicyFeature, Meta> = {
    autonomous_mode: {
        title: 'Mode autonome', short: "Crée des salons chiffrés sans plan à valider", showUsage: true,
        risk: "L'agent crée des salons chiffrés sans plan à valider. Un message piégé pourrait lui faire créer un salon non voulu.",
        all: "Chaque membre peut l'activer pour lui", none: 'Valeur conseillée, administrateurs compris',
    },
    runtime_mode: {
        title: 'Mode runtime', short: "Confier ses clés au runtime de l'organisation", showUsage: true,
        risk: "Confier ses clés au runtime de l'organisation pour que l'agent continue de travailler quand l'app est fermée.",
        all: 'Chaque membre choisit pour lui', none: 'Personne ne peut confier ses clés',
    },
    tool_auto_accept: {
        title: '« Toujours accepter » une action', short: "Jamais pour supprimer ni envoyer hors de Synco", showUsage: false,
        risk: "Ne plus demander pour une action déjà acceptée. Jamais possible pour une suppression ou un envoi hors de Synco.",
        all: 'Valeur par défaut', none: 'Chaque action se valide',
    },
    web_access: {
        title: "Accès web de l'agent", short: "Chercher sur internet et lire des pages publiques", showUsage: true,
        risk: "L'agent cherche sur internet et lit des pages publiques. Les recherches sortent de Synco vers le service de recherche, et une page lue peut contenir des consignes piégées. Chaque personne autorisée l'active elle-même, après un avertissement.",
        all: "Chaque membre peut l'activer pour lui", none: 'Valeur conseillée, administrateurs compris',
    },
    subagents: {
        title: 'Sous-agents', short: "Confie des sous-tâches à d'autres agents", showUsage: false,
        risk: "L'agent confie des sous-tâches à d'autres instances de lui-même.",
        all: 'Chaque membre peut en profiter', none: 'Aucune sous-tâche déléguée',
    },
    agent_memory: {
        title: "Mémoire de l'agent", short: "Souvenirs chiffrés d'une conversation à l'autre", showUsage: false,
        risk: "L'agent garde des souvenirs chiffrés d'une conversation à l'autre.",
        all: 'Chaque membre peut en profiter', none: 'Aucun souvenir conservé',
    },
    personal_ai_providers: {
        title: 'Fournisseurs IA privés', short: "Brancher sa propre clé ou son propre serveur IA", showUsage: false,
        risk: "Un membre branche sa propre clé ou son propre serveur IA. Ses conversations partent chez ce fournisseur, hors de votre choix ; vous voyez les fournisseurs ajoutés, jamais les clés, et vous pouvez les bloquer.",
        all: 'Chaque membre peut ajouter les siens', none: 'Valeur conseillée, administrateurs compris',
    },
    call_transcription: {
        title: 'Transcription des appels', short: "Sur l'appareil, chiffrée, avec l'accord de chacun", showUsage: false,
        risk: "Dans un salon vocal chiffré, chaque personne peut faire transcrire sa propre voix, après son accord pour chaque appel. Par défaut la transcription se fait sur son appareil ; si vous permettez un autre moteur (page Transcription), sa carte d'accord dit où part sa voix. Le texte, chiffré de bout en bout, est rangé dans un dossier réservé aux personnes présentes. Aucun audio n'est conservé.",
        all: 'Chaque membre peut démarrer une transcription', none: 'Aucune transcription possible',
    },
    voice_note_transcription: {
        title: 'Transcription des messages vocaux', short: "Sur l'appareil de la personne qui écoute", showUsage: false,
        risk: "Sous chaque message vocal reçu, un bouton « Transcrire » met la voix en texte. Par défaut la transcription se fait sur l'appareil de la personne qui l'a demandée (sinon par le moteur permis pour les vocaux, page Transcription) ; le texte reste affiché chez elle seule.",
        all: 'Chaque membre peut transcrire les vocaux reçus', none: 'Aucun bouton « Transcrire »',
    },
    cloud_transcription: {
        title: 'Transcription dans le cloud', short: "La voix part chez un fournisseur cloud", showUsage: false,
        risk: "Avec un fournisseur cloud activé (page Transcription), la voix de la personne est envoyée, par le serveur de Synco, à ce fournisseur, hors du chiffrement de bout en bout. Rien n'est conservé par Synco ; le fournisseur la traite selon sa politique. Chaque appel demande encore l'accord de la personne, qui voit le nom du fournisseur.",
        all: 'Chaque membre peut transcrire dans le cloud', none: 'Valeur conseillée : seuls les moteurs sur l\'appareil ou de l\'organisation',
    },
};

/** `note` : remplace la ligne grise (ex. « Sans effet tant qu'aucun runtime n'est appairé »), texte seulement. */
const props = withDefaults(defineProps<{ summary: PolicySummary; api: ApiPort; orgId: string; note?: string; layout?: 'row' | 'panel' }>(), { note: undefined, layout: 'panel' });
const emit = defineEmits<{ state: [feature: PolicyFeature, dirty: boolean, announcement: PolicyAnnouncement]; mode: [feature: PolicyFeature, mode: PolicyMode] }>();

const meta = computed(() => METAS[props.summary.feature]);
const options = computed<Array<{ mode: PolicyMode; label: string; hint: string }>>(() => [
    { mode: 'all', label: 'Tout le monde', hint: meta.value.all },
    { mode: 'none', label: 'Personne', hint: meta.value.none },
    { mode: 'list', label: 'Personne sauf…', hint: 'Seulement les personnes choisies' },
]);

const draftMode = ref<PolicyMode>(props.summary.mode);
// Le choix en cours, pour une page qui en dépend (Runtime : « Personne » coupe aussi le mode runtime).
watch(draftMode, (m) => emit('mode', props.summary.feature, m));
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;
/** À droite du choix (mise en page `panel`) : qui l'utilise, ou combien de personnes sont autorisées. */
const usage = computed(() => {
    const s = props.summary;
    if (s.mode === 'none' || draftMode.value === 'none') return '';
    if (meta.value.showUsage) return `${plural(s.enabledCount, "l'utilise", "l'utilisent")} sur ${s.memberCount.toLocaleString('fr-FR')}`;
    return plural(s.memberCount, 'personne autorisée', 'personnes autorisées');
});
const loaded = ref<PolicyMember[]>([]);
const listNext = ref<string | null>(null);
const loadingList = ref(false);
const added = ref<string[]>([]);
const removed = ref<Set<string>>(new Set());
const expanded = ref(false);
const saving = ref(false);
const error = ref('');

const CHIPS_FOLDED = 5;

/** Usage connu de chaque personne vue (page de la liste ou résultat de recherche) : alimente l'annonce. */
const known = ref<Map<string, boolean>>(new Map());
const memberQuery = ref('');
const searched = ref<PolicyMember[]>([]);
const searchNext = ref<string | null>(null);
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;

const remember = (members: PolicyMember[]) => { for (const m of members) known.value.set(m.userId, m.enabled); };

const loadPage = async (after?: string) => {
    loadingList.value = true;
    try {
        const page = await listPolicyMembers(props.api, props.orgId, props.summary.feature, { after, limit: 100 });
        remember(page.members);
        loaded.value = after ? [...loaded.value, ...page.members] : page.members;
        listNext.value = page.next;
    } catch {
        error.value = 'La liste des personnes n\'a pas pu être chargée.';
    } finally {
        loadingList.value = false;
    }
};

/** Recherche CÔTÉ SERVEUR (`?q=`) dans la liste : jamais la liste entière chargée pour filtrer. */
const runSearch = async (after?: string) => {
    const q = memberQuery.value.trim();
    const seq = ++searchSeq;
    if (!q) { searched.value = []; searchNext.value = null; return; }
    loadingList.value = true;
    try {
        const page = await listPolicyMembers(props.api, props.orgId, props.summary.feature, { q, after, limit: 20 });
        if (seq !== searchSeq) return;
        remember(page.members);
        searched.value = after ? [...searched.value, ...page.members] : page.members;
        searchNext.value = page.next;
    } catch {
        if (seq === searchSeq) error.value = 'La recherche dans la liste a échoué.';
    } finally {
        if (seq === searchSeq) loadingList.value = false;
    }
};
watch(memberQuery, () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { void runSearch(); }, 300); });

const reset = () => {
    memberQuery.value = '';
    searched.value = [];
    searchNext.value = null;
    known.value = new Map();
    draftMode.value = props.summary.mode;
    added.value = [];
    removed.value = new Set();
    expanded.value = false;
    error.value = '';
    loaded.value = [];
    listNext.value = null;
    if (props.summary.mode === 'list') void loadPage();
};
onMounted(reset);
watch(() => props.summary, reset);

const allChips = computed(() => [
    ...loaded.value.map(m => ({ userId: m.userId, removed: removed.value.has(m.userId) })),
    ...added.value.filter(id => !loaded.value.some(m => m.userId === id)).map(userId => ({ userId, removed: false })),
]);
const searchedChips = computed(() => searched.value.map(m => ({ userId: m.userId, removed: removed.value.has(m.userId) })));
const visibleChips = computed(() => {
    if (!expanded.value) return allChips.value.slice(0, CHIPS_FOLDED);
    return memberQuery.value.trim() ? searchedChips.value : allChips.value;
});
const moreAvailable = computed(() => (memberQuery.value.trim() ? !!searchNext.value : !!listNext.value));
const loadMore = () => { if (memberQuery.value.trim()) void runSearch(searchNext.value ?? undefined); else if (listNext.value) void loadPage(listNext.value); };
const hiddenCount = computed(() => Math.max(0, allChips.value.length - CHIPS_FOLDED));
const excluded = computed(() => new Set(allChips.value.filter(c => !c.removed).map(c => c.userId)));

const toggleExpanded = () => {
    expanded.value = !expanded.value;
    if (!expanded.value) memberQuery.value = '';
};

const addPerson = (userId: string) => {
    if (removed.value.has(userId)) return undoRemove(userId);
    if (!added.value.includes(userId)) added.value = [...added.value, userId];
};
const removeChip = (userId: string) => {
    if (added.value.includes(userId)) { added.value = added.value.filter(i => i !== userId); return; }
    removed.value = new Set(removed.value).add(userId);
};
const undoRemove = (userId: string) => {
    const next = new Set(removed.value);
    next.delete(userId);
    removed.value = next;
};

const dirty = computed(() => draftMode.value !== props.summary.mode
    || (draftMode.value === 'list' && (added.value.length > 0 || removed.value.size > 0)));

const announcement = computed<PolicyAnnouncement>(() => policyAnnouncement({
    feature: props.summary.feature,
    currentMode: props.summary.mode,
    nextMode: draftMode.value,
    enabledCount: props.summary.enabledCount,
    removed: [...removed.value].map(id => ({ name: personOf(id).name, enabled: known.value.get(id) ?? false })),
    addedCount: added.value.length,
}));

watch([dirty, announcement], () => emit('state', props.summary.feature, dirty.value, announcement.value), { immediate: true });

const ERROR_TEXT: Record<string, string> = {
    forbidden: "Vous n'avez pas le droit de modifier cette politique.",
    feature_reserved: "Cette fonctionnalité n'est pas encore disponible.",
    list_too_large: 'Choisissez au plus 100 personnes pour passer en liste ; vous pourrez en ajouter ensuite.',
    policy_not_list: "La liste n'est modifiable que dans le mode « Personne sauf… ».",
    rate_limited: 'Trop de modifications, réessayez dans un instant.',
};

/** Enregistre ; en cas d'erreur la carte garde le choix et l'affiche en ligne. */
const save = async (): Promise<boolean> => {
    if (!dirty.value) return true;
    saving.value = true;
    error.value = '';
    try {
        await applyPolicyChange(props.api, props.orgId, props.summary.feature, {
            currentMode: props.summary.mode, nextMode: draftMode.value, added: added.value, removed: [...removed.value],
        });
        return true;
    } catch (e) {
        error.value = e instanceof PolicyApiError ? (ERROR_TEXT[e.code] ?? "L'enregistrement a échoué. Rien n'a été perdu : réessayez.") : "L'enregistrement a échoué. Réessayez.";
        return false;
    } finally {
        saving.value = false;
    }
};

defineExpose({ save, reset, dirty });
</script>

<style scoped>
/* Pas d'overflow: hidden : le menu « Ajouter une personne » (MemberPicker, en absolu) dépasse du panneau. */
.pol-row { padding: 0.875rem 1.25rem; }
.pol-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1.5rem; }
.pol-row .pol-top > .min-w-0 { flex: 1 1 16rem; }
.pol-use { display: inline-flex; align-items: center; font-size: 0.8125rem; color: var(--text2); font-variant-numeric: tabular-nums; }
.pol-note { white-space: normal; }
.chip {
    display: inline-flex; align-items: center; gap: 0.5rem; height: 2rem; padding: 0 0.625rem 0 0.25rem;
    border-radius: 999px; font-size: 0.8125rem; font-weight: 500; color: var(--text);
    background: var(--bg); border: 1px solid var(--border-color);
}
.chip-removed { color: #dc2626; border-color: rgb(220 38 38 / 0.4); background: rgb(220 38 38 / 0.07); }
.search { height: 2rem; padding: 0 0.8rem; border-radius: 999px; font-size: 0.8rem; background: var(--bg); border: 1px solid var(--border-color); color: var(--text); outline: none; min-width: 12rem; }
.search:focus { border-color: var(--primary); }
.chip-more { padding: 0 0.8rem; color: var(--primary); font-weight: 600; }
.chip-x { color: var(--text2); font-size: 0.7rem; padding: 0.15rem; border-radius: 999px; }
.chip-x:hover:not(:disabled) { color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); }
</style>
