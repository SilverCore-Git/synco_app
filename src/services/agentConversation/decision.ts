import { neverAutoTool } from '@/services/aiRuntime/planKinds/orgConfigClient';

/**
 * Décision sur une action en attente (carte de plan, garde web, clé, accord de modèle, `ask_question`, « Retenir »…),
 * commune à la page et au dock (L23). C'est le SEUL chemin entre un clic sur une carte et le service qui transmet la
 * décision (runtime : `confirm` chiffré SR1 ou `answer` ; local et serveur : reprise de la boucle d'agent).
 *
 * Deux protections contre une double décision quand la page et le dock affichent la même conversation :
 * 1. seule la surface active décide (`isActive`, voir surface.ts) ;
 * 2. une attente (`sessionId` + `toolCallId`) n'est consommée qu'une fois dans tout l'onglet (`claimDecision`).
 *    Si l'envoi échoue (hors ligne, lien coupé), l'attente est rendue : rien n'a été décidé.
 */

export interface DecidableTool { toolCallId: string; name: string; status: string }

export interface RuntimeDecisionPort {
    confirm(toolCallId: string, accept: boolean): Promise<boolean>;
    answer(toolCallId: string, value: string): Promise<boolean>;
    setError(message: string): void;
}

export interface DecisionDeps<T extends DecidableTool> {
    sessionId(): string | null;
    isRuntime(): boolean;
    isActive(): boolean;
    runtime: RuntimeDecisionPort;
    /** Régimes local et serveur : exécute l'outil client ou transmet l'accord, puis reprend le flux. */
    resumeLoop(tool: T, accept: boolean, value?: string): Promise<void>;
    /** « Toujours accepter » pour cet outil, le temps de la session (jamais pour `change_org_settings`). */
    rememberAlways(toolName: string): void;
}

const MAX_CLAIMS = 1000;
/**
 * `inflight` : décision en cours d'envoi, personne d'autre ne décide. `settled` : décision transmise. Le runtime peut
 * reposer une attente sous le même `toolCallId` (garde web relancée, reprise après coupure ; nouvel aléa) : l'étape
 * redevient `pending` et `reopenSettled` rend l'attente décidable, une fois de plus. Une attente en vol n'est jamais
 * rouverte ; une attente rejouée à tort porte l'ancien aléa, que le runtime refuse (SR1).
 */
const claimed = new Map<string, 'inflight' | 'settled'>();
const claimKey = (sessionId: string | null, toolCallId: string) => `${sessionId ?? 'draft'}:${toolCallId}`;

/** Réserve la décision d'une attente. Faux si elle a déjà été prise (par cette surface ou une autre). */
export function claimDecision(sessionId: string | null, toolCallId: string): boolean {
    const k = claimKey(sessionId, toolCallId);
    if (claimed.has(k)) return false;
    claimed.set(k, 'inflight');
    if (claimed.size > MAX_CLAIMS) claimed.delete(claimed.keys().next().value as string);
    return true;
}

export function releaseDecision(sessionId: string | null, toolCallId: string): void {
    claimed.delete(claimKey(sessionId, toolCallId));
}

/** La décision est partie. Si l'étape est déjà redevenue `pending` (attente reposée entre-temps), elle est rouverte. */
export function settleDecision(sessionId: string | null, toolCallId: string, status: string): void {
    const k = claimKey(sessionId, toolCallId);
    if (!claimed.has(k)) return;
    if (status === 'pending') claimed.delete(k);
    else claimed.set(k, 'settled');
}

/** L'attente `toolCallId` est de nouveau affichée `pending` : si sa décision précédente est partie, on peut redécider. */
export function reopenSettled(sessionId: string | null, toolCallId: string): boolean {
    const k = claimKey(sessionId, toolCallId);
    if (claimed.get(k) !== 'settled') return false;
    claimed.delete(k);
    return true;
}

/** Outils dont la décision est une réponse (et non un accord) : `answer` côté runtime. */
export const ANSWER_TOOLS: ReadonlySet<string> = new Set(['ask_question', 'request_model_access']);

export const IMAGE_ON_RUNTIME_ERROR = "L'envoi d'image n'est pas encore pris en charge avec le runtime.";

export function createDecider<T extends DecidableTool>(deps: DecisionDeps<T>) {
    async function decide(tool: T, accept: boolean, opts: { always?: boolean; value?: string } = {}): Promise<boolean> {
        if (!deps.isActive() || tool.status !== 'pending' || !tool.toolCallId) return false;
        const runtime = deps.isRuntime();
        // L'envoi d'image vers le runtime n'est pas pris en charge : on ne confirme pas à l'aveugle.
        if (runtime && accept && tool.name === 'request_image_upload') { deps.runtime.setError(IMAGE_ON_RUNTIME_ERROR); return false; }
        const sessionId = deps.sessionId();
        if (!claimDecision(sessionId, tool.toolCallId)) return false;

        const step: DecidableTool = tool;
        if (runtime) {
            step.status = accept ? 'executing' : 'rejected';
            // `request_model_access` : la carte a déjà écrit l'accord (appareil), la réponse réveille le runtime (15 §6.6).
            const ok = ANSWER_TOOLS.has(tool.name)
                ? await deps.runtime.answer(tool.toolCallId, accept ? (opts.value ?? '') : '')
                : await deps.runtime.confirm(tool.toolCallId, accept);
            if (!ok) { releaseDecision(sessionId, tool.toolCallId); step.status = 'pending'; }
            else settleDecision(sessionId, tool.toolCallId, step.status);
            return ok;
        }

        if (accept && opts.always && !neverAutoTool(tool.name)) deps.rememberAlways(tool.name);
        try { await deps.resumeLoop(tool, accept, opts.value); }
        finally { settleDecision(sessionId, tool.toolCallId, step.status); }
        return true;
    }
    return {
        accept: (tool: T, always = false, value?: string) => decide(tool, true, { always, value }),
        reject: (tool: T) => decide(tool, false),
    };
}

/** Pour les tests. */
export function __resetDecisions(): void { claimed.clear(); }
