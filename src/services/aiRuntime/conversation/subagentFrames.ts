/**
 * Trame `subagent` (05 §5.3, 15 §2.7) : état et flux en direct d'une sous-tâche, pour la carte « Sous-tâche ».
 *
 * - `title` est chiffré sous `subagent_title` et `delta` sous `ws:subagent:<epoch>:<seq>`, l'un et l'autre avec le
 *   `toolCallId` du `spawn_subagent` comme `messageId` de l'AAD (jamais l'identifiant d'un message de l'historique) ;
 *   un delta de `subagent` ne se lit ni comme un delta de `text`, ni l'inverse (vecteurs `conversation-fields.json`) ;
 * - le contenu d'un enfant n'est jamais fiable : texte brut, jamais interprété (pas de HTML, pas de Markdown rendu),
 *   caractères de contrôle écartés, longueurs bornées. Les énumérations (profil, état, palier) sont fermées ;
 * - rien n'est écrit dans l'historique avant le résultat (15 §2.6) : après un rechargement, la carte se reconstruit
 *   depuis le résultat de l'appel (`viewFromResult`), sans flux en direct.
 */
import { decryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { isProviderId, type AiProviderId } from '@/services/aiProviders';
import type { ToolStep, TurnPart } from '@/views/OrgSpace/components/ai/agentTypes';

export const SPAWN_TOOL = 'spawn_subagent';
export const MODEL_ACCESS_TOOL = 'request_model_access';

/** Champ d'AAD du titre d'une sous-tâche (même nom que `FieldName::SubagentTitle` de la crate). */
export const SUBAGENT_TITLE_FIELD = 'subagent_title';
/** Champ d'AAD d'un delta de sous-tâche (même nom que `FieldName::WsSubagent`). */
export const wsSubagentField = (epoch: number, seq: number): string => `ws:subagent:${epoch}:${seq}`;

export const SUBAGENT_PROFILES = ['synco', 'web', 'analyst'] as const;
export type SubagentProfile = (typeof SUBAGENT_PROFILES)[number];
export const SUBAGENT_STATES = ['queued', 'running', 'done', 'failed', 'cancelled', 'budget_exceeded', 'timeout'] as const;
export type SubagentState = (typeof SUBAGENT_STATES)[number];
export const SUBAGENT_TIERS = ['light', 'main', 'strong'] as const;
export type SubagentTier = (typeof SUBAGENT_TIERS)[number];

/** Profil en clair (15 §2.7). */
export const PROFILE_LABEL: Record<SubagentProfile, string> = { synco: 'Synco', web: 'Recherche web', analyst: 'Analyse' };
export const STATE_LABEL: Record<SubagentState, string> = {
    queued: 'En attente', running: 'En cours', done: 'Terminée', failed: 'Échec', cancelled: 'Arrêtée', budget_exceeded: 'Budget épuisé', timeout: 'Délai dépassé',
};
export const TIER_LABEL: Record<SubagentTier, string> = { light: 'léger', main: 'principal', strong: 'avancé' };

export const isTerminal = (s: SubagentState): boolean => s !== 'queued' && s !== 'running';

/** Trame déchiffrée. */
export interface SubagentFrame {
    messageId: string;
    toolCallId: string;
    childId: string;
    profile: SubagentProfile;
    state: SubagentState;
    model?: string;
    tier?: SubagentTier;
    title?: string;
    delta?: string;
    actions?: number;
    tokens?: number;
}

/** Ce que la carte affiche d'une sous-tâche. */
export interface SubtaskView {
    childId: string;
    profile: SubagentProfile;
    state: SubagentState;
    title: string;
    model?: string;
    tier?: SubagentTier;
    actions: number;
    tokens: number;
    /** Flux en direct (fin de texte, borné). */
    text: string;
    /** Le début du flux a été écarté (plafond). */
    truncated: boolean;
    startedAt?: number;
    endedAt?: number;
    /** Résultat final (texte brut), une fois l'appel clos. */
    result?: string;
    /** Repli sur le fournisseur de la conversation après un refus d'accord (15 §6.6.4). */
    fallback?: boolean;
    /** Nombre de modifications proposées par l'enfant (jamais exécutées par lui). */
    proposals?: number;
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const CHILD_RE = /^[a-z0-9]{1,16}$/;
/** Texte du flux conservé (caractères) : une sous-tâche bavarde ne gonfle pas la mémoire de la page. */
export const MAX_LIVE_CHARS = 24_000;
export const MAX_TITLE_CHARS = 120;
export const MAX_RESULT_CHARS = 16_000;
const MAX_COUNT = 1_000_000_000;

const isRec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);
const count = (x: unknown): number | undefined => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= MAX_COUNT ? x : undefined);
const oneOf = <T extends string>(list: readonly T[], x: unknown): T | undefined => (typeof x === 'string' ? list.find(v => v === x) : undefined);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
/** Texte d'un enfant : sauts de ligne et tabulations gardés, contrôle et invisibles écartés (jamais d'HTML rendu). */
export const cleanChildText = (s: string): string => s.replace(CONTROL, '');
const oneLine = (s: string, max: number): string => cleanChildText(s).replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Déchiffre une trame `subagent`. `null` : trame mal formée (ignorée, jamais un plantage). Un champ chiffré qui ne se
 * déchiffre pas LÈVE (la liaison le signale `decrypt_failed`).
 */
