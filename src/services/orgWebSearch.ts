import type { ApiPort } from '@/services/aiRuntime/ports';
import type { KeyTestResult } from '@/services/aiPersonalProviders';

/**
 * Service de recherche web choisi par l'org dans ses paramètres Synco AI (synco_api `services/ai/web/orgWebSearch.ts`).
 * Config lisible : `aiConfig.webSearch = { provider, hasApiKey }` ; la clé reste côté serveur, chiffrée. Absent : aucun
 * service (« Aucun »), pas de recherche web hors runtime. Une org avec un runtime actif cherche par lui seul.
 */

export const ORG_WEB_SEARCH_PROVIDERS = ['linkup', 'brave', 'staan', 'mojeek'] as const;
export type OrgWebSearchProvider = (typeof ORG_WEB_SEARCH_PROVIDERS)[number];

export const isOrgWebSearchProvider = (v: unknown): v is OrgWebSearchProvider =>
    typeof v === 'string' && (ORG_WEB_SEARCH_PROVIDERS as readonly string[]).includes(v);

export interface OrgWebSearchMeta {
    id: OrgWebSearchProvider;
    name: string;
    desc: string;
    /** Page où l'admin crée sa clé. */
    keyPage: { label: string; url: string };
}

export const ORG_WEB_SEARCH_META: Record<OrgWebSearchProvider, OrgWebSearchMeta> = {
    linkup: {
        id: 'linkup', name: 'Linkup',
        desc: 'Service européen (Paris) pensé pour les IA. Environ 5 $ les 1 000 recherches, crédit gratuit chaque mois.',
        keyPage: { label: 'Linkup', url: 'https://app.linkup.so' },
    },
    brave: {
        id: 'brave', name: 'Brave Search',
        desc: 'Index indépendant. Environ 5 $ les 1 000 recherches, 5 $ de crédit offerts chaque mois (carte bancaire demandée).',
        keyPage: { label: 'Brave Search', url: 'https://api-dashboard.search.brave.com' },
    },
    staan: {
        id: 'staan', name: 'Staan',
        desc: 'Index européen (Qwant et Ecosia), données dans l\'UE. 1 000 recherches gratuites par mois, puis quelques euros les 1 000.',
        keyPage: { label: 'Staan', url: 'https://staan.ai' },
    },
    mojeek: {
        id: 'mojeek', name: 'Mojeek',
        desc: 'Index indépendant britannique, sans pistage.',
        keyPage: { label: 'Mojeek', url: 'https://accounts.mojeek.com' },
    },
};

export interface OrgWebSearchConfig {
    provider: OrgWebSearchProvider;
    hasApiKey: boolean;
}

/** Lecture tolérante de `aiConfig.webSearch` ; `null` = aucun service relié (pas de recherche web hors runtime). */
export function readOrgWebSearch(aiConfig: unknown): OrgWebSearchConfig | null {
    const raw = (aiConfig as { webSearch?: unknown } | null | undefined)?.webSearch;
    if (!raw || typeof raw !== 'object') return null;
    const { provider, hasApiKey } = raw as { provider?: unknown; hasApiKey?: unknown };
    return isOrgWebSearchProvider(provider) ? { provider, hasApiKey: hasApiKey === true } : null;
}

/**
 * Valeur envoyée dans `aiConfig.webSearch` : `null` retire le service de l'org et toutes ses clés (retour au service
 * de Synco) ; sinon le service, avec la clé seulement si elle vient d'être collée (absente = clé enregistrée gardée).
 */
export function webSearchPayload(provider: OrgWebSearchProvider | null, apiKey: string): { provider: OrgWebSearchProvider; apiKey?: string } | null {
    if (!provider) return null;
    const key = apiKey.trim();
    return key ? { provider, apiKey: key } : { provider };
}

/**
 * « Tester la clé » : une vraie recherche d'un résultat, faite par le serveur de Synco (`POST …/ai/web/test-provider`).
 * Sans clé collée, le serveur reprend celle enregistrée pour ce service.
 */
export async function testWebSearchKey(api: ApiPort, orgId: string, provider: OrgWebSearchProvider, apiKey?: string): Promise<KeyTestResult> {
    try {
        const key = apiKey?.trim();
        const res = await api.request('POST', `/api/orgs/${encodeURIComponent(orgId)}/ai/web/test-provider`, key ? { provider, apiKey: key } : { provider });
        if (res.status >= 200 && res.status < 300) return { ok: true, code: 'ok' };
        if (res.status === 429) return { ok: false, code: 'rate_limited' };
        if (res.status === 504) return { ok: false, code: 'unreachable' };
        if (res.status === 400) return { ok: false, code: 'invalid_key' };
        return { ok: false, code: 'provider_error' };
    } catch {
        return { ok: false, code: 'network' };
    }
}

