import { decryptThreadKeyWithRsa, privateKey, E2EEUnloked } from './crypto';
import { getCachedThreadKey, setCachedThreadKey } from './threadKeyCache';
import { acceptServedCurrentKey, threadMemberIds, UnprovenKeyError } from './keyVersions';
import { attestKey } from './keyAttestation';

/**
 * Clé d'un salon servie par `get-thread-access` (synco_ai_runtime/docs/plan/14 §3, §5.2) : version, enveloppe FC4,
 * épinglage à la version servie, cache. Un seul chemin pour tous les appelants (ThreadView, fichiers, partage, agent).
 *
 * L'appel envoie TOUJOURS `v: 2` : sans lui, l'API répond `updateRequired` sur un salon renouvelé (un ancien client
 * épinglerait K_n comme version 1).
 */

/** Réponse du socket `get-thread-access`. */
export interface ServedThreadAccess {
    encryptedKey?: string;
    error?: string;
    needsReadd?: boolean;
    updateRequired?: boolean;
    /** Version de la clé (absente = 1, ancienne API). */
    version?: number;
    creatorId?: string | null;
    commitment?: string | null;
    signature?: string | null;
    envelopeResetAt?: string | null;
    envelopeDelegationId?: string | null;
    /** Indice de l'API : des copies de cette clé attendent une enveloppe vérifiable. */
    unsigned?: boolean;
}

export const THREAD_ACCESS_PAYLOAD = (threadId: string) => ({ threadId, v: 2 as const });

export class ThreadUpdateRequiredError extends Error {
    constructor() {
        super("Mise à jour de l'application requise pour ouvrir ce salon : sa clé a été renouvelée.");
        this.name = 'ThreadUpdateRequiredError';
    }
}

/** Version servie : un entier ≥ 1, sinon 1 (ancienne API). Jamais une valeur inventée plus haute que celle servie. */
export const servedVersion = (access: Pick<ServedThreadAccess, 'version'>): number =>
    typeof access.version === 'number' && Number.isSafeInteger(access.version) && access.version >= 1 ? access.version : 1;

export interface OpenedThreadKey {
    key: CryptoKey;
    version: number;
    /** Faux : lecture seule, l'origine de la clé n'est pas prouvée sur cet appareil (KeyStanding, keyVersions.ts). */
    writable: boolean;
}

/**
 * Clé servie, pour ÉCRIRE ou la partager. Lève UnprovenKeyError si son origine n'est pas prouvée. Chemin par défaut : seule
 * la lecture d'un historique passe par openThreadKeyForReading.
 */
export async function openServedThreadKey(threadId: string, access: ServedThreadAccess): Promise<OpenedThreadKey> {
    const opened = await openThreadKeyForReading(threadId, access);
    if (!opened.writable) throw new UnprovenKeyError();
    return opened;
}

/**
 * Ouvre la clé servie : scellé `pq1` ou RSA, enveloppe FC4 (stricte pour une version ≥ 2, §3.4), épinglage à la version
 * servie, cache. Une clé déjà en cache avec la même copie scellée est rendue telle quelle ; une clé en lecture seule est
 * revérifiée à chaque fois, une preuve ayant pu arriver.
 */
export async function openThreadKeyForReading(threadId: string, access: ServedThreadAccess): Promise<OpenedThreadKey> {
    if (access.updateRequired) throw new ThreadUpdateRequiredError();
    if (!access.encryptedKey) throw new Error(access.error || 'Clé du salon indisponible.');
    const version = servedVersion(access);
    const cached = getCachedThreadKey(threadId);
    if (cached?.writable && cached.encryptedKey === access.encryptedKey && cached.version === version) return { key: cached.key, version, writable: true };
    // Réponse en retard sur un renouvellement déjà adopté : la clé plus récente reste la bonne.
    if (cached?.writable && cached.version > version) return { key: cached.key, version: cached.version, writable: true };
    if (!E2EEUnloked.value) throw new Error('Chiffrement de bout en bout verrouillé.');
    const key = await decryptThreadKeyWithRsa(access.encryptedKey, privateKey.value, { ctx: `thread:${threadId}`, version });
    // FC4 §1-2, 14 §3.4 : pas de retour en arrière, enveloppe, épingle.
    const standing = await acceptServedCurrentKey(key, `thread:${threadId}`, version, access, threadMemberIds(threadId));
    setCachedThreadKey(threadId, access.encryptedKey, key, version, standing.writable);
    if (standing.writable && (standing.needsEnvelope || access.unsigned)) void attestKey('thread', threadId, key, version);
    return { key, version, writable: standing.writable };
}

/** Demande la clé au serveur par `emit` (ack du socket) puis l'ouvre. L'appelant qui écrit vérifie `writable`. */
export async function loadThreadKey(
    threadId: string,
    emit: (payload: ReturnType<typeof THREAD_ACCESS_PAYLOAD>) => Promise<ServedThreadAccess | undefined>,
): Promise<OpenedThreadKey & { access: ServedThreadAccess }> {
    const access = (await emit(THREAD_ACCESS_PAYLOAD(threadId))) ?? { error: "Le serveur n'a pas répondu." };
    const opened = await openThreadKeyForReading(threadId, access);
    return { ...opened, access };
}
