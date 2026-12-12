import sfetch from '@/assets/utils/sfetch';
import { canonical, fetchArgs, searchArgs } from './localWebGuard';
import { htmlToText, plainText } from './webHtml';

/**
 * Exécution de `web_search` et `web_fetch` par l'API (org sans runtime actif), APRÈS la garde de l'appareil
 * (`localWebGuard.ts`) ou l'accord de l'utilisateur. Résultats au même format que ceux du worker du runtime
 * (synco_ai_runtime/crates/worker/src/tools/web.rs) : `{ query, results }` et `{ url, source, contentType, text,
 * truncated, title? }` ; erreur `{ error: 'web_…', status? }`. Pas de nouvel essai sur un 429 : le quota est horaire.
 */

export const WEB_API_TOOLS: readonly string[] = ['web_search', 'web_fetch'];
export const isApiWebTool = (name: string): boolean => WEB_API_TOOLS.includes(name);

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const webError = async (res: Response): Promise<{ error: string; status?: number }> => {
    const body = await res.json().catch(() => null) as { error?: unknown; status?: unknown } | null;
    const code = typeof body?.error === 'string' && body.error.length <= 40 ? body.error : null;
    const error = code && (code.startsWith('web_') || code === 'feature_not_allowed') ? code : 'web_provider';
    return { error, ...(typeof body?.status === 'number' && { status: body.status }) };
};

const post = (f: Fetcher, url: string, body: unknown) => f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function runApiWebTool(orgId: string, name: string, args: unknown, f: Fetcher = sfetch as unknown as Fetcher): Promise<unknown> {
    const base = `/api/orgs/${encodeURIComponent(orgId)}/ai/web`;
    if (name === 'web_search') {
        const a = searchArgs(args);
        if (!a) return { error: 'web_bad_request' };
        const res = await post(f, `${base}/search`, a);
        if (!res.ok) return webError(res);
        const parsed = await res.json().catch(() => null) as { results?: unknown } | null;
        const results = (Array.isArray(parsed?.results) ? parsed.results : [])
            .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as { url?: unknown }).url === 'string' && !!canonical((r as { url: string }).url))
            .slice(0, 10);
        return { query: a.query, results };
    }
    if (name === 'web_fetch') {
        const a = fetchArgs(args);
        if (!a) return { error: 'web_url_refused' };
        const res = await post(f, `${base}/fetch`, { url: a.url.href });
        if (!res.ok) return webError(res);
        const page = await res.json().catch(() => null) as { finalUrl?: unknown; contentType?: unknown; body?: unknown } | null;
        if (!page || typeof page.body !== 'string') return { error: 'web_provider' };
        const ct = (typeof page.contentType === 'string' ? page.contentType : '').toLowerCase();
        const finalUrl = typeof page.finalUrl === 'string' && canonical(page.finalUrl) ? page.finalUrl : a.url.href;
        let host = '';
        try {
            host = new URL(finalUrl).hostname;
        } catch {
            /* déjà contrôlée */
        }
        const { title, text } = ct.startsWith('text/html')
            ? htmlToText(page.body, a.maxChars + 1)
            : { title: undefined, text: plainText(page.body, a.maxChars + 1) };
        const chars = [...text];
        return {
            url: finalUrl,
            source: `web:${host}`,
            contentType: ct.split(';')[0]!.trim(),
            text: chars.slice(0, a.maxChars).join(''),
            truncated: chars.length > a.maxChars,
            ...(title && { title }),
        };
    }
    return { error: 'web_unavailable' };
}

const NAMES_TTL_MS = 10 * 60_000;
const namesCache = new Map<string, { at: number; names: Promise<string[]> }>();

/**
 * Noms des membres pour la garde (`GET /ai/web/guard-names`), gardés 10 minutes par org. Échec : la promesse est
 * rejetée et oubliée ; l'appelant ne doit alors RIEN envoyer sans confirmation (garde incomplète).
 */
export function guardNamesFor(orgId: string, f: Fetcher = sfetch as unknown as Fetcher, now: () => number = Date.now): Promise<string[]> {
    const hit = namesCache.get(orgId);
    if (hit && now() - hit.at < NAMES_TTL_MS) return hit.names;
    const names = (async () => {
        const res = await f(`/api/orgs/${encodeURIComponent(orgId)}/ai/web/guard-names`, { method: 'GET' });
        if (!res.ok) throw new Error('web_guard_names');
        const body = await res.json().catch(() => null) as { names?: unknown } | null;
        if (!Array.isArray(body?.names)) throw new Error('web_guard_names');
        return body.names.filter((n): n is string => typeof n === 'string');
    })();
    names.catch(() => namesCache.delete(orgId));
    namesCache.set(orgId, { at: now(), names });
    return names;
}