/** État du compte chez le service relié (`GET …/ai/web/provider-status`, synco_api `webSearchAccount.ts`). */
export type WebSearchAccount =
    | { kind: 'credits'; balance: number; currency: 'USD' }
    | { kind: 'monthly_quota'; limit: number; remaining: number; resetsAt: string; observedAt: string }
    | { kind: 'pay_as_you_go'; observedAt: string }
    | { kind: 'monthly_usage'; used: number; from: string; to: string };

export type WebSearchAccountError = 'unsupported' | 'not_observed' | 'key_rejected' | 'scope_not_granted' | 'unreachable' | 'provider_error';

export interface WebSearchStatus {
    provider: OrgWebSearchProvider | null;
    account: WebSearchAccount | null;
    error?: WebSearchAccountError;
    checkedAt?: string;
    /** Quotas de Synco sur l'heure en cours, pour toute l'org. */
    synco: { searches: number; searchLimit: number; fetches: number; fetchLimit: number; resetsAt: string | null };
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === 'string';

function readAccount(v: unknown): WebSearchAccount | null {
    if (!v || typeof v !== 'object') return null;
    const a = v as Record<string, unknown>;
    switch (a.kind) {
        case 'credits': return num(a.balance) ? { kind: 'credits', balance: a.balance, currency: 'USD' } : null;
        case 'monthly_quota':
            return num(a.limit) && num(a.remaining) && str(a.resetsAt) && str(a.observedAt)
                ? { kind: 'monthly_quota', limit: a.limit, remaining: a.remaining, resetsAt: a.resetsAt, observedAt: a.observedAt } : null;
        case 'pay_as_you_go': return str(a.observedAt) ? { kind: 'pay_as_you_go', observedAt: a.observedAt } : null;
        case 'monthly_usage': return num(a.used) && str(a.from) && str(a.to) ? { kind: 'monthly_usage', used: a.used, from: a.from, to: a.to } : null;
        default: return null;
    }
}

const ACCOUNT_ERRORS: readonly string[] = ['unsupported', 'not_observed', 'key_rejected', 'scope_not_granted', 'unreachable', 'provider_error'];

/** Lecture de l'état ; lève une erreur si la route répond autre chose que 200 (droits, réseau). */
export async function fetchWebSearchStatus(api: ApiPort, orgId: string, refresh = false): Promise<WebSearchStatus> {
    const res = await api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}/ai/web/provider-status${refresh ? '?refresh=1' : ''}`);
    if (res.status !== 200 || !res.body || typeof res.body !== 'object') throw new Error(`status ${res.status}`);
    const b = res.body as Record<string, unknown>;
    const s = (b.synco && typeof b.synco === 'object' ? b.synco : {}) as Record<string, unknown>;
    return {
        provider: isOrgWebSearchProvider(b.provider) ? b.provider : null,
        account: readAccount(b.account),
        ...(str(b.error) && ACCOUNT_ERRORS.includes(b.error) && { error: b.error as WebSearchAccountError }),
        ...(str(b.checkedAt) && { checkedAt: b.checkedAt }),
        synco: {
            searches: num(s.searches) ? s.searches : 0,
            searchLimit: num(s.searchLimit) ? s.searchLimit : 0,
            fetches: num(s.fetches) ? s.fetches : 0,
            fetchLimit: num(s.fetchLimit) ? s.fetchLimit : 0,
            resetsAt: str(s.resetsAt) ? s.resetsAt : null,
        },
    };
}

/** Phrase pour un état du compte que le service ne donne pas. */
export function accountErrorMessage(error: WebSearchAccountError, provider: OrgWebSearchProvider): string {
    const name = ORG_WEB_SEARCH_META[provider].name;
    switch (error) {
        case 'unsupported': return `${name} ne fournit pas ces informations par son API : consultez votre espace sur son site.`;
        case 'not_observed': return `${name} indique son quota avec chaque recherche : il s'affichera après la prochaine recherche ou un test de la clé.`;
        case 'key_rejected': return `${name} refuse la clé enregistrée. Collez-en une nouvelle puis enregistrez.`;
        case 'scope_not_granted': return `Cette clé ne peut que chercher. Pour voir la consommation ici, créez la clé dans la console ${name}.`;
        case 'unreachable': return `Synco n'a pas pu joindre ${name}. Réessayez dans un instant.`;
        default: return `${name} a répondu par une erreur : l'état du compte n'a pas pu être lu.`;
    }
}
