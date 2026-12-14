import type { ApiPort } from '@/services/aiRuntime/ports';
import type { KeyTestResult } from '@/services/aiPersonalProviders';

/**
 * Service de recherche web choisi par l'org dans ses paramètres Synco AI (synco_api `services/ai/web/orgWebSearch.ts`).
 * Config lisible : `aiConfig.webSearch = { provider, hasApiKey }` ; la clé reste côté serveur, chiffrée. Absent : le
 * service par défaut de Synco. Une org avec un runtime actif cherche par lui seul, quel que soit ce réglage.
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
        keyPage: { label: 'Mojeek', url: 'https://www.mojeek.com/services/search/web-search-api/' },
    },
};

export interface OrgWebSearchConfig {
    provider: OrgWebSearchProvider;
    hasApiKey: boolean;
}

/** Lecture tolérante de `aiConfig.webSearch` ; `null` = service de Synco. */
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
