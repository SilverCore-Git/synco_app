import { computed, ref, watch } from 'vue';
import type { AgentContext } from '@/services/agentDock/context';
import { MAX_PANELS, agentPanelSlots, taskPanelSlots } from './dockCapacity';

/**
 * Conversations Synco AI ouvertes dans le dock en bas à droite (AgentDockColumn.vue, monté dans App.vue).
 *
 * Trois états par entrée (PC52) : `min` (barre réduite), `open` (panneau) et `full` (grande fenêtre,
 * PC78). Une seule entrée est dépliée à la fois : le panneau lit la conversation active de l'app.
 *
 * Règles de produit :
 * - PC75 : aucun bouton permanent. Quand rien n'est ouvert, rien n'est visible (`visible`).
 * - L23 : `openConversation` est le point d'entrée unique (accueil, outils, « Demander à Synco AI ») ; la conversation
 *   y est complète (AgentConversation.vue, partagé avec la page), la page reste disponible.
 * - PC80 : le dock ne s'ouvre JAMAIS tout seul. Seules les fonctions d'ouverture ci-dessous
 *   (appelées sur un geste : Ctrl/Cmd+J, « Demander à Synco AI », clic sur une bulle, « détacher »)
 *   dépliant une entrée ; la synchro des conversations qui attendent ne fait que fournir des bulles.
 * - Plafond `MAX_PANELS` commun avec les tâches (dockCapacity.ts).
 * - Au rechargement, les entrées reviennent réduites (jamais ouvertes d'office).
 */

export type AgentDockState = 'min' | 'open' | 'full';

export interface AgentDockEntry {
    /** Stable : `new-<n>` pour un brouillon (même après création de la conversation, pour ne pas remonter le panneau), sinon l'id de la conversation. */
    key: string;
    sessionId: string | null;
    orgId: string;
    title: string;
    state: AgentDockState;
    context: AgentContext | null;
    /** Demande déjà écrite (suggestion cliquée) : envoyée telle quelle au premier envoi. */
    prompt: string;
    /** Brouillon ouvert depuis un outil : le dock propose d'abord de reprendre une conversation ou d'en commencer une (L23). */
    choose: boolean;
}

/** Point d'entrée unique du dock (L23) : accueil, outils, « Demander à Synco AI », notifications. */
export interface OpenConversationOptions {
    orgId: string;
    /** Conversation existante à reprendre ; sinon une nouvelle conversation. */
    sessionId?: string | null;
    title?: string;
    /** Élément de l'outil joint au prochain message (nouvelle conversation ou ajout à une existante). */
    context?: AgentContext | null;
    prompt?: string;
    /** Proposer d'abord « reprendre une conversation existante » ou « en commencer une nouvelle ». */
    choose?: boolean;
}

const STORAGE_KEY = 'synco:agentDock:v1';
const entries = ref<AgentDockEntry[]>([]);
const dismissedNudges = ref<Set<string>>(new Set());
const fullPageDepth = ref(0);
let draftSeq = 0;
let pendingPrompt = '';
let triggerEl: HTMLElement | null = null;

/**
 * Ce que le dock garde d'un chargement à l'autre : l'organisation et les identifiants des conversations, RIEN de
 * déchiffré. Le titre d'une conversation est chiffré de bout en bout : l'écrire ici le laissait lisible sur le disque
 * et l'affichait avant le code PIN. L'ancien format (avec `title`) est encore lu, sans son titre, puis réécrit.
 */
interface Stored { orgId: string; items: { sessionId: string }[] }

/** Libellé d'une barre restaurée tant que les conversations ne sont pas déchiffrées (après le PIN). */
export const RESTORED_TITLE = 'Conversation';

