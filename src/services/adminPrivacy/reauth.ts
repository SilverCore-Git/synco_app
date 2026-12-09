/**
 * Contrôles locaux d'un jeton obtenu par reconnexion (`prompt=login`, PC167). Ce n'est qu'un garde-fou de
 * l'app (même compte, frais) : le serveur vérifie `auth_time` lui-même (en-tête X-Synco-Reauth).
 */
import { DeviceConfirmationError } from './guard';

export const REAUTH_MAX_AGE_SECONDS = 300;

export interface TokenClaims { sub?: string; auth_time?: number }

export function tokenClaims(token: string): TokenClaims {
    const part = token.split('.')[1];
    if (!part) return {};
    try {
        const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
        const raw: unknown = JSON.parse(json);
        if (typeof raw !== 'object' || raw === null) return {};
        const { sub, auth_time } = raw as Record<string, unknown>;
        return { ...(typeof sub === 'string' ? { sub } : {}), ...(typeof auth_time === 'number' ? { auth_time } : {}) };
    } catch {
        return {};
    }
}

/** Refuse un jeton d'un autre compte, sans `auth_time`, ou plus vieux que 5 minutes. */
export function assertFreshSameUser(token: string, currentSub: string | undefined, nowMs: number = Date.now()): void {
    const { sub, auth_time } = tokenClaims(token);
    if (!currentSub || sub !== currentSub) throw new DeviceConfirmationError('reauth_failed');
    if (auth_time === undefined || Math.floor(nowMs / 1000) - auth_time > REAUTH_MAX_AGE_SECONDS) throw new DeviceConfirmationError('reauth_failed');
}
