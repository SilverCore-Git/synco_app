<template>
    <div ref="root" class="rp" :class="`is-${mode}`">
        <!-- Pièces jointes du prochain message -->
        <ul v-if="mode !== 'button' && (draft.refs.length || draft.excerpt)" class="rp-chips" aria-label="Ressources jointes au prochain message">
            <li v-for="r in draft.refs" :key="r.kind + r.id" class="rp-chip" :title="RESOURCE_LABEL[r.kind] + ' : ' + (r.name || r.id)">
                <i class="bi" :class="ICON[r.kind]"></i>
                <span class="truncate">{{ r.name || r.id }}</span>
                <button type="button" class="rp-x" :aria-label="`Retirer ${r.name || r.id}`" @click="removeRef(scope, r.kind, r.id)"><i class="bi bi-x-lg"></i></button>
            </li>
            <li v-if="draft.excerpt" class="rp-chip is-dm" :title="`Extrait figé de vos messages privés avec ${draft.excerpt.peerName || 'cette personne'}`">
                <i class="bi bi-envelope-paper"></i>
                <span class="truncate">{{ draft.excerpt.messages.length }} message{{ draft.excerpt.messages.length > 1 ? 's' : '' }} privé{{ draft.excerpt.messages.length > 1 ? 's' : '' }} · {{ draft.excerpt.peerName || 'MP' }}</span>
                <button type="button" class="rp-x" aria-label="Retirer l'extrait de messages privés" @click="setExcerpt(scope, null)"><i class="bi bi-x-lg"></i></button>
            </li>
        </ul>

        <button v-if="mode !== 'chips'" type="button" class="rp-open" :class="{ 'is-on': open }" :disabled="disabled" :aria-expanded="open" aria-haspopup="dialog" :title="`Joindre un salon, un fichier ou une tâche${total ? ` (${total}/${MAX_RESOURCES})` : ''}`" aria-label="Joindre" @click="toggle">
            <i class="bi bi-paperclip"></i><span v-if="mode === 'all'">Joindre</span>
            <span v-if="draftCount" class="rp-count">{{ draftCount }}</span>
        </button>

        <div v-if="mode !== 'chips' && open" class="rp-panel" :class="{ 'is-down': placement === 'down' }" role="dialog" aria-label="Joindre une ressource" @keydown.esc.stop="close">
            <DmExcerptWarning
                v-if="pending"
                :peer-name="pending.peer.name"
                :provider-name="providerLabel"
                :count="pending.count"
                :trimmed="pending.trimmed"
                @cancel="pending = null"
                @confirm="confirmExcerpt" />

            <template v-else>
                <div class="rp-tabs" role="tablist">
                    <button v-for="t in tabs" :key="t.id" type="button" role="tab" class="rp-tab" :class="{ 'is-on': tab === t.id }" :aria-selected="tab === t.id" @click="selectTab(t.id)">
                        <i class="bi" :class="t.icon"></i> {{ t.label }}
                    </button>
                </div>

                <label class="rp-search">
                    <i class="bi bi-search"></i>
                    <input ref="field" v-model="query" type="search" autocomplete="off" :placeholder="placeholder" :aria-label="placeholder" @input="onInput" @keydown.enter.prevent />
                </label>

                <p v-if="tab === 'dm'" class="rp-note"><i class="bi bi-shield-lock"></i> Un message privé n'est jamais joint comme référence : seule une copie figée de l'extrait choisi entre dans la conversation.</p>

                <p v-if="error" class="rp-msg is-error" role="alert">{{ error }}</p>
                <p v-else-if="loading" class="rp-msg" role="status">Recherche…</p>
                <p v-else-if="query.trim().length < minQuery" class="rp-msg">Tapez au moins {{ minQuery }} caractères pour chercher.</p>

                <ul v-else-if="tab !== 'dm'" class="rp-list">
                    <li v-for="h in hits" :key="h.kind + h.id">
                        <button type="button" class="rp-row" :disabled="isPinned(h)" @click="pick(h)">
                            <i class="bi" :class="ICON[h.kind]"></i>
                            <span class="min-w-0"><span class="block truncate font-semibold">{{ h.name }}</span><span v-if="h.subtitle" class="block truncate text-(--text2) text-xs">{{ h.subtitle }}</span></span>
                            <i v-if="isPinned(h)" class="bi bi-check2 ml-auto text-(--primary)"></i>
                        </button>
                    </li>
                    <li v-if="!hits.length" class="rp-msg">Aucun résultat.</li>
                    <li v-if="more" class="rp-msg">D'autres résultats existent : affinez la recherche.</li>
                </ul>

                <ul v-else class="rp-list">
                    <li v-for="p in peers" :key="p.id">
                        <button type="button" class="rp-row" :disabled="loadingPeer === p.id" @click="pickPeer(p)">
                            <i class="bi bi-person"></i>
                            <span class="min-w-0"><span class="block truncate font-semibold">{{ p.name }}</span><span v-if="p.subtitle" class="block truncate text-(--text2) text-xs">{{ p.subtitle }}</span></span>
                            <span class="ml-auto text-xs text-(--text2)">{{ loadingPeer === p.id ? 'Lecture…' : 'Derniers messages' }}</span>
                        </button>
                    </li>
                    <li v-if="!peers.length" class="rp-msg">Aucune personne trouvée.</li>
                </ul>

                <p v-if="refusal" class="rp-msg is-error" role="alert">{{ refusal }}</p>
            </template>
        </div>
    </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import DmExcerptWarning from './DmExcerptWarning.vue';
