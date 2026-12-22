/**
 * Découpage en lots des clés d'un nouveau salon. La création (POST /api/threads/{org|space}/:id) n'accepte que
 * THREAD_KEYS_BATCH copies scellées : dans une organisation ou un espace plus grand, les suivantes partent par lots
 * sur POST /api/threads/:threadId/keys (synco_api/src/services/threadKeyBatchService.ts).
 *
 * Sans dépendance au réseau ni à Vue : l'envoi est injecté, ce qui permet de tester les réessais.
 */

export const THREAD_KEYS_BATCH = 500;

export interface SealedKey { userId: string; encryptedKey: string }

/**
 * Premier lot (envoyé avec la création) et lots suivants. La copie du créateur est toujours dans le premier lot :
 * l'API n'accepte les lots suivants que de quelqu'un qui détient déjà la clé.
 */
export function splitKeyBatches(keys: SealedKey[], creatorId: string, size = THREAD_KEYS_BATCH): { first: SealedKey[]; rest: SealedKey[][] } {
    const own = keys.filter(k => k.userId === creatorId);
    const others = keys.filter(k => k.userId !== creatorId);
    const ordered = [...own, ...others];
    const rest: SealedKey[][] = [];
    for (let i = size; i < ordered.length; i += size) rest.push(ordered.slice(i, i + size));
    return { first: ordered.slice(0, size), rest };
}

/** Réponse d'un envoi de lot : statut HTTP, ou `null` si la requête n'a pas abouti (réseau). */
export type PostBatch = (keys: SealedKey[]) => Promise<number | null>;

export interface BatchRetryOptions {
    /** Tentatives par lot, première comprise. */
    attempts?: number;
    /** Attente avant la tentative n (n ≥ 2), en millisecondes. */
    delayMs?: (attempt: number) => number;
    sleep?: (ms: number) => Promise<void>;
}

/** Réseau, délai dépassé, trop de requêtes ou erreur serveur : un nouvel essai a des chances d'aboutir. */
const retriable = (status: number | null) => status === null || status === 408 || status === 429 || status >= 500;

/**
 * Envoie les lots un par un, chacun avec quelques réessais espacés. Un lot rejoué ne remplace aucune copie déjà
 * reçue côté serveur, réessayer est donc sans risque. Renvoie les destinataires dont le lot n'est pas passé.
 */
export async function deliverKeyBatches(batches: SealedKey[][], post: PostBatch, opts: BatchRetryOptions = {}): Promise<string[]> {
    const attempts = opts.attempts ?? 3;
    const delayMs = opts.delayMs ?? ((n: number) => 1000 * 2 ** (n - 2));
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
    const undelivered: string[] = [];
    for (const batch of batches) {
        let delivered = false;
        for (let attempt = 1; attempt <= attempts; attempt++) {
            if (attempt > 1) await sleep(delayMs(attempt));
            let status: number | null;
            try { status = await post(batch); } catch { status = null; }
            if (status !== null && status >= 200 && status < 300) { delivered = true; break; }
            if (!retriable(status)) break;
        }
        if (!delivered) undelivered.push(...batch.map(k => k.userId));
    }
    return undelivered;
}
