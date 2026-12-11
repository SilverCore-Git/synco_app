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
    /**
     * Aléa de l'attente runtime `toolCallId`, lu dans l'attente authentifiée ; `null` si elle n'est pas vérifiable.
     * `fresh` : ne pas se fier au dernier snapshot (déjà consommé par une décision) et relire l'attente scellée par l'API.
     */
    pendingNonce(toolCallId: string, fresh: boolean): Promise<string | null>;
    /** Message visible quand un clic sur une étape affichée en attente ne peut rien décider. */
    notice(message: string): void;
    /** Régimes local et serveur : exécute l'outil client ou transmet l'accord, puis reprend le flux. */
    resumeLoop(tool: T, accept: boolean, value?: string): Promise<void>;
    /** « Toujours accepter » pour cet outil, le temps de la session (jamais pour `change_org_settings`). */
    rememberAlways(toolName: string): void;
}

const MAX_CLAIMS = 1000;
/**
 * Une attente (`sessionId` + `toolCallId`) n'est décidée qu'une fois dans tout l'onglet. `inflight` : envoi en cours ;
 * `settled` : décision transmise. Le runtime peut reposer une attente `confirm` sous le même `toolCallId` (garde web
 * relancée, reprise) : elle porte alors un NOUVEL aléa, lu dans l'attente authentifiée (snapshot ou attente scellée
 * relue par l'API). Seule cette preuve la rend décidable à nouveau. Jamais au rechargement de l'historique (même
 * aléa), jamais pour `answer` (aucun aléa), jamais hors runtime.
 */
interface Claim { state: 'inflight' | 'settled'; nonce: string | null }
const claimed = new Map<string, Claim>();
const claimKey = (sessionId: string | null, toolCallId: string) => `${sessionId ?? 'draft'}:${toolCallId}`;

/**
 * Réserve la décision d'une attente. Faux si elle a déjà été prise, sauf attente `confirm` réglée et reposée avec un
 * autre aléa (`nonce` connu et différent).
 */
export function claimDecision(sessionId: string | null, toolCallId: string, nonce: string | null = null): boolean {
    const k = claimKey(sessionId, toolCallId);
    const prev = claimed.get(k);
    if (prev && !(prev.state === 'settled' && nonce && prev.nonce && nonce !== prev.nonce)) return false;
    claimed.delete(k);
    claimed.set(k, { state: 'inflight', nonce });
    if (claimed.size > MAX_CLAIMS) claimed.delete(claimed.keys().next().value as string);
    return true;
}

/** État de la réservation d'une attente (`null` : jamais décidée dans cet onglet). */
export function claimState(sessionId: string | null, toolCallId: string): Claim['state'] | null {
    return claimed.get(claimKey(sessionId, toolCallId))?.state ?? null;
}

/** Refus fermé, mais jamais un clic sans effet : l'utilisateur voit pourquoi. */
export const ALREADY_DECIDED = "Cette action a déjà été décidée. Si elle attend encore, rechargez la page.";

export function releaseDecision(sessionId: string | null, toolCallId: string): void {
    claimed.delete(claimKey(sessionId, toolCallId));
}

/** La décision est partie (d'après le résultat de l'envoi, jamais d'après l'objet affiché, qui peut être remplacé). */
export function settleDecision(sessionId: string | null, toolCallId: string): void {
    const c = claimed.get(claimKey(sessionId, toolCallId));
    if (c) c.state = 'settled';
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
        const answer = ANSWER_TOOLS.has(tool.name);
        // `confirm` : la réservation porte l'aléa de l'attente (preuve d'une attente reposée). Relu avant de réserver ;
        // la vérification et la réservation qui suivent sont synchrones (deux clics : un seul passe).
        // Déjà décidée ici : le snapshot peut porter l'ancien aléa, on relit l'attente scellée (attente reposée ?).
        const fresh = claimState(sessionId, tool.toolCallId) === 'settled';
        const nonce = runtime && !answer ? await deps.pendingNonce(tool.toolCallId, fresh).catch(() => null) : null;
        if (!deps.isActive() || tool.status !== 'pending' || deps.sessionId() !== sessionId) return false;
        if (!claimDecision(sessionId, tool.toolCallId, nonce)) {
            // Décision déjà en cours d'envoi (second clic) : rien à signaler, la première aboutit ou rend l'attente.
            if (claimState(sessionId, tool.toolCallId) !== 'inflight') deps.notice(ALREADY_DECIDED);
            return false;
        }

        const step: DecidableTool = tool;
        if (runtime) {
            step.status = accept ? 'executing' : 'rejected';
            // `request_model_access` : la carte a déjà écrit l'accord (appareil), la réponse réveille le runtime (15 §6.6).
            const ok = answer
                ? await deps.runtime.answer(tool.toolCallId, accept ? (opts.value ?? '') : '')
                : await deps.runtime.confirm(tool.toolCallId, accept);
            if (ok) settleDecision(sessionId, tool.toolCallId);
            else { releaseDecision(sessionId, tool.toolCallId); step.status = 'pending'; }
            return ok;
        }

        // Hors runtime : décidée une fois pour toutes dans cet onglet (une reprise échouée revenue `pending` au
        // rechargement n'exécute pas une seconde fois un outil client).
        if (accept && opts.always && !neverAutoTool(tool.name)) deps.rememberAlways(tool.name);
        try { await deps.resumeLoop(tool, accept, opts.value); }
        finally { settleDecision(sessionId, tool.toolCallId); }
        return true;
    }
    return {
        accept: (tool: T, always = false, value?: string) => decide(tool, true, { always, value }),
        reject: (tool: T) => decide(tool, false),
    };
}

/** Pour les tests. */
export function __resetDecisions(): void { claimed.clear(); }