import { AttachmentsError, DM_COPY_WARNING_VERSION, MAX_RESOURCES, RESOURCE_LABEL, buildDmExcerpt, previewDmExcerpt, type ResourceKind } from '@/services/aiRuntime/conversation/attachments';
import { addRef, draftOf, removeRef, setExcerpt, totalResources } from '@/services/aiRuntime/conversation/attachmentsDraft';
import { searchResources, TAB_TYPES, type ResourceHit, type SearchTab } from '@/services/aiRuntime/conversation/resourceSearch';
import { LOAD_LIMIT, PEER_MIN_QUERY, type DmPeer, type DmSource } from '@/services/aiRuntime/conversation/dmSource';
import { createRealDmSource } from '@/services/aiRuntime/conversation/dmSourceReal';
import { watchDraftLifecycle } from '@/services/aiRuntime/conversation/draftLifecycle';
import { providerNameOfOrg } from '@/services/aiRuntime/conversation/attachments';
import { openedOrg } from '@/assets/var';
import { AI_PROVIDERS } from '@/services/aiProviders';

/**
 * « Joindre » : sélecteur de ressources du composeur (15 §3.2, §3.6). Écrit dans le brouillon de la conversation
 * (`scope`) ; `useRuntimeConversation.send` le lit à l'envoi. Recherche serveur sur métadonnées, jamais de liste complète.
 */
const props = withDefaults(defineProps<{
    /** Identifiant de la conversation, ou null tant qu'elle n'existe pas. */
    scope: string | null;
    orgId: string;
    /** Nom du fournisseur de la conversation, cité dans l'avertissement des MP (par défaut : celui de l'org, jamais la config locale). */
    providerName?: string;
    disabled?: boolean;
    placement?: 'up' | 'down';
    /** Source des MP, injectable pour les tests. */
    dmSource?: DmSource;
    /**
     * `all` : puces et bouton ; `chips` : puces seules (au-dessus du champ) ; `button` : bouton et panneau seuls
     * (barre d'outils du composeur, le panneau s'ancre alors au composeur entier).
     */
    mode?: 'all' | 'chips' | 'button';
    /** Extrait de messages privés : seulement sur le runtime, qui le reçoit par son canal chiffré. */
    allowDm?: boolean;
}>(), { providerName: undefined, disabled: false, placement: 'up', mode: 'all', allowDm: true });

type Tab = SearchTab | 'dm';
const TABS: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'thread', label: TAB_TYPES.thread.label, icon: 'bi-chat-left-text' },
    { id: 'file', label: TAB_TYPES.file.label, icon: 'bi-file-earmark' },
    { id: 'task', label: TAB_TYPES.task.label, icon: 'bi-check2-square' },
    { id: 'dm', label: 'Messages privés', icon: 'bi-envelope' },
];
const ICON: Record<ResourceKind, string> = {
    thread: 'bi-chat-left-text', space: 'bi-grid', file: 'bi-file-earmark-text', folder: 'bi-folder2', task: 'bi-check2-square', event: 'bi-calendar-event', report: 'bi-graph-up',
};

const tabs = computed(() => (props.allowDm ? TABS : TABS.filter(t => t.id !== 'dm')));
const draft = computed(() => draftOf(props.scope));
const draftCount = computed(() => draft.value.refs.length + (draft.value.excerpt ? 1 : 0));
const total = computed(() => totalResources(draft.value));
const root = ref<HTMLElement | null>(null);
const field = ref<HTMLInputElement | null>(null);
const open = ref(false);
const tab = ref<Tab>('thread');
const query = ref('');
const hits = ref<ResourceHit[]>([]);
const more = ref(false);
const peers = ref<DmPeer[]>([]);
const loading = ref(false);
const error = ref('');
const refusal = ref('');
const loadingPeer = ref<string | null>(null);
const pending = ref<{ peer: DmPeer; count: number; trimmed: boolean; lines: Awaited<ReturnType<DmSource['loadLines']>> } | null>(null);

