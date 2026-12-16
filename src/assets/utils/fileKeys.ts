import { getWorkspaceKey, getWorkspaceKeyAtVersion } from './workspaceCrypto';
import { getDMConversationKey } from './dmCrypto';
import { getCachedThreadKey } from './threadKeyCache';
import { loadThreadKey, type ServedThreadAccess } from './threadKeys';
import { chainPageFetcher, deriveKeyAtVersion } from './keyVersions';
import useWSocket from '@/composables/useWSocket';
import { resolveSupportTicketKey } from '@/services/support/keys';
import type { SupportChannel } from '@/types/support';

/**
 * Clé qui emballe la DEK d'un fichier (KEK), selon son contexte. Tout
 * fichier est chiffré de bout en bout : un contexte sans clé partagée est
 * refusé plutôt qu'envoyé en clair.
 *
 *   salon d'organisation  → clé du salon (ses membres, comme ses messages). PRIORITAIRE : un fichier peut porter à la
 *                           fois un espace (rangement) et un salon (clé), comme les transcriptions d'appel rangées
 *                           dans les fichiers de l'espace du salon ; la clé est alors celle du salon (G11)
 *   espace                → clé d'espace (tous les membres)
 *   conversation DM       → clé de conversation (les 2 participants)
 *   ticket de support     → clé du canal du ticket (PUBLIC : client +
 *                           équipe ; INTERNAL : équipe seulement)
 */

export interface FileKeyContext {
    workspaceId?: string | null;
    dmPeerId?: string | null;
    threadId?: string | null;
    supportTicketId?: string | null;
    /** Canal du ticket ; PUBLIC par défaut (le seul accessible au client). */
    supportChannel?: SupportChannel | null;
}

export class NoFileKeyError extends Error {
    constructor() {
        super('Aucune clé de chiffrement disponible pour ce contexte : le fichier ne peut pas être chiffré de bout en bout.');
        this.name = 'NoFileKeyError';
    }
}

const THREAD_KEY_TIMEOUT_MS = 15000;

/** Clé courante d'un salon et sa version : cache de session, sinon demandée au serveur (get-thread-access, `v: 2`). */
export async function getThreadKey(threadId: string): Promise<{ key: CryptoKey; version: number }> {
    const cached = getCachedThreadKey(threadId);
    if (cached) return { key: cached.key, version: cached.version };

    const socket = (await useWSocket()).value;
    if (!socket) throw new Error('Non connecté au serveur.');
    const { key, version } = await loadThreadKey(threadId, (payload) => new Promise((resolve) => {
        socket.timeout(THREAD_KEY_TIMEOUT_MS).emit('get-thread-access', payload, (err: Error | null, res: ServedThreadAccess) => {
            resolve(err ? { error: "Le serveur n'a pas répondu." } : res);
        });
    }));
    return { key, version };
}

/** Clé d'un salon en une version donnée : la courante, ou une ancienne dérivée par la chaîne (14 §3.3). */
export async function getThreadKeyAtVersion(threadId: string, version: number): Promise<CryptoKey> {
    const current = await getThreadKey(threadId);
    return deriveKeyAtVersion(`thread:${threadId}`, current, version, chainPageFetcher('thread', threadId));
}

/** KEK et sa version pour le contexte, ou NoFileKeyError. */
export async function resolveFileKek(context: FileKeyContext): Promise<{ key: CryptoKey; version: number }> {
    // Version COURANTE de la clé du salon (14 §3.1) : un fichier écrit sous une version retirée serait refusé par l'API.
    // Le salon passe AVANT l'espace : sinon un fichier de salon rangé dans un dossier d'espace serait emballé sous la clé
    // d'espace, lisible de tous les membres de l'espace.
    if (context.threadId) return getThreadKey(context.threadId);
    if (context.workspaceId) return getWorkspaceKey(context.workspaceId);
    if (context.dmPeerId) return getDMConversationKey(context.dmPeerId);
    // Clés de ticket : une seule version (1), comme les salons.
    if (context.supportTicketId) return { key: await resolveSupportTicketKey(context.supportTicketId, context.supportChannel ?? 'PUBLIC'), version: 1 };
    throw new NoFileKeyError();
}

/**
 * KEK d'un fichier EXISTANT, en la version qui emballe sa clé (`keyVersion` des métadonnées) : la courante ou une ancienne
 * dérivée par la chaîne (salon, espace) ; une ancienne version d'espace sans maillon est lue par copie (`?version=`).
 */
export async function resolveFileKekAtVersion(context: FileKeyContext, version: number): Promise<CryptoKey> {
    if (context.threadId) return getThreadKeyAtVersion(context.threadId, version);
    if (context.workspaceId) return getWorkspaceKeyAtVersion(context.workspaceId, version);
    return (await resolveFileKek(context)).key;
}

/** Un fichier peut-il être chiffré dans ce contexte ? (pour griser l'ajout de pièces jointes) */
export const hasFileKeyContext = (context: FileKeyContext) =>
    !!(context.workspaceId || context.dmPeerId || context.threadId || context.supportTicketId);
