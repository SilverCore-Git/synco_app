import sfetch from '@/assets/utils/sfetch';
import { user } from '@/assets/var';
import { ownE2eeProblem, sealNewThreadKey, type KeyRecipient } from '@/assets/utils/threadKeySealing';
import { apiErrorMessage } from '@/composables/useCreateForm';
import type { Thread } from '@/types/types';

export interface NewThread {
    /** Salon de l'accueil de l'organisation, ou d'un espace. */
    scope: 'org' | 'space';
    scopeId: string;
    categoryId: string;
    index: number;
    name: string;
    type: 'text' | 'vocal';
    isPrivate?: boolean;
    accessMembersId?: string[];
    isReadOnly?: boolean;
    writersId?: string[];
    /** Qui reçoit la clé du salon : tous ceux qui y auront accès. L'utilisateur courant est ajouté d'office. */
    recipients: KeyRecipient[];
}

/**
 * Crée un salon chiffré de bout en bout (texte ou vocal) : la clé est générée et scellée dans le navigateur
 * pour chaque destinataire, puis envoyée avec la création. Un salon créé sans clé ne pourrait plus jamais être
 * chiffré (le serveur n'aurait rien à distribuer, cf. e2eeRequired dans synco_api/src/routes/LiveKit.ts).
 *
 * FC4 §2 : pas d'enveloppe signée ici. L'id du salon, qui fait partie du contexte signé, n'existe qu'après la
 * réponse ; la première copie reste donc non signée, les distributions suivantes le sont (cf. OrgLayout.vue).
 *
 * Lève une Error au message affichable ; `skipped` liste les destinataires qui n'ont pas reçu la clé.
 */
export async function createEncryptedThread(t: NewThread): Promise<{ thread: Thread; skipped: string[] }> {
    const me = user.value;
    const problem = ownE2eeProblem(me);
    if (problem || !me) throw new Error(problem ?? 'Session introuvable.');

    const recipients = t.recipients.some(r => r.id === me.id) ? t.recipients : [...t.recipients, me];
    const { keys, skipped } = await sealNewThreadKey(recipients);
    if (keys.length === 0) throw new Error('Aucun membre du salon ne possède de clé de chiffrement E2EE valide.');

    const res = await sfetch(`/api/threads/${t.scope}/${t.scopeId}`, {
        method: 'POST',
        body: JSON.stringify({
            name: t.name,
            type: t.type,
            index: t.index,
            categoryId: t.categoryId,
            isPrivate: t.isPrivate ?? false,
            accessMembersId: t.accessMembersId ?? [],
            isReadOnly: t.type === 'vocal' ? false : (t.isReadOnly ?? false),
            writersId: t.type === 'vocal' ? [] : (t.writersId ?? []),
            keys,
        }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'Une erreur est survenue lors de la création du salon.'));
    const body = await res.json();
    if (body?.error) throw new Error(typeof body.error === 'string' ? body.error : 'Une erreur est survenue lors de la création du salon.');
    return { thread: body as Thread, skipped };
}
