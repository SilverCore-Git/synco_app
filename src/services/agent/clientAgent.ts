import sfetch from '@/assets/utils/sfetch';
import { aiFetch } from '@/services/agent/aiFetch';
import { buildClientAgentSystemPrompt, type AgentToolSpec } from './clientAgentPrompt';
import { buildTranscript, type EngineMessage } from './clientAgentTranscript';
import { ThinkTagSplitter } from './thinkTagSplitter';
import {
    DEFAULT_CONTEXT_TOKENS, applyCompaction, cleanSummary, messageChars, planCompaction, summaryRequest, thresholdTokens, tokensOf,
    type CompactionState,
} from './clientAgentCompaction';
import { countAttachments } from './attachmentCounts';
import { withMemoryOffer } from './proposeMemoryTool';
import { rememberToolDomains } from '@/components/ai/results/toolDomains';
import { isMessagesDelegated, limitOf, mergeMessageHits, wantsMessages, type LocalSearchHit } from './searchEverythingMerge';

// Boucle d'agent pour les moteurs pilotés par le navigateur (WebGPU local, serveur custom). Elle émet
// exactement les mêmes événements que le flux SSE de synco_api (aiTurnRunner.ts) : l'interface
// (OrgAI.vue › consumeAgentStream) ne sait pas quel moteur la nourrit. Seule différence : ici le
// navigateur exécute lui-même les tools 'server', via POST /api/orgs/:orgId/ai/tools/:name/execute.

export type AgentEvent =
    | { type: 'text'; delta: string }
    | { type: 'thinking'; delta: string }
    | { type: 'usage'; promptTokens?: number; completionTokens?: number; totalTokens?: number; reasoningTokens?: number }
    | { type: 'tool_call_result'; toolCallId: string; name: string; args: any; mutating: false; result: any }
    | { type: 'tool_call_pending'; toolCallId: string; name: string; args: any }
    | { type: 'tool_call_client_required'; toolCallId: string; name: string; args: any; mutating: boolean; interactive: boolean }
    | { type: 'done' }
    | { type: 'error'; error: string };

export interface ClientAgentDeps {
    orgId: string;
    effort?: 'low' | 'medium' | 'high';
    /** Messages affichés, source de vérité de la conversation (le dernier tour d'assistant est en cours). */
    getMessages: () => any[];
    /** Appel au moteur : renvoie des chaînes de texte, des `tool_call` et des `usage`. */
    chat: (messages: EngineMessage[]) => AsyncGenerator<any, void, unknown>;
    interrupt: () => void;
    /** Restreint le manifeste (petits modèles qui se perdent dans une longue liste d'outils). */
    allowedTools?: string[];
    /** Recherche des messages sur l'appareil (index local déchiffré), fusionnée dans `search_everything` (L15z). */
    searchMessages?: (query: string) => Promise<LocalSearchHit[]>;
    /** Fenêtre de contexte du moteur, en tokens (compactage à 70 %, 15 §4.1) ; 8192 si inconnue. */
    contextTokens?: number;
    /** Souvenirs à injecter pour ce message (memoryInjection.ts) ; `null` ou absent : aucune mémoire (15 §4.3). */
    memoryFor?: (query: string) => Promise<{ items: readonly unknown[]; block: string } | null>;
    /** `propose_memory` est-il offert ? (politique `agent_memory` ouverte et interrupteur allumé, PC160.) Absent : non. */
    memoryOffered?: () => Promise<boolean>;
}

export interface PendingClientTool {
    toolCallId: string;
    name: string;
    args: any;
    category?: 'server' | 'client';
}

export interface ClientDecision {
    accepted?: boolean;
    clientResult?: any;
}

/** Garde-fou contre un modèle qui enchaîne les appels d'outils sans jamais conclure. */
const MAX_STEPS = 8;

const manifests = new Map<string, Promise<AgentToolSpec[]>>();
const manifestVersions = new Map<string, string>();

/** Version (SHA-256) du manifeste chargé pour cette org, si l'API en a donné une. */
export const toolManifestVersion = (orgId: string): string | undefined => manifestVersions.get(orgId);

/** Oublie le manifeste de l'org : il dépend de réglages du membre (accès web par l'API) qui viennent de changer. */
export const forgetToolManifest = (orgId: string): void => {
    manifests.delete(orgId);
    manifestVersions.delete(orgId);
};