function persist(): void {
    try {
        const first = entries.value.find(e => e.sessionId);
        if (!first) { localStorage.removeItem(STORAGE_KEY); return; }
        const orgId = first.orgId;
        const data: Stored = { orgId, items: entries.value.filter(e => e.sessionId && e.orgId === orgId).map(e => ({ sessionId: e.sessionId! })) };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch { /* stockage indisponible : le dock ne se souvient simplement pas */ }
}

watch(entries, () => { agentPanelSlots.value = entries.value.length; persist(); }, { deep: true, flush: 'sync' });

/** Place libre pour une entrée de plus ; sinon la plus ancienne barre réduite (pas celle qu'on ouvre) est fermée. */
function makeRoom(keep: string): void {
    const cap = Math.max(1, MAX_PANELS - taskPanelSlots.value);
    while (entries.value.length > cap) {
        const victim = entries.value.find(e => e.state === 'min' && e.key !== keep) ?? entries.value.find(e => e.key !== keep);
        if (!victim) return;
        entries.value = entries.value.filter(e => e !== victim);
    }
}

function rememberTrigger(): void {
    if (typeof document === 'undefined') return;
    // Déjà un déclencheur encore affiché (on passe d'une conversation à l'autre) : on garde le premier.
    if (triggerEl?.isConnected) return;
    const el = document.activeElement;
    triggerEl = el instanceof HTMLElement && el !== document.body ? el : null;
}

function restoreFocus(): void {
    const el = triggerEl;
    triggerEl = null;
    if (el && el.isConnected) el.focus();
}

function reveal(entry: AgentDockEntry, state: 'open' | 'full'): void {
    for (const e of entries.value) if (e !== entry && e.state !== 'min') e.state = 'min';
    entry.state = state;
}

function pushEntry(entry: AgentDockEntry): AgentDockEntry {
    entries.value = [...entries.value, entry];
    makeRoom(entry.key);
    return entries.value.find(e => e.key === entry.key) ?? entry;
}

/** Quitter une organisation ferme tout : les conversations appartiennent à une org. */
function resetForOrg(orgId: string): void {
    if (entries.value.some(e => e.orgId !== orgId)) entries.value = entries.value.filter(e => e.orgId === orgId);
}

/** Restaure les barres du rechargement précédent : toujours réduites. */
function restore(orgId: string): void {
    if (entries.value.length > 0) return;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const data = JSON.parse(raw) as Partial<Stored>;
        if (!Array.isArray(data.items)) { localStorage.removeItem(STORAGE_KEY); return; }
        const ids = data.items.map(i => (i && typeof i.sessionId === 'string' ? i.sessionId : null)).filter((id): id is string => !!id);
        // Ancien format : les titres en clair sont effacés du disque tout de suite, quelle que soit l'organisation.
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ orgId: data.orgId, items: ids.map(sessionId => ({ sessionId })) }));
        if (data.orgId !== orgId) return;
        const cap = Math.max(1, MAX_PANELS - taskPanelSlots.value);
        entries.value = ids
            .slice(-cap)
            .map(id => ({ key: id, sessionId: id, orgId, title: RESTORED_TITLE, state: 'min' as const, context: null, prompt: '', choose: false }));
    } catch { /* ancien format ou stockage illisible : on repart de zéro */ }
}

// ── Gestes d'ouverture (les seuls qui déplient une entrée) ────────────────
function openSession(orgId: string, sessionId: string, title = 'Conversation'): AgentDockEntry {
    rememberTrigger();
    const existing = entries.value.find(e => e.sessionId === sessionId);
    const entry = existing ?? pushEntry({ key: sessionId, sessionId, orgId, title, state: 'min', context: null, prompt: '', choose: false });
    if (existing && title !== 'Conversation') existing.title = title;
    reveal(entry, entry.state === 'full' ? 'full' : 'open');
    return entry;
}

function openNew(orgId: string, opts: { context?: AgentContext | null; prompt?: string; choose?: boolean } = {}): AgentDockEntry {
    rememberTrigger();
    const stale = entries.value.find(e => !e.sessionId && e.orgId === orgId);
    const entry = stale ?? pushEntry({ key: `new-${++draftSeq}`, sessionId: null, orgId, title: 'Nouvelle conversation', state: 'min', context: null, prompt: '', choose: false });
    entry.context = opts.context ?? null;
    entry.prompt = opts.prompt ?? '';
    entry.choose = !!opts.choose;
    reveal(entry, entry.state === 'full' ? 'full' : 'open');
    return entry;
}

/**
 * Seule fonction publique d'ouverture (L23) : reprend `sessionId` s'il est donné (avec le contexte éventuel, pour
 * « Ajouter à une conversation existante »), sinon ouvre une nouvelle conversation, avec ou sans le choix préalable.
 * Toujours appelée sur un geste de l'utilisateur (PC80) ; ne navigue jamais.
 */
function openConversation(opts: OpenConversationOptions): AgentDockEntry {
    if (opts.sessionId) {
        const entry = openSession(opts.orgId, opts.sessionId, opts.title);
        if (opts.context) entry.context = opts.context;
        entry.choose = false;
        return entry;
    }
    return openNew(opts.orgId, { context: opts.context ?? null, prompt: opts.prompt, choose: opts.choose });
}

/** Le brouillon `key` reprend une conversation existante choisie dans le sélecteur ; le contexte de l'outil suit. */
function resumeIn(key: string, sessionId: string, title = 'Conversation'): AgentDockEntry | null {
    const draft = entries.value.find(x => x.key === key);
    if (!draft) return null;
    const context = draft.context;
    const state = draft.state === 'full' ? 'full' : 'open';
    const existing = entries.value.find(x => x.sessionId === sessionId && x !== draft);
    if (existing) {
        entries.value = entries.value.filter(x => x !== draft);
        if (context) existing.context = context;
        if (title !== 'Conversation') existing.title = title;
        reveal(existing, state);
        return existing;
    }
    draft.sessionId = sessionId;
    draft.title = title;
    draft.prompt = '';
    draft.choose = false;
    reveal(draft, state);
    return draft;
}

