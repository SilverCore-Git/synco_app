/**
 * Synchro de la liste des conversations Synco AI du dock, poussée par le serveur au lieu d'être sondée.
 *
 * synco_api émet `ai:sessions-changed { orgId }` dans la room `user:` du propriétaire dès qu'une conversation
 * est créée, supprimée ou change de statut, de titre ou de régime (src/lib/aiSessionEvents.ts). Le signal
 * ne porte aucun contenu : on relit `GET /ai/sessions` (fetchSessions), qui déchiffre les titres.
 *
 * Un signal manqué pendant une coupure est rattrapé à la reconnexion (`connect`).
 */

export const SESSIONS_CHANGED_EVENT = 'ai:sessions-changed';
export const REFRESH_DEBOUNCE_MS = 150;

export interface SessionsSyncSocket {
    on(event: string, listener: (payload?: unknown) => void): unknown;
    off(event: string, listener: (payload?: unknown) => void): unknown;
}

const orgOf = (p: unknown): string | null =>
    p && typeof p === 'object' && typeof (p as { orgId?: unknown }).orgId === 'string' ? (p as { orgId: string }).orgId : null;

/** Branche la synchro ; rend la fonction de débranchement (qui annule aussi une relecture en attente). */
export function bindSessionsSync(
    socket: SessionsSyncSocket,
    currentOrgId: () => string | null,
    refresh: () => void,
    debounceMs = REFRESH_DEBOUNCE_MS,
): () => void {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
        if (!currentOrgId()) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; refresh(); }, debounceMs);
    };
    const onChanged = (p?: unknown) => { if (orgOf(p) === currentOrgId()) schedule(); };
    const onConnect = () => schedule();
    socket.on(SESSIONS_CHANGED_EVENT, onChanged);
    socket.on('connect', onConnect);
    return () => {
        if (timer) clearTimeout(timer);
        timer = null;
        socket.off(SESSIONS_CHANGED_EVENT, onChanged);
        socket.off('connect', onConnect);
    };
}