export async function decodeSubagentFrame(
    ck: CryptoKey | Uint8Array, sessionId: string, f: Record<string, unknown>, epoch: number, seq: number,
): Promise<SubagentFrame | null> {
    const messageId = str(f.messageId), toolCallId = str(f.toolCallId), childId = str(f.childId);
    const profile = oneOf(SUBAGENT_PROFILES, f.profile), state = oneOf(SUBAGENT_STATES, f.state);
    if (!messageId || !toolCallId || !childId || !profile || !state) return null;
    if (!ID_RE.test(toolCallId) || !CHILD_RE.test(childId)) return null;
    const out: SubagentFrame = { messageId, toolCallId, childId, profile, state };
    const model = str(f.model);
    if (model && model.length <= 512) out.model = oneLine(model, 512);
    const tier = oneOf(SUBAGENT_TIERS, f.tier);
    if (tier) out.tier = tier;
    const actions = count(f.actions), tokens = count(f.tokens);
    if (actions !== undefined) out.actions = actions;
    if (tokens !== undefined) out.tokens = tokens;
    const title = str(f.title), delta = str(f.delta);
    if (title) out.title = oneLine(await decryptAiFieldStrict(ck, sessionId, toolCallId, SUBAGENT_TITLE_FIELD, title), MAX_TITLE_CHARS);
    if (delta) out.delta = cleanChildText(await decryptAiFieldStrict(ck, sessionId, toolCallId, wsSubagentField(epoch, seq), delta));
    return out;
}

/** Ajoute `delta` au flux en gardant la fin du texte. */
function appendLive(prev: string, truncated: boolean, delta: string): { text: string; truncated: boolean } {
    const joined = prev + delta;
    return joined.length <= MAX_LIVE_CHARS ? { text: joined, truncated } : { text: joined.slice(joined.length - MAX_LIVE_CHARS), truncated: true };
}

/** Applique une trame à l'état de la sous-tâche. Un état final n'est jamais « rouvert » par une trame en retard. */
export function reduceSubagent(prev: SubtaskView | undefined, f: SubagentFrame, now: number = Date.now()): SubtaskView {
    const base: SubtaskView = prev && prev.childId === f.childId
        ? { ...prev }
        : { childId: f.childId, profile: f.profile, state: 'queued', title: '', actions: 0, tokens: 0, text: '', truncated: false };
    if (!isTerminal(base.state)) {
        base.state = f.state;
        if (f.state === 'running' && base.startedAt === undefined) base.startedAt = now;
        if (isTerminal(f.state)) base.endedAt = now;
    }
    if (f.title) base.title = f.title;
    if (f.model) base.model = f.model;
    if (f.tier) base.tier = f.tier;
    if (f.actions !== undefined) base.actions = Math.max(base.actions, f.actions);
    if (f.tokens !== undefined) base.tokens = Math.max(base.tokens, f.tokens);
    if (f.delta) Object.assign(base, appendLive(base.text, base.truncated, f.delta));
    return base;
}

