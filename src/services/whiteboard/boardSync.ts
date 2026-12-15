/** Parties pures de la synchronisation d'un tableau (useBoardSession.ts), testables sans socket. */

/** Taille de JSON en clair par message (le relais accepte ~190 Kio chiffrés). */
export const MAX_JSON_CHARS = 120_000;
export const MAX_ELEMENTS_PER_MESSAGE = 10_000;

/** Découpe une liste d'éléments en lots dont le JSON reste sous la borne. */
export function chunkElements<T>(elements: readonly T[], maxChars = MAX_JSON_CHARS): T[][] {
    const out: T[][] = [];
    let batch: T[] = [];
    let size = 2;
    for (const el of elements) {
        const n = JSON.stringify(el).length + 1;
        if (batch.length > 0 && (size + n > maxChars || batch.length >= MAX_ELEMENTS_PER_MESSAGE)) {
            out.push(batch);
            batch = [];
            size = 2;
        }
        batch.push(el);
        size += n;
    }
    if (batch.length) out.push(batch);
    return out;
}

/** Élection de l'enregistreur : l'écrivain de plus petit identifiant de socket (même résultat chez tous). */
export function electSaver(writers: string[]): string | null {
    return writers.length ? [...writers].sort()[0]! : null;
}
