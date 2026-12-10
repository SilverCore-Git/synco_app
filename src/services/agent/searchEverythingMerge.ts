/**
 * Messages dans `search_everything` (L15z) : le serveur ne lit pas les messages (chiffrés) et répond
 * `messages: { delegated: true }` quand le module `messages` est demandé. L'APPAREIL lance alors la recherche locale
 * (messages déchiffrés dans l'index de l'appareil) et fusionne ses résultats à ceux du serveur. Aucun contenu de
 * message n'est envoyé à l'API : seule la requête de l'utilisateur, déjà transmise au serveur, sert à chercher en local.
 * Fonctions pures.
 */

/** Résultat brut de l'index local (`localSearchDB.searchByVector`) : seuls ces champs sont lus. */
export interface LocalSearchHit {
    id?: unknown;
    type?: unknown;
    textContent?: unknown;
    metadata?: { threadId?: unknown; senderName?: unknown; createdAt?: unknown } | null;
}

/** Extrait d'un message rendu au modèle : borné, comme les autres résultats de recherche. */
export const MESSAGE_SNIPPET_MAX = 300;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 30;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** Les messages sont demandés : module `messages` listé, ou aucun module précisé (tous). */
export function wantsMessages(args: unknown): boolean {
    if (!isRecord(args)) return true;
    const modules = args.modules;
    return !Array.isArray(modules) || modules.length === 0 || modules.includes('messages');
}

/** Plafond de résultats demandé (celui de l'outil : 20 par défaut, 30 au plus). */
export function limitOf(args: unknown): number {
    const l = isRecord(args) ? args.limit : undefined;
    return typeof l === 'number' && Number.isInteger(l) && l >= 1 ? Math.min(l, MAX_LIMIT) : DEFAULT_LIMIT;
}

/** Le serveur a laissé la recherche des messages à l'appareil (`messages.delegated`). */
export function isMessagesDelegated(result: unknown): result is Record<string, unknown> & { hits: unknown[] } {
    return isRecord(result) && Array.isArray(result.hits) && isRecord(result.messages) && result.messages.delegated === true;
}

/** Un résultat local de type message, au format des résultats de `search_everything` ; `null` si ce n'en est pas un. */
export function toMessageHit(hit: LocalSearchHit): { ref: string; module: 'messages'; title: string; snippet: string; updatedAt?: string; threadId?: string } | null {
    const id = str(hit.id);
    if (!id || hit.type !== 'MESSAGE') return null;
    const text = typeof hit.textContent === 'string' ? hit.textContent : '';
    const chars = [...text];
    const snippet = chars.length > MESSAGE_SNIPPET_MAX ? `${chars.slice(0, MESSAGE_SNIPPET_MAX - 1).join('')}…` : text;
    const sender = str(hit.metadata?.senderName);
    const createdAt = hit.metadata?.createdAt;
    const date = typeof createdAt === 'string' || typeof createdAt === 'number' || createdAt instanceof Date ? new Date(createdAt) : null;
    const threadId = str(hit.metadata?.threadId);
    return {
        ref: `message:${id}`, module: 'messages', title: sender ? `Message de ${sender}` : 'Message', snippet,
        ...(date && !Number.isNaN(date.getTime()) ? { updatedAt: date.toISOString() } : {}),
        ...(threadId ? { threadId } : {}),
    };
}

/**
 * Fusionne les résultats locaux dans la réponse du serveur : ceux du serveur d'abord (déjà classés), puis les
 * messages, au plus `limit` en tout (`truncated` si d'autres existent). La mention « recherche déléguée » est
 * remplacée par un état « fusionné » : le modèle n'a plus à lancer `search_messages`.
 */
export function mergeMessageHits<R extends Record<string, unknown> & { hits: unknown[] }>(result: R, local: readonly LocalSearchHit[], limit: number): R {
    const messages = local.map(toMessageHit).filter((h): h is NonNullable<ReturnType<typeof toMessageHit>> => h !== null);
    const all = [...result.hits, ...messages];
    const hits = all.slice(0, limit);
    return {
        ...result,
        hits,
        truncated: result.truncated === true || all.length > limit,
        messages: { merged: true, count: messages.length, note: 'Messages cherchés sur l’appareil (contenu déchiffré localement) et fusionnés dans `hits`.' },
    };
}