/** La conversation affichée a été quittée sur place (autre fournisseur, suppression) : l'entrée devient un brouillon. */
function forkToDraft(key: string): AgentDockEntry | null {
    const e = entries.value.find(x => x.key === key);
    if (!e) return null;
    const draft: AgentDockEntry = { key: `new-${++draftSeq}`, sessionId: null, orgId: e.orgId, title: 'Nouvelle conversation', state: e.state, context: null, prompt: '', choose: false };
    entries.value = entries.value.map(x => (x === e ? draft : x));
    return draft;
}

/** Brouillon : rouvre le sélecteur (« Ajouter à une conversation existante », « Reprendre une conversation »). */
function showChooser(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (e && !e.sessionId) e.choose = true;
}

/** Quitte le sélecteur pour le composeur d'une nouvelle conversation. */
function startFresh(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (e) e.choose = false;
}

/** Le brouillon devient une vraie conversation (créée au premier envoi). */
function bindSession(key: string, sessionId: string, title?: string): void {
    const e = entries.value.find(x => x.key === key);
    if (!e) return;
    const dup = entries.value.find(x => x.sessionId === sessionId && x !== e);
    if (dup) entries.value = entries.value.filter(x => x !== dup);
    e.sessionId = sessionId;
    e.prompt = '';
    if (title) e.title = title;
}

function setTitle(key: string, title: string): void {
    const e = entries.value.find(x => x.key === key);
    if (e && title && e.title !== title) e.title = title.slice(0, 120);
}

function minimize(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (!e || e.state === 'min') return;
    e.state = 'min';
    restoreFocus();
}

function expand(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (e) reveal(e, 'full');
}

function restoreOpen(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (e) { rememberTrigger(); reveal(e, 'open'); }
}

function close(key: string): void {
    const e = entries.value.find(x => x.key === key);
    if (!e) return;
    const wasShown = e.state !== 'min';
    entries.value = entries.value.filter(x => x !== e);
    if (wasShown) restoreFocus();
}

function closeAll(): void {
    entries.value = [];
    restoreFocus();
}

/**
 * Ctrl/Cmd+J : ferme (réduit) ce qui est déplié ; sinon reprend la conversation qui attend l'utilisateur,
 * sinon propose d'en reprendre une ou d'en commencer une nouvelle (avec le contexte de l'élément sélectionné s'il y en a un).
 */
function toggleShortcut(orgId: string, waiting: { sessionId: string; title: string } | null, context: AgentContext | null = null): void {
    const shown = entries.value.find(e => e.state !== 'min');
    if (shown) { minimize(shown.key); return; }
    if (waiting) { openConversation({ orgId, sessionId: waiting.sessionId, title: waiting.title }); return; }
    // Depuis un outil : reprendre une conversation existante ou en commencer une nouvelle (L23).
    openConversation({ orgId, context, choose: true });
}

// ── Bulles (PC80) ─────────────────────────────────────────────────────────
function dismissNudge(key: string): void { dismissedNudges.value = new Set([...dismissedNudges.value, key]); }

// ── Page complète ─────────────────────────────────────────────────────────
/** OrgAI.vue le signale pendant qu'elle est affichée : le dock n'ouvre alors pas de second flux sur la même conversation. */
function enterFullPage(): void { fullPageDepth.value++; }
function leaveFullPage(): void { fullPageDepth.value = Math.max(0, fullPageDepth.value - 1); }
/** Demande de la fenêtre du dock transmise à la page complète (consommée une fois). */
function setPendingPrompt(text: string): void { pendingPrompt = text; }
function takePendingPrompt(): string { const t = pendingPrompt; pendingPrompt = ''; return t; }

export function useAgentDock() {
    return {
        entries,
        visible: computed(() => entries.value.length > 0),
        shown: computed(() => entries.value.find(e => e.state !== 'min') ?? null),
        bars: computed(() => entries.value.filter(e => e.state === 'min')),
        openIds: computed(() => new Set(entries.value.map(e => e.sessionId).filter((s): s is string => !!s))),
        dismissedNudges,
        fullPageOpen: computed(() => fullPageDepth.value > 0),
        restore, resetForOrg, openConversation, resumeIn, startFresh, showChooser, forkToDraft, openSession, openNew, bindSession, setTitle, minimize, expand, restoreOpen, close, closeAll,
        toggleShortcut, dismissNudge, enterFullPage, leaveFullPage, setPendingPrompt, takePendingPrompt,
    };
}

/** Pour les tests : repart d'un état vide. */
export function __resetAgentDock(): void {
    entries.value = [];
    dismissedNudges.value = new Set();
    fullPageDepth.value = 0;
    draftSeq = 0;
    pendingPrompt = '';
    triggerEl = null;
}
