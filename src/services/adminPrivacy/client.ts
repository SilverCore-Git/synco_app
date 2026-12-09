/**
 * Client de `/api/admin/privacy/*` (R11). Tout passe par `sfetch` (jeton de l'app, aucun autre client Keycloak).
 * Le serveur décide de tout (auth, bannissement, admin, référent) : ce client ne fait que transporter.
 * Rien n'est gardé sur l'appareil : `cache: 'no-store'`, aucune écriture de stockage.
 */
import sfetch from '@/assets/utils/sfetch';

/** Erreur de synco_api : `{ error: code }` avec un statut. Seul le code (statique) est utilisé, jamais un détail. */
export class PrivacyApiError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string) {
        super(code);
        this.name = 'PrivacyApiError';
        this.status = status;
        this.code = code;
    }
}

/** Segment de chemin sûr : un identifiant vide, « . » ou « .. » changerait la route appelée. */
export function pathSegment(id: string): string {
    if (id === '' || id === '.' || id === '..') throw new PrivacyApiError(400, 'invalid_input');
    return encodeURIComponent(id);
}

type Query = Record<string, string | number | undefined | null>;

export interface PrivacyRequest {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    query?: Query;
    body?: Record<string, unknown>;
    /** Jeton frais d'une reconnexion récente : remplace celui de la session pour cette requête et ajoute X-Synco-Reauth (PC167). */
    reauthToken?: string;
}

export type Fetcher = (url: string, init?: RequestInit & { authToken?: string }) => Promise<Response>;

export const REAUTH_HEADER = 'X-Synco-Reauth';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const BASE = '/api/admin/privacy';

export function buildUrl(path: string, query: Query = {}): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    const qs = params.toString();
    return `${BASE}${path}${qs ? `?${qs}` : ''}`;
}

export async function privacyCall<T>(path: string, request: PrivacyRequest = {}, fetcher: Fetcher = sfetch): Promise<T> {
    let response: Response;
    try {
        response = await fetcher(buildUrl(path, request.query), {
            method: request.method ?? 'GET',
            cache: 'no-store',
            ...(request.reauthToken ? { authToken: request.reauthToken, headers: { [REAUTH_HEADER]: '1' } } : {}),
            ...(request.body ? { body: JSON.stringify(request.body) } : {}),
        });
    } catch {
        throw new PrivacyApiError(0, 'network');
    }
    if (response.status === 204) return undefined as T;
    let payload: unknown = null;
    try {
        payload = await response.json();
    } catch {
        // corps vide ou non JSON
    }
    if (!response.ok) {
        const code = isRecord(payload) && typeof payload.error === 'string' ? payload.error : `http_${response.status}`;
        throw new PrivacyApiError(response.status, code);
    }
    return payload as T;
}
