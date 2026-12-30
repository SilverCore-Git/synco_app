import sfetch from '@/assets/utils/sfetch';
import { user } from '@/assets/var';
import { newThreadId, ownE2eeProblem, sealNewThreadKey, type KeyRecipient } from '@/assets/utils/threadKeySealing';
import { signKeyEnvelope } from '@/assets/utils/keyEnvelope';
import { adoptCreatedKey } from '@/assets/utils/keyAttestation';
import { apiErrorMessage } from '@/composables/useCreateForm';
import { deliverKeyBatches, splitKeyBatches } from '@/services/threadKeyBatches';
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
 * D19 : l'id du salon est tiré ici (UUID), avant la création ; la clé est donc scellée pour `thread:<id>` et
 * l'enveloppe FC4 §2 signée dès la première copie (création et lots suivants).
 *
 * Au-delà de 500 destinataires, la création porte les 500 premières copies et les suivantes partent par lots
 * (threadKeyBatches.ts), chacun réessayé quelques fois. Un lot qui échoue toujours ne défait pas le salon.
 *
 * Lève une Error au message affichable ; `skipped` liste les destinataires sans clé E2EE utilisable,
 * `undelivered` ceux dont le lot de clés n'a pas pu être envoyé (cf. threadKeyWarning).
 */
export async function createEncryptedThread(t: NewThread): Promise<{ thread: Thread; skipped: string[]; undelivered: string[] }> {
    const me = user.value;
    const problem = ownE2eeProblem(me);
    if (problem || !me) throw new Error(problem ?? 'Session introuvable.');

    const recipients = t.recipients.some(r => r.id === me.id) ? t.recipients : [...t.recipients, me];
    const id = newThreadId();
    const { threadKey, keys, skipped } = await sealNewThreadKey(id, recipients);
    if (keys.length === 0) throw new Error('Aucun membre du salon ne possède de clé de chiffrement E2EE valide.');
    const { first, rest } = splitKeyBatches(keys, me.id);
    // Enveloppe signée par l'identité ; sans clé de signature chargée, la création reste possible (non signée, FC4).
    const envelope = await signKeyEnvelope(threadKey, `thread:${id}`, 1).catch(() => null);

    const res = await sfetch(`/api/threads/${t.scope}/${t.scopeId}`, {
        method: 'POST',
        body: JSON.stringify({
            id,
            name: t.name,
            type: t.type,
            index: t.index,
            categoryId: t.categoryId,
            isPrivate: t.isPrivate ?? false,
            accessMembersId: t.accessMembersId ?? [],
            isReadOnly: t.type === 'vocal' ? false : (t.isReadOnly ?? false),
            writersId: t.type === 'vocal' ? [] : (t.writersId ?? []),
            keys: first,
            ...(envelope ?? {}),
        }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'Une erreur est survenue lors de la création du salon.'));
    const body = await res.json();
    if (body?.error) throw new Error(typeof body.error === 'string' ? body.error : 'Une erreur est survenue lors de la création du salon.');
    const thread = body as Thread;
    if (thread.id !== id) throw new Error('Une erreur est survenue lors de la création du salon.');

    // Un salon neuf est en version 1 de sa clé (garde de rotation côté API).
    const undelivered = await deliverKeyBatches(rest, async (batch) => {
        const r = await sfetch(`/api/threads/${thread.id}/keys`, { method: 'POST', body: JSON.stringify({ keyVersion: 1, keys: batch, ...(envelope ?? {}) }) });
        return r.status;
    });
    // Création non signée : une seule enveloppe, après les lots, couvre toutes les copies. Sans elle, les autres membres restent en lecture seule.
    await adoptCreatedKey('thread', thread.id, threadKey, !envelope);
    return { thread, skipped, undelivered };
}

/** Avertissement à montrer au créateur quand des membres n'ont pas reçu la clé du salon, ou `null`. */
export function threadKeyWarning(skipped: string[], undelivered: string[]): string | null {
    const parts: string[] = [];
    const n = (count: number, one: string, many: string) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;
    if (skipped.length) {
        parts.push(`${n(skipped.length, 'membre', 'membres')} sans clé de chiffrement n'${skipped.length > 1 ? 'ont' : 'a'} pas reçu l'accès`);
    }
    if (undelivered.length) {
        parts.push(`l'envoi de la clé a échoué pour ${n(undelivered.length, 'membre', 'membres')} malgré plusieurs essais : ${undelivered.length > 1 ? 'ils' : 'il'} ne pourr${undelivered.length > 1 ? 'ont' : 'a'} pas lire le salon pour l'instant`);
    }
    if (!parts.length) return null;
    const text = parts.join(' ; ');
    return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}
