import type { IdentityTransition } from './e2eeV4';
import sfetch from './sfetch';

/**
 * Lecture des chaînes de transitions (clés publiques et signatures ; vérifiées par l'appelant, keyTrust.ts).
 *
 * Après la migration v5, presque chaque contact a une chaîne : lues une par une, elles épuisaient le quota de l'API dans
 * une grande organisation, et une chaîne illisible passe pour une clé changée (fausse alerte). Les demandes du même tour
 * de boucle partent donc ensemble. Un serveur qui ne connaît pas la lecture groupée répond 404 : on lit alors une par une.
 */
const LOOKUP_MAX = 50; // borne de l'API

type Waiter = { resolve: (c: IdentityTransition[]) => void; reject: (e: unknown) => void };
let pending = new Map<string, Waiter[]>();

async function readOne(userId: string): Promise<IdentityTransition[]> {
    const res = await sfetch(`/api/e2ee/v4/users/${encodeURIComponent(userId)}/transitions`);
    if (!res.ok) throw new Error(`transitions HTTP ${res.status}`);
    const body = await res.json();
    return Array.isArray(body) ? (body as IdentityTransition[]) : [];
}

/** null : lecture groupée inconnue de ce serveur. */
async function readMany(userIds: string[]): Promise<Record<string, IdentityTransition[]> | null> {
    const res = await sfetch('/api/e2ee/v5/transitions/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userIds }),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`transitions HTTP ${res.status}`);
    const chains = (await res.json() as { chains?: unknown } | null)?.chains;
    return chains && typeof chains === 'object' ? chains as Record<string, IdentityTransition[]> : null;
}

async function flush(): Promise<void> {
    const batch = pending;
    pending = new Map();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += LOOKUP_MAX) {
        const chunk = ids.slice(i, i + LOOKUP_MAX);
        const settle = (id: string, read: Promise<IdentityTransition[]>) =>
            read.then((c) => batch.get(id)!.forEach((w) => w.resolve(c)), (e) => batch.get(id)!.forEach((w) => w.reject(e)));
        try {
            const chains = await readMany(chunk);
            for (const id of chunk) {
                const own = chains && Object.prototype.hasOwnProperty.call(chains, id) ? chains[id] : [];
                await settle(id, chains ? Promise.resolve(Array.isArray(own) ? own : []) : readOne(id));
            }
        } catch (e) {
            for (const id of chunk) await settle(id, Promise.reject(e));
        }
    }
}

export function readIdentityChain(userId: string): Promise<IdentityTransition[]> {
    return new Promise((resolve, reject) => {
        if (pending.size === 0) setTimeout(() => { void flush(); }, 0);
        pending.set(userId, [...(pending.get(userId) ?? []), { resolve, reject }]);
    });
}
