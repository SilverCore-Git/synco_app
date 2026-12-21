import type { Webhook, WebhookRefusalReason } from '@/types/webhooks';

/**
 * État d'un webhook tel que la page des webhooks le montre, et les mots des refus. Les refus viennent de la liste
 * demandée avec `summary` (synco_api 498ff8e) ; avec une API plus ancienne ils manquent et l'état se limite à Actif,
 * En pause ou Limité.
 */

export type WebhookState = 'active' | 'paused' | 'refused' | 'limited';

export const WEBHOOK_STATES: Record<WebhookState, { label: string; tone: string }> = {
    active: { label: 'Actif', tone: 'wh-st-on' },
    paused: { label: 'En pause', tone: 'wh-st-off' },
    refused: { label: 'Refusé', tone: 'wh-st-ko' },
    limited: { label: 'Limité', tone: 'wh-st-warn' },
};

const time = (d: string | Date | null | undefined): number => (d ? new Date(d).getTime() : 0);

/**
 * Refusé : le dernier appel refusé (hors pause) est plus récent que le dernier message reçu, autrement dit l'outil
 * ne passe plus. Un refus suivi d'un message accepté est déjà réglé.
 */
export function isFailing(webhook: Pick<Webhook, 'isActive' | 'refusals' | 'lastUsedAt'> & { requireSignature?: boolean }): boolean {
    const r = webhook.refusals;
    if (!webhook.isActive || !r || r.lastReason === 'paused') return false;
    // Signature manquante alors qu'elle n'est plus exigée : déjà réglé, le prochain envoi passera.
    if (r.lastReason === 'signature_missing' && webhook.requireSignature === false) return false;
    return time(r.lastAt) > time(webhook.lastUsedAt);
}

export function webhookState(webhook: Pick<Webhook, 'isActive' | 'refusals' | 'lastUsedAt' | 'isRateLimited'> & { requireSignature?: boolean }): WebhookState {
    if (!webhook.isActive) return 'paused';
    if (isFailing(webhook)) return 'refused';
    if (webhook.isRateLimited) return 'limited';
    return 'active';
}

/** Ce qui s'est passé (fin de la phrase « N envois refusés, … ») et ce que ça veut dire, par raison. */
export const REFUSAL_TEXT: Record<WebhookRefusalReason, { what: string; why: string }> = {
    signature_missing: { what: 'sans signature', why: 'L\'outil ne signe pas ses envois, et ce webhook exige une signature.' },
    signature_invalid: { what: 'signature fausse', why: 'L\'outil signe avec un autre secret que celui du webhook : donnez-lui le secret actuel, ou créez une nouvelle adresse.' },
    bad_token: { what: 'adresse périmée', why: 'L\'outil utilise une ancienne adresse de ce webhook : collez-lui l\'adresse actuelle.' },
    paused: { what: 'webhook en pause', why: 'Le webhook était en pause.' },
    content_not_allowed: { what: 'contenu non permis', why: 'L\'outil envoie des cartes ou des fichiers que ce webhook n\'a pas le droit de poster.' },
    channel_override: { what: 'autre salon demandé', why: 'L\'outil demande à poster dans un autre salon que celui du webhook.' },
    channel_unavailable: { what: 'salon indisponible', why: 'Le salon a été supprimé, ou la personne qui a créé le webhook n\'y a plus accès.' },
    decryption: { what: 'message illisible', why: 'Le message chiffré n\'a pas pu être déchiffré avec la clé du webhook.' },
    other: { what: 'erreur', why: 'L\'appel a été refusé.' },
};

/** Ordre de la liste : dernier message d'abord, puis les jamais utilisés, du plus récent au plus ancien. */
export function byLastMessage(a: Pick<Webhook, 'lastUsedAt' | 'createdAt'>, b: Pick<Webhook, 'lastUsedAt' | 'createdAt'>): number {
    return time(b.lastUsedAt) - time(a.lastUsedAt) || time(b.createdAt) - time(a.createdAt);
}