/** Part d'outil du `spawn_subagent` `toolCallId` dans le tour, créée si la trame arrive avant l'appel. */
function spawnTool(parts: TurnPart[], toolCallId: string, messageId: string): ToolStep {
    const found = parts.find((p): p is { type: 'tool'; tool: ToolStep } => p.type === 'tool' && p.tool.toolCallId === toolCallId);
    if (found) return found.tool;
    const tool: ToolStep = { toolCallId, name: SPAWN_TOOL, status: 'executing', category: 'client', mutating: false, messageId };
    parts.push({ type: 'tool', tool });
    return tool;
}

/** Applique une trame au tour : l'appel `spawn_subagent` porte la sous-tâche (`tool.subtask`). */
export function applySubagentFrame(parts: TurnPart[], f: SubagentFrame): void {
    const tool = spawnTool(parts, f.toolCallId, f.messageId);
    // Après la carte d'accord (même appel), l'appel redevient celui du `spawn_subagent`.
    if (tool.name === MODEL_ACCESS_TOOL && tool.status !== 'pending') tool.name = SPAWN_TOOL;
    tool.subtask = reduceSubagent(tool.subtask, f);
}

const STATE_OF_ERROR: Record<string, SubagentState> = { cancelled: 'cancelled', budget_exceeded: 'budget_exceeded', timeout: 'timeout' };

/**
 * Vue d'une sous-tâche depuis le résultat de `spawn_subagent` (historique ou fin du flux) : `{ childId, state,
 * header: { profile, model, tier, autoActions, tokens }, result, proposals, modelFallback, error }`. Lecture tolérante.
 */
export function viewFromResult(args: unknown, result: unknown, prev?: SubtaskView): SubtaskView | null {
    let r: unknown = result;
    if (typeof r === 'string') { try { r = JSON.parse(r); } catch { return null; } }
    if (!isRec(r)) return null;
    const a = typeof args === 'string' ? (() => { try { return JSON.parse(args) as unknown; } catch { return null; } })() : args;
    const header = isRec(r.header) ? r.header : {};
    const profile = oneOf(SUBAGENT_PROFILES, header.profile) ?? (isRec(a) ? oneOf(SUBAGENT_PROFILES, a.profile) : undefined) ?? prev?.profile;
    if (!profile) return null;
    const error = str(r.error);
    const state = oneOf(SUBAGENT_STATES, r.state) ?? (error ? STATE_OF_ERROR[error] ?? 'failed' : 'done');
    const childId = str(r.childId);
    const title = isRec(a) && str(a.title) ? oneLine(str(a.title)!, MAX_TITLE_CHARS) : prev?.title ?? '';
    const autoActions = Array.isArray(header.autoActions) ? header.autoActions.length : undefined;
    const proposals = isRec(r.proposals) && Array.isArray(r.proposals.actions) ? r.proposals.actions.length : undefined;
    const text = str(r.result);
    return {
        ...(prev ?? { text: '', truncated: false }),
        childId: childId && CHILD_RE.test(childId) ? childId : prev?.childId ?? '',
        profile, state, title,
        model: str(header.model) ? oneLine(str(header.model)!, 512) : prev?.model,
        tier: oneOf(SUBAGENT_TIERS, header.tier) ?? prev?.tier,
        actions: autoActions ?? count(header.actions) ?? prev?.actions ?? 0,
        tokens: count(header.tokens) ?? prev?.tokens ?? 0,
        result: text !== undefined ? cleanChildText(text).slice(0, MAX_RESULT_CHARS) : prev?.result,
        fallback: r.modelFallback === 'refused' || prev?.fallback,
        proposals,
    };
}

