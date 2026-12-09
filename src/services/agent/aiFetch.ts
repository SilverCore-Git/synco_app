import sfetch from '@/assets/utils/sfetch';

/**
 * Appels de la boucle de Synco AI (chat, proxy du modèle, exécution d'outils) : un 429 ne bloque pas l'app entière
 * (pas de décompte global) ; on attend le délai de l'API puis on réessaie, pour qu'une longue exécution continue au
 * lieu d'échouer. Au-delà de `MAX_RETRIES` essais ou d'un délai trop long, le 429 est rendu à l'appelant, qui
 * l'affiche dans la conversation. L'attente s'interrompt avec le signal de la requête (bouton Arrêter).
 */
export const AI_FETCH_MAX_RETRIES = 3;
/** Attente plafonnée : au-delà, mieux vaut dire à l'utilisateur ce qui se passe. */
export const AI_FETCH_MAX_WAIT_S = 60;

/** Secondes d'attente demandées par l'API (Retry-After en secondes ou en date HTTP, sinon RateLimit-Reset). */
export function retryAfterSeconds(headers: Headers, now = Date.now()): number {
    const raw = headers.get('Retry-After') ?? headers.get('RateLimit-Reset');
    if (!raw) return 5;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) return Math.max(1, Math.ceil(n));
    const at = Date.parse(raw);
    return Number.isNaN(at) ? 5 : Math.max(1, Math.ceil((at - now) / 1000));
}

const wait = (ms: number, signal?: AbortSignal | null): Promise<void> => new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', onAbort, { once: true });
});

export async function aiFetch(url: string, init: RequestInit & Record<string, unknown> = {}, deps: { fetch?: typeof sfetch } = {}): Promise<Response> {
    const doFetch = deps.fetch ?? sfetch;
    for (let attempt = 0; ; attempt++) {
        const res = await doFetch(url, { ...init, localRateLimit: true });
        if (res.status !== 429 || attempt >= AI_FETCH_MAX_RETRIES) return res;
        const seconds = retryAfterSeconds(res.headers);
        if (seconds > AI_FETCH_MAX_WAIT_S) return res;
        await wait(seconds * 1000, init.signal as AbortSignal | undefined);
    }
}
