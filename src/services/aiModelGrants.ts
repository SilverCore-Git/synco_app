/**
 * Accords « autre fournisseur ou modèle pour une sous-tâche » (synco_ai_runtime/docs/plan/15 §6.6, 07 §14, PC140,
 * PC151), côté app. L'APPAREIL écrit l'accord par la route utilisateur ; le runtime ne fait que le lire.
 */
import type { ApiPort } from '@/services/aiRuntime/ports';

export type GrantScope = 'once' | 'conversation' | 'always';

/** Les quatre réponses de la carte (§6.6.3). `refuse` n'écrit aucun accord. */
export type GrantChoice = GrantScope | 'refuse';

export const GRANT_CHOICES: ReadonlyArray<{ id: GrantChoice; label: string; hint: string }> = [
    { id: 'once', label: 'Autoriser une fois', hint: 'Pour cette sous-tâche seulement.' },
    { id: 'conversation', label: 'Pour cette conversation', hint: "Jusqu'à la fin de cette conversation." },
    { id: 'always', label: 'Toujours autoriser', hint: 'Ce fournisseur et ce modèle uniquement, révocable dans vos réglages IA.' },
    { id: 'refuse', label: 'Refuser', hint: 'La sous-tâche reste chez le fournisseur de la conversation.' },
];

export interface AlwaysGrant {
    id: string;
    provider: string;
    modelId: string;
    createdAt: string;
}

export class GrantApiError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, status: number) {
        super(code);
        this.name = 'GrantApiError';
        this.code = code;
        this.status = status;
    }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const orgBase = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/ai`;

async function call(api: ApiPort, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await api.request(method, path, body);
    if (res.status < 200 || res.status >= 300) {
        const code = isObj(res.body) && typeof res.body.error === 'string' ? res.body.error : 'api_error';
        throw new GrantApiError(code, res.status);
    }
    return isObj(res.body) ? res.body : {};
}

/**
 * `POST …/sessions/:sessionId/model-grants` : écrit l'accord choisi sur la carte. `toolCallId` est celui de l'appel
 * `request_model_access` (une carte, un accord). Rend l'identifiant de l'accord.
 */
export async function createModelGrant(
    api: ApiPort, orgId: string, sessionId: string,
    g: { provider: string; modelId: string; scope: GrantScope; toolCallId: string },
): Promise<string> {
    const body = await call(api, 'POST', `${orgBase(orgId)}/sessions/${encodeURIComponent(sessionId)}/model-grants`, g);
    return typeof body.id === 'string' ? body.id : '';
}

/** Accords « toujours » de l'utilisateur dans l'org ; ceux dont le modèle a quitté la liste de l'admin ne sont pas rendus. */
export async function listAlwaysGrants(api: ApiPort, orgId: string): Promise<AlwaysGrant[]> {
    const body = await call(api, 'GET', `${orgBase(orgId)}/model-grants`);
    const rows = Array.isArray(body.grants) ? body.grants : [];
    return rows.filter(isObj).filter(r => typeof r.id === 'string' && typeof r.provider === 'string' && typeof r.modelId === 'string').map(r => ({
        id: r.id as string,
        provider: r.provider as string,
        modelId: r.modelId as string,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    }));
}

export async function revokeAlwaysGrant(api: ApiPort, orgId: string, id: string): Promise<void> {
    await call(api, 'DELETE', `${orgBase(orgId)}/model-grants/${encodeURIComponent(id)}`);
}

export function grantErrorMessage(code: string): string {
    switch (code) {
        case 'model_not_allowed': return "Ce modèle n'est plus dans la liste de votre administrateur.";
        case 'grant_consumed': return 'Cet accord a déjà servi.';
        case 'not_found': return "Cette conversation ou cet accord n'existe plus.";
        case 'invalid_body': return 'La demande est mal formée.';
        default: return "L'accord n'a pas pu être enregistré. Réessayez.";
    }
}