/** Sous-tâches en cours dans un tour (« 2 sous-tâches en cours »). */
export function runningSubtasks(parts: ReadonlyArray<TurnPart>): number {
    return parts.filter(p => p.type === 'tool' && !!p.tool.subtask && !isTerminal(p.tool.subtask.state)).length;
}

/** « a exécuté 2 actions » ; vide sans action. */
export function actionsLabel(n: number): string {
    return n <= 0 ? '' : n === 1 ? 'a exécuté 1 action' : `a exécuté ${n} actions`;
}

/** Durée lisible : « 8 s », « 1 min 12 s ». */
export function durationLabel(startedAt: number | undefined, endedAt: number | undefined, now: number): string {
    if (startedAt === undefined) return '';
    const s = Math.max(0, Math.round(((endedAt ?? now) - startedAt) / 1000));
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

export const tokensLabel = (n: number): string => (n < 1000 ? `${n}` : n < 1e6 ? `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')} k` : `${(n / 1e6).toFixed(1)} M`) + ' tokens';

interface HistoryMessage { parts?: TurnPart[] }

/** Historique converti : chaque appel `spawn_subagent` clos redevient une carte « Sous-tâche » (sans flux en direct). */
export function subtaskPartsFromHistory(messages: ReadonlyArray<HistoryMessage>): void {
    for (const m of messages) {
        for (const p of m.parts ?? []) {
            if (p.type !== 'tool' || p.tool.name !== SPAWN_TOOL || p.tool.subtask || p.tool.result === undefined) continue;
            const v = viewFromResult(p.tool.args, p.tool.result);
            if (v) p.tool.subtask = v;
        }
    }
}

/**
 * Snapshot : la carte d'accord (`request_model_access`) est portée par l'appel `spawn_subagent` resté en attente
 * (même `toolCallId`, 15 §6.6). L'appel prend le nom et les arguments de l'attente pour que la barre de décision
 * affiche la carte ; il redevient `spawn_subagent` dès la première trame de la sous-tâche relancée.
 */
export function restoreModelAccessPending(messages: ReadonlyArray<HistoryMessage>, pending: unknown): void {
    if (!isRec(pending) || pending.name !== MODEL_ACCESS_TOOL) return;
    const id = str(pending.id);
    if (!id || !ID_RE.test(id)) return;
    for (const m of messages) {
        for (const p of m.parts ?? []) {
            if (p.type === 'tool' && p.tool.toolCallId === id && p.tool.result === undefined) {
                p.tool.name = MODEL_ACCESS_TOOL;
                p.tool.args = pending.args;
                p.tool.status = 'pending';
                p.tool.interactive = true;
                p.tool.category = 'client';
            }
        }
    }
}

/**
 * Demande lue dans les arguments de l'attente : fournisseur, modèle, titre (texte brut, bornés, caractères de contrôle et
 * bidi retirés). Le fournisseur doit être un fournisseur d'org connu (`isProviderId`) : jamais un fournisseur personnel
 * ni un nom libre (PC143). `null` : carte invalide, qui vaut refus.
 */
export function modelAccessRequest(args: unknown): { provider: AiProviderId; modelId: string; title?: string } | null {
    let a: unknown = args;
    if (typeof a === 'string') { try { a = JSON.parse(a); } catch { return null; } }
    if (!isRec(a)) return null;
    const rawProvider = str(a.provider), rawModel = str(a.modelId);
    if (!rawProvider || !rawModel || rawProvider.length > 64 || rawModel.length > 512) return null;
    const provider = oneLine(rawProvider, 64), modelId = oneLine(rawModel, 512);
    if (!isProviderId(provider) || provider !== rawProvider || !modelId) return null;
    const title = str(a.title);
    const cleanTitle = title ? oneLine(title, MAX_TITLE_CHARS) : '';
    return { provider, modelId, ...(cleanTitle ? { title: cleanTitle } : {}) };
}