const minQuery = computed(() => (tab.value === 'dm' ? PEER_MIN_QUERY : 1));
const placeholder = computed(() => (tab.value === 'dm' ? 'Chercher une personne…' : `Chercher parmi les ${TAB_TYPES[tab.value as SearchTab].label.toLowerCase()}…`));
watchDraftLifecycle();
const providerLabel = computed(() => props.providerName ?? providerNameOfOrg(openedOrg.value as never, Object.fromEntries(AI_PROVIDERS.map(p => [p.id, p.name]))));
const dm = computed(() => props.dmSource ?? createRealDmSource());

let timer: ReturnType<typeof setTimeout> | null = null;
let controller: AbortController | null = null;
let seq = 0;

const isPinned = (h: ResourceHit): boolean => draft.value.refs.some(r => r.kind === h.kind && r.id === h.id);

function toggle(): void { open.value ? close() : openPanel(); }
function openPanel(): void { open.value = true; void nextTick(() => field.value?.focus()); }
function close(): void { open.value = false; pending.value = null; refusal.value = ''; }
function selectTab(t: Tab): void { tab.value = t; query.value = ''; hits.value = []; peers.value = []; error.value = ''; refusal.value = ''; void nextTick(() => field.value?.focus()); }

function onInput(): void {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void run(), 250);
}

async function run(): Promise<void> {
    const q = query.value.trim();
    const mine = ++seq;
    controller?.abort();
    error.value = '';
    if (q.length < minQuery.value) { hits.value = []; peers.value = []; loading.value = false; return; }
    if (tab.value === 'dm') { peers.value = dm.value.searchPeers(q); return; }
    controller = new AbortController();
    loading.value = true;
    try {
        const r = await searchResources(props.orgId, tab.value, q, controller.signal);
        if (mine !== seq) return;
        hits.value = r.hits; more.value = r.more;
    } catch (e) {
        if (mine === seq && (e as Error).name !== 'AbortError') error.value = 'La recherche a échoué.';
    } finally {
        if (mine === seq) loading.value = false;
    }
}

function refuse(e: unknown): void {
    refusal.value = e instanceof AttachmentsError && e.code === 'too_many_refs'
        ? 'Au plus 5 ressources par message.'
        : e instanceof AttachmentsError && e.code === 'too_many_resources'
            ? `Au plus ${MAX_RESOURCES} ressources par conversation.`
            : "Cette ressource ne peut pas être jointe.";
}

function pick(h: ResourceHit): void {
    refusal.value = '';
    try { addRef(props.scope, { kind: h.kind, id: h.id, name: h.name }); } catch (e) { refuse(e); }
}

async function pickPeer(p: DmPeer): Promise<void> {
    refusal.value = '';
    loadingPeer.value = p.id;
    try {
        const lines = await dm.value.loadLines(p.id, LOAD_LIMIT);
        // Seulement le décompte pour l'avertissement : aucun extrait n'est construit avant « J'ai compris ».
        const { count, trimmed } = previewDmExcerpt(lines);
        if (count === 0) throw new AttachmentsError('empty_excerpt');
        pending.value = { peer: p, count, trimmed, lines };
    } catch (e) {
        refusal.value = e instanceof AttachmentsError && e.code === 'empty_excerpt'
            ? 'Aucun message lisible dans ce message privé.'
            : 'Les messages privés n\'ont pas pu être lus (chiffrement verrouillé ?).';
    } finally {
        loadingPeer.value = null;
    }
}

function confirmExcerpt(): void {
    const p = pending.value;
    if (!p) return;
    try {
        // `warningAccepted` n'est vrai qu'ici, après « Copier » : le bouton de l'avertissement reste inactif tant que la case n'est pas cochée.
        const { excerpt } = buildDmExcerpt({ dmId: p.peer.id, peerId: p.peer.id, peerName: p.peer.name, lines: p.lines, range: { last: LOAD_LIMIT }, warningAccepted: true });
        setExcerpt(props.scope, excerpt);
        try { localStorage.setItem('dmCopyWarningVersion', String(DM_COPY_WARNING_VERSION)); } catch { /* stockage indisponible : sans effet */ }
        pending.value = null;
        close();
    } catch (e) { pending.value = null; refuse(e); }
}

function onDocClick(ev: MouseEvent): void { if (open.value && root.value && !root.value.contains(ev.target as Node)) close(); }
onMounted(() => document.addEventListener('mousedown', onDocClick));
onBeforeUnmount(() => { document.removeEventListener('mousedown', onDocClick); if (timer) clearTimeout(timer); controller?.abort(); });
watch(() => props.scope, () => { pending.value = null; });
watch(() => props.allowDm, allow => { if (!allow && tab.value === 'dm') selectTab('thread'); });
</script>

