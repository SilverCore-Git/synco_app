import type { ApiPort } from '@/services/aiRuntime/ports';

/**
 * Compte d'un fournisseur IA de l'org (`GET …/ai/provider-account?provider=`, synco_api `services/ai/providerAccount.ts`) :
 * consommation mesurée par Synco (appels faits avec la clé de l'org) et dernières limites renvoyées par le fournisseur.
 * Aucun fournisseur ne donne de solde avec une clé d'inférence.
 */

export const ACCOUNT_PROVIDERS = ['openai', 'mistral', 'gemini', 'anthropic'] as const;
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];
export const isAccountProvider = (v: unknown): v is AccountProvider =>
    typeof v === 'string' && (ACCOUNT_PROVIDERS as readonly string[]).includes(v);

export interface MonthUsage {
    month: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    reasoningTokens: number;
}

export interface RateLimit {
    unit: 'requests' | 'tokens' | 'input_tokens' | 'output_tokens';
    window: 'minute' | 'day' | 'month' | null;
    limit: number;
    remaining: number;
    resetsAt?: string;
}

export interface ProviderAccount {
    usage: MonthUsage[];
    rateLimits: { limits: RateLimit[]; observedAt: string } | null;
    rateLimitsUnsupported: boolean;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const UNITS: readonly string[] = ['requests', 'tokens', 'input_tokens', 'output_tokens'];
const WINDOWS: readonly unknown[] = ['minute', 'day', 'month', null];

function readUsage(v: unknown): MonthUsage | null {
    if (!v || typeof v !== 'object') return null;
    const u = v as Record<string, unknown>;
    if (typeof u.month !== 'string' || !/^\d{4}-\d{2}$/.test(u.month)) return null;
    return {
        month: u.month,
        requests: num(u.requests) ? u.requests : 0,
        inputTokens: num(u.inputTokens) ? u.inputTokens : 0,
        outputTokens: num(u.outputTokens) ? u.outputTokens : 0,
        reasoningTokens: num(u.reasoningTokens) ? u.reasoningTokens : 0,
    };
}

function readLimit(v: unknown): RateLimit | null {
    if (!v || typeof v !== 'object') return null;
    const l = v as Record<string, unknown>;
    if (!UNITS.includes(l.unit as string) || !WINDOWS.includes(l.window ?? null) || !num(l.limit) || !num(l.remaining)) return null;
    return {
        unit: l.unit as RateLimit['unit'], window: (l.window ?? null) as RateLimit['window'], limit: l.limit, remaining: l.remaining,
        ...(typeof l.resetsAt === 'string' && { resetsAt: l.resetsAt }),
    };
}

/** Lecture ; lève une erreur si la route répond autre chose que 200 (droits, réseau). */
export async function fetchProviderAccount(api: ApiPort, orgId: string, provider: AccountProvider): Promise<ProviderAccount> {
    const res = await api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}/ai/provider-account?provider=${provider}`);
    if (res.status !== 200 || !res.body || typeof res.body !== 'object') throw new Error(`status ${res.status}`);
    const b = res.body as Record<string, unknown>;
    const rl = b.rateLimits as { limits?: unknown; observedAt?: unknown } | null | undefined;
    const limits = Array.isArray(rl?.limits) ? rl.limits.map(readLimit).filter((l): l is RateLimit => !!l) : [];
    return {
        usage: Array.isArray(b.usage) ? b.usage.map(readUsage).filter((u): u is MonthUsage => !!u) : [],
        rateLimits: limits.length && typeof rl?.observedAt === 'string' ? { limits, observedAt: rl.observedAt } : null,
        rateLimitsUnsupported: b.rateLimitsUnsupported === true,
    };
}

/** Libellé d'une limite : « Requêtes par minute », « Jetons d'entrée par minute », « Jetons par mois »… */
export function rateLimitLabel(l: Pick<RateLimit, 'unit' | 'window'>): string {
    const what = { requests: 'Requêtes', tokens: 'Jetons', input_tokens: "Jetons d'entrée", output_tokens: 'Jetons de sortie' }[l.unit];
    const per = l.window === 'minute' ? ' par minute' : l.window === 'day' ? ' par jour' : l.window === 'month' ? ' par mois' : '';
    return what + per;
}

/** « décembre 2026 » pour « 2026-12 ». */
export function monthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y!, (m ?? 1) - 1, 1)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
