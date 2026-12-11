import { cleanText } from '@/services/aiRuntime/plan/planLabels';
import type { Summarizer, SummaryContext } from './summaryRegistry';

/**
 * Résumés des cartes de confirmation du domaine Salons (L21c). L'argument décisif de `add_thread_members` doit se lire :
 * le salon privé (par son nom) et les personnes qui y recevront la clé, par leur nom. Les noms viennent de l'annuaire local ;
 * un identifiant inconnu ne s'affiche jamais tel quel. Cinq noms au plus, puis « et N autres » (jamais une rangée par membre).
 */
const member = (ctx: SummaryContext, id: unknown): string =>
    (typeof id === 'string' ? ctx.userName(id) : null) ?? 'membre inconnu de l’organisation';

const names = (ctx: SummaryContext, ids: unknown): string => {
    const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    if (list.length === 0) return 'aucun membre';
    const shown = list.slice(0, 5).map(id => member(ctx, id));
    return `${shown.join(', ')}${list.length > 5 ? ` et ${list.length - 5} autres` : ''}`;
};

export const summaries: Record<string, Summarizer> = {
    add_thread_members: (a, ctx) => {
        const thread = typeof a.threadId === 'string' ? ctx.threadName?.(a.threadId) : null;
        const count = Array.isArray(a.userIds) ? a.userIds.length : 0;
        const tail = count > 1
            ? 'ils recevront la clé de chiffrement du salon et pourront lire tout son historique'
            : 'cette personne recevra la clé de chiffrement du salon et pourra lire tout son historique';
        return `Donner accès au salon privé « ${cleanText(thread ?? 'salon inconnu de l’organisation', 120)} » à ${names(ctx, a.userIds)} : ${tail}`;
    },
};
