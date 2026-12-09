/**
 * Un 429 bloque l'UI par un décompte global, sauf pour `/pin/unlock` (verrouillage de PIN, géré par l'écran
 * de PIN) et pour un appel qui gère lui-même son 429 (`localRateLimit: true`, ex. « 3 exports par jour »).
 */
/** Routes de Synco AI (`/api/orgs/:orgId/ai/...`) : leurs quotas sont propres à l'IA, l'app entière ne se fige pas. */
const AI_ROUTE = /\/api\/orgs\/[^/]+\/ai(?:\/|\?|$)/;

export const shouldShowRateLimitOverlay = (status: number, url: string, arg?: { localRateLimit?: boolean }): boolean =>
    status === 429 && !url.includes('/pin/unlock') && !AI_ROUTE.test(url) && arg?.localRateLimit !== true;
