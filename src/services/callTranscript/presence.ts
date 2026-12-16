/**
 * Présence dans une transcription (I2) : l'API n'inscrit un participant que si LiveKit le voit DANS la salle. Juste
 * après la connexion, LiveKit peut ne pas encore le voir (`403 not_in_call`) : on réessaie, peu et borné.
 * Être inscrit compte même sans accord : les personnes qui refusent ou ne répondent pas reçoivent aussi le dossier (G10).
 */

export const PRESENCE_TRIES = 5;
export const PRESENCE_RETRY_MS = 2000;

type PresenceResult = { ok: true } | { ok: false; code: string };

export async function announcePresence(
    post: () => Promise<PresenceResult>,
    opts: { stillWanted: () => boolean; wait?: (ms: number) => Promise<void>; tries?: number; retryMs?: number },
): Promise<boolean> {
    const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const tries = opts.tries ?? PRESENCE_TRIES;
    for (let i = 0; i < tries; i++) {
        if (!opts.stillWanted()) return false;
        const r = await post();
        if (r.ok) return true;
        if (r.code !== 'not_in_call') return false;
        if (i < tries - 1) await wait(opts.retryMs ?? PRESENCE_RETRY_MS);
    }
    return false;
}
