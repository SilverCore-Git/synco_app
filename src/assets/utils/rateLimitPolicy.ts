/**
 * Un 429 bloque l'UI par un décompte global, sauf pour `/pin/unlock` (verrouillage de PIN, géré par l'écran
 * de PIN) et pour un appel qui gère lui-même son 429 (`localRateLimit: true`, ex. « 3 exports par jour »).
 */
export const shouldShowRateLimitOverlay = (status: number, url: string, arg?: { localRateLimit?: boolean }): boolean =>
    status === 429 && !url.includes('/pin/unlock') && arg?.localRateLimit !== true;
