/**
 * Pièces jointes réelles d'un transcript (15 §3.2, §5.2) : le prompt n'active `resources` et `dm_excerpt` que si les
 * messages de l'utilisateur en portent. Mêmes plafonds que le worker du runtime : une référence illisible est écartée,
 * 5 au plus par message, 20 pour la conversation, l'extrait de MP compris.
 */
import { isValidRef, MAX_REFS_PER_MESSAGE, MAX_RESOURCES, type MessageAttachments } from '@/services/aiRuntime/conversation/attachments';

export interface AttachmentCounts { resources: number; dmExcerpts: number }

export function countAttachments(messages: ReadonlyArray<{ role?: string; attachments?: Partial<MessageAttachments> | null }>): AttachmentCounts {
    let room = MAX_RESOURCES;
    let resources = 0;
    let dmExcerpts = 0;
    for (const m of messages) {
        if (m?.role !== 'user' || !m.attachments) continue;
        const refs = Array.isArray(m.attachments.contextRefs) ? m.attachments.contextRefs : [];
        refs.forEach((r, n) => {
            if (room > 0 && n < MAX_REFS_PER_MESSAGE && r && typeof r.kind === 'string' && typeof r.id === 'string' && isValidRef(r)) {
                resources++;
                room--;
            }
        });
        if (m.attachments.dmExcerpt && room > 0) {
            dmExcerpts++;
            room--;
        }
    }
    return { resources, dmExcerpts };
}