<style scoped>
.rp { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; min-width: 0; }
.rp-chips { display: contents; list-style: none; margin: 0; padding: 0; }
.rp-chip { display: inline-flex; align-items: center; gap: 0.35rem; max-width: 14rem; height: 1.75rem; padding: 0 0.2rem 0 0.55rem; border-radius: 0.6rem; font-size: 0.72rem; color: var(--text); background: color-mix(in srgb, var(--primary) 9%, transparent); border: 1px solid color-mix(in srgb, var(--primary) 25%, transparent); }
.rp-chip.is-dm { background: color-mix(in srgb, #f59e0b 12%, transparent); border-color: color-mix(in srgb, #f59e0b 40%, transparent); }
.rp-x { display: grid; place-items: center; width: 1.35rem; height: 1.35rem; border-radius: 0.45rem; font-size: 0.6rem; color: var(--text2); flex-shrink: 0; }
.rp-x:hover { color: var(--text); background: color-mix(in srgb, var(--text) 10%, transparent); }
.rp-open { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; height: 2rem; min-width: 2rem; padding: 0 0.55rem; border-radius: 0.6rem; font-size: 0.75rem; font-weight: 600; color: var(--text2); transition: background-color 0.15s, color 0.15s; }
.rp-open .bi { font-size: 0.95rem; }
.rp-open:hover:not(:disabled), .rp-open.is-on { color: var(--text); background: color-mix(in srgb, var(--text) 9%, transparent); }
.rp-open.is-on { color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
.rp-open:disabled { opacity: 0.45; cursor: not-allowed; }
.rp-count { min-width: 1.1rem; padding: 0 0.3rem; border-radius: 999px; font-size: 0.66rem; font-weight: 700; line-height: 1.1rem; text-align: center; color: var(--primary); background: color-mix(in srgb, var(--primary) 16%, transparent); }
/* Barre d'outils : le panneau s'ancre au composeur (positionné) et en prend la largeur, plafonnée. */
.rp.is-button { position: static; }
.rp.is-button .rp-panel { left: 0; right: auto; width: min(100%, 28rem); max-height: min(22rem, 60vh); }
.rp-panel { position: absolute; z-index: 40; left: 0; bottom: calc(100% + 0.5rem); width: min(26rem, calc(100vw - 2rem)); max-height: min(30rem, 70vh); overflow-y: auto; display: flex; flex-direction: column; gap: 0.5rem; padding: 0.6rem; border-radius: 1.1rem; background: var(--bg); border: 1px solid var(--border-color); box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.45); }
.rp-panel.is-down { bottom: auto; top: calc(100% + 0.5rem); }
.rp-tabs { display: flex; gap: 0.25rem; overflow-x: auto; }
.rp-tab { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.4rem 0.65rem; border-radius: 0.7rem; font-size: 0.74rem; font-weight: 600; white-space: nowrap; color: var(--text2); transition: background-color 0.15s, color 0.15s; }
.rp-tab:hover { color: var(--text); background: color-mix(in srgb, var(--text) 7%, transparent); }
.rp-tab.is-on { color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
.rp-search { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.7rem; border-radius: 0.85rem; background: var(--bg2); border: 1px solid var(--border-color); color: var(--text2); transition: border-color 0.15s; }
.rp-search:focus-within { border-color: color-mix(in srgb, var(--primary) 60%, transparent); }
.rp-search input { flex: 1; min-width: 0; background: transparent; outline: none; font-size: 0.85rem; color: var(--text); }
.rp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15rem; }
.rp-row { width: 100%; display: flex; align-items: center; gap: 0.6rem; padding: 0.5rem 0.65rem; border-radius: 0.8rem; text-align: left; font-size: 0.8rem; color: var(--text); transition: background-color 0.15s, transform 0.15s; }
.rp-row:hover:not(:disabled) { background: color-mix(in srgb, var(--primary) 9%, transparent); transform: translateX(2px); }
.rp-row:disabled { opacity: 0.6; cursor: default; }
.rp-msg { padding: 0.4rem 0.65rem; font-size: 0.74rem; color: var(--text2); list-style: none; }
.rp-msg.is-error { color: #ef4444; }
.rp-note { display: flex; gap: 0.5rem; padding: 0.5rem 0.65rem; border-radius: 0.8rem; font-size: 0.72rem; line-height: 1.45; color: var(--text2); background: color-mix(in srgb, #f59e0b 9%, transparent); }
:is(button, input):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .rp-row, .rp-tab, .rp-open { transition: none; } .rp-row:hover:not(:disabled) { transform: none; } }
</style>
