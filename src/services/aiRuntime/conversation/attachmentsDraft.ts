/**
 * Brouillon des pièces jointes du prochain message, par conversation (ou « nouvelle » tant qu'elle n'a pas
 * d'identifiant). `ResourcePicker` écrit ici ; `useRuntimeConversation.send` lit et vide à l'envoi. Les composeurs
 * n'ont donc rien d'autre à faire que de monter le sélecteur.
 */
import { reactive } from 'vue';
import { AttachmentsError, MAX_REFS_PER_MESSAGE, MAX_RESOURCES, countResources, isValidRef, type DmExcerpt, type ResourceRef } from './attachments';

export const NEW_CONVERSATION = '__new__';

export interface Draft { refs: ResourceRef[]; excerpt: DmExcerpt | null; sent: number }

const drafts = reactive(new Map<string, Draft>());

export function draftOf(scope: string | null | undefined): Draft {
    const key = scope || NEW_CONVERSATION;
    let d = drafts.get(key);
    if (!d) { d = { refs: [], excerpt: null, sent: 0 }; drafts.set(key, d); }
    return d;
}

/** Ressources de la conversation : déjà envoyées (cette session) + brouillon. */
export const totalResources = (d: Draft): number => d.sent + d.refs.length + (d.excerpt ? 1 : 0);

export function addRef(scope: string | null | undefined, ref: ResourceRef): void {
    const d = draftOf(scope);
    if (!isValidRef(ref)) throw new AttachmentsError('invalid_ref');
    if (d.refs.some(r => r.kind === ref.kind && r.id === ref.id)) return;
    if (d.refs.length >= MAX_REFS_PER_MESSAGE) throw new AttachmentsError('too_many_refs');
    if (totalResources(d) >= MAX_RESOURCES) throw new AttachmentsError('too_many_resources');
    d.refs.push(ref);
}

export function removeRef(scope: string | null | undefined, kind: string, id: string): void {
    const d = draftOf(scope);
    d.refs = d.refs.filter(r => !(r.kind === kind && r.id === id));
}

export function setExcerpt(scope: string | null | undefined, excerpt: DmExcerpt | null): void {
    const d = draftOf(scope);
    if (excerpt && !d.excerpt && totalResources(d) >= MAX_RESOURCES) throw new AttachmentsError('too_many_resources');
    d.excerpt = excerpt;
}

/** Prend le brouillon pour l'envoi (le vide) ; `restore` le remet si l'envoi échoue. */
export function takeDraft(scope: string | null | undefined): { refs: ResourceRef[]; excerpt: DmExcerpt | null; already: number; restore(): void; commit(): void } {
    const d = draftOf(scope);
    // Une conversation neuve reçoit son premier message sous son identifiant : on prend aussi le brouillon « nouvelle ».
    const fallback = scope && scope !== NEW_CONVERSATION ? draftOf(NEW_CONVERSATION) : null;
    const src = countResources(d.excerpt ? { contextRefs: d.refs, dmExcerpt: d.excerpt } : { contextRefs: d.refs }) === 0 && fallback ? fallback : d;
    const refs = src.refs;
    const excerpt = src.excerpt;
    const already = src.sent;
    src.refs = [];
    src.excerpt = null;
    return {
        refs, excerpt, already,
        restore: () => { src.refs = refs; src.excerpt = excerpt; },
        commit: () => { d.sent += refs.length + (excerpt ? 1 : 0); if (src !== d) src.sent = 0; },
    };
}

export function clearDraft(scope: string | null | undefined): void { drafts.delete(scope || NEW_CONVERSATION); }

/** Remet le compteur d'envois à ce que relit l'historique (rechargement, changement de session). */
export function setSent(scope: string | null | undefined, n: number): void { draftOf(scope).sent = Math.max(0, n); }

/** Déconnexion ou changement d'org : plus aucun brouillon (références, extrait de MP) ne survit. */
export function clearAllDrafts(): void { drafts.clear(); }