export const loadToolManifest = (orgId: string): Promise<AgentToolSpec[]> => {
    let cached = manifests.get(orgId);
    if (!cached) {
        cached = (async () => {
            const res = await sfetch(`/api/orgs/${orgId}/ai/tools`);
            if (!res.ok) throw new Error(`Impossible de charger les outils de l'agent (${res.status}).`);
            const body = await res.json() as AgentToolSpec[] | { version?: string; tools?: AgentToolSpec[] };
            // Format versionné `{ version, tools }` (L15-0) ou ancien tableau nu.
            const tools = Array.isArray(body) ? body : (body.tools ?? []);
            if (!Array.isArray(body) && typeof body.version === 'string') manifestVersions.set(orgId, body.version);
            rememberToolDomains(tools);
            return tools;
        })();
        cached.catch(() => manifests.delete(orgId));
        manifests.set(orgId, cached);
    }
    return cached;
};

export const executeServerTool = async (orgId: string, name: string, args: any): Promise<any> => {
    const res = await aiFetch(`/api/orgs/${orgId}/ai/tools/${encodeURIComponent(name)}/execute`, {
        method: 'POST',
        body: JSON.stringify({ args }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { error: body?.error || `Erreur ${res.status} pendant l'exécution de l'outil.` };
    return body?.data ?? {};
};

/** Exécute un outil serveur ; `search_everything` reçoit en plus les messages cherchés localement (jamais envoyés à l'API). */
async function runServerTool(deps: ClientAgentDeps, name: string, args: any): Promise<any> {
    const result = await executeServerTool(deps.orgId, name, args);
    if (name !== 'search_everything' || !deps.searchMessages || !isMessagesDelegated(result) || !wantsMessages(args)) return result;
    try {
        const query = typeof args?.query === 'string' ? args.query : '';
        return mergeMessageHits(result, query ? await deps.searchMessages(query) : [], limitOf(args));
    } catch {
        // Index local indisponible : la réponse du serveur reste telle quelle (`messages.delegated`), search_messages reste possible.
        return result;
    }
}

/** Compactage par liste de messages affichés (en mémoire : les messages affichés restent complets, 15 §4.1). */
const compactions = new WeakMap<object, CompactionState & { retryAt: number }>();
const RETRY_AFTER_MESSAGES = 6;

/** Résume les tours anciens quand le contexte dépasse 70 % de la fenêtre ; échec : rien n'est retiré, nouvel essai plus tard. */
async function maybeCompact(deps: ClientAgentDeps, system: string, messages: any[]): Promise<void> {
    const prev = compactions.get(messages);
    if (prev && prev.retryAt > messages.length) return;
    const threshold = thresholdTokens(deps.contextTokens ?? DEFAULT_CONTEXT_TOKENS);
    const view = applyCompaction(messages, prev);
    const chars = view.reduce((n, m) => n + messageChars(m), 0) + system.length;
    if (tokensOf(chars) <= threshold) return;
    const thresholdChars = threshold * 4;
    const plan = planCompaction(messages, prev, { tailChars: Math.floor(thresholdChars / 3), minGainChars: Math.floor(thresholdChars / 5) });
    const retry = () => { if (prev) prev.retryAt = messages.length + RETRY_AFTER_MESSAGES; else compactions.set(messages, { boundary: null, summary: '', retryAt: messages.length + RETRY_AFTER_MESSAGES }); };
    if (!plan) return retry();
    let raw = '';
    try {
        for await (const chunk of deps.chat(summaryRequest(plan.input))) if (typeof chunk === 'string') raw += chunk;
    } catch { /* échec du résumeur : rien n'est retiré */ }
    const summary = cleanSummary(raw);
    if (!summary) return retry();
    compactions.set(messages, { boundary: messages[plan.cut], summary, retryAt: 0 });
}

const newId = () => `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

async function* runLoop(deps: ClientAgentDeps): AsyncGenerator<AgentEvent> {
    let tools: AgentToolSpec[];
    try {
        tools = await loadToolManifest(deps.orgId);
    } catch (e: any) {
        yield { type: 'error', error: e?.message || "Impossible de charger les outils de l'agent." };
        return;
    }
    if (deps.allowedTools) tools = tools.filter(t => deps.allowedTools!.includes(t.name));
    // `propose_memory` seulement si la mémoire est utilisable : le manifeste est mis en cache par organisation, il ne suit pas l'interrupteur.
    const memoryOn = deps.memoryOffered ? await deps.memoryOffered().catch(() => false) : false;
    tools = withMemoryOffer(tools, memoryOn);
    // Point d'injection de la mémoire : une fois par tour, d'après le dernier message de l'utilisateur.
    const lastUser = [...deps.getMessages()].reverse().find(m => m?.role === 'user');
    const injection = deps.memoryFor ? await deps.memoryFor(typeof lastUser?.content === 'string' ? lastUser.content : '').catch(() => null) : null;
    const system = buildClientAgentSystemPrompt(tools, deps.effort, injection ? { count: injection.items.length, block: injection.block } : null, countAttachments(deps.getMessages()));
    const untrustedSources = new Map(tools.flatMap(t => (t.untrusted ? [[t.name, t.untrusted] as [string, string]] : [])));

    for (let step = 0; step < MAX_STEPS; step++) {
        const shown = deps.getMessages();
        await maybeCompact(deps, system, shown);
        const transcript: EngineMessage[] = [{ role: 'system', content: system }, ...buildTranscript(applyCompaction(shown, compactions.get(shown)), untrustedSources)];
        const splitter = new ThinkTagSplitter();
        let call: { name: string; arguments: any } | null = null;

        const emit = (s: { text: string; thinking: string }): AgentEvent[] => [
            ...(s.thinking ? [{ type: 'thinking', delta: s.thinking } as const] : []),
            ...(s.text ? [{ type: 'text', delta: s.text } as const] : []),
        ];

        try {
            for await (const chunk of deps.chat(transcript)) {
                if (call) continue; // on draine le flux après l'interruption pour récupérer l'usage
                if (typeof chunk === 'string') {
                    yield* emit(splitter.push(chunk));
                } else if (chunk?.type === 'usage') {
                    yield { type: 'usage', promptTokens: chunk.promptTokens, completionTokens: chunk.completionTokens, totalTokens: chunk.totalTokens, reasoningTokens: chunk.reasoningTokens };
                } else if (chunk?.type === 'tool_call') {
                    call = chunk;
                    yield* emit(splitter.flush());
                    deps.interrupt();
                }
            }
            if (!call) yield* emit(splitter.flush());
        } catch (e: any) {
            // Le flux interrompu volontairement après un appel d'outil peut se terminer par une erreur d'abandon.
            if (!call) {
                yield { type: 'error', error: e?.message || 'Erreur du moteur IA.' };
                return;
            }
        }

        if (!call) {
            yield { type: 'done' };
            return;
        }

        const toolCallId = newId();
        const { name } = call;
        const args = call.arguments ?? {};
        const spec = tools.find(t => t.name === name);

        if (!spec) {
            yield { type: 'tool_call_result', toolCallId, name, args, mutating: false, result: { error: `Outil inconnu: ${name}` } };
            continue;
        }

        if (spec.category === 'server' && !spec.mutating) {
            const result = await runServerTool(deps, name, args);
            yield { type: 'tool_call_result', toolCallId, name, args, mutating: false, result };
            continue;
        }

        yield spec.category === 'server'
            ? { type: 'tool_call_pending', toolCallId, name, args }
            : { type: 'tool_call_client_required', toolCallId, name, args, mutating: spec.mutating, interactive: spec.interactive };
        return;
    }

    yield { type: 'error', error: "L'agent a enchaîné trop d'appels d'outils sans conclure." };
}

/** Démarre un tour : le message de l'utilisateur et le tour d'assistant vide sont déjà dans getMessages(). */
export const startClientAgentTurn = (deps: ClientAgentDeps) => runLoop(deps);

/** Reprend après la décision de l'utilisateur (ou le résultat d'un tool client) sur un outil en pause. */
export async function* resumeClientAgentTurn(deps: ClientAgentDeps, tool: PendingClientTool, decision: ClientDecision): AsyncGenerator<AgentEvent> {
    let result: any;
    if (tool.category === 'client') {
        result = decision.clientResult ?? { error: 'Aucun résultat fourni par le client.' };
    } else if (decision.accepted) {
        result = await runServerTool(deps, tool.name, tool.args ?? {});
    } else {
        result = { error: "Action refusée par l'utilisateur." };
    }
    yield { type: 'tool_call_result', toolCallId: tool.toolCallId, name: tool.name, args: tool.args, mutating: false, result };
    yield* runLoop(deps);
}
