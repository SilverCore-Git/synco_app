import { get, set, del } from 'idb-keyval';
import { shallowRef } from 'vue';
import { openedOrg, user } from '@/assets/var';
import type { Org, Thread } from '@/types/types';
import { canonicalEncryptionJwk, checkKeyTrust } from './keyTrust';
import sfetch from './sfetch';

/**
 * Destinataires d'une clé de salon ou d'espace. C'est le serveur qui les liste : il pourrait en ajouter un. Il n'en est pas
 * empêché, mais l'ajout ne peut plus passer inaperçu :
 *   - une personne absente de la liste des membres AFFICHÉE ne reçoit rien ;
 *   - une personne que cet appareil n'avait jamais vue est notée ici, par l'appareil et non par le serveur, et annoncée
 *     dans le salon (AccessGrantsNotice.vue).
 */
export type RecipientKind = 'thread' | 'space';

/** Une personne absente de la liste affichée devait recevoir la clé : rien ne lui est envoyé. */
export class UnknownRecipientError extends Error {
    constructor() {
        super("Un destinataire de la clé n'est pas dans la liste des membres : renouvellement arrêté.");
        this.name = 'UnknownRecipientError';
    }
}

function threadPlace(org: Org, threadId: string): { thread: Thread; spaceId: string | null } | null {
    const find = (threads?: Thread[], categories?: { threads?: Thread[] }[]) =>
        [...(threads ?? []), ...(categories ?? []).flatMap((c) => c.threads ?? [])].find((t) => t.id === threadId);
    const home = find(org.home?.threads, org.home?.categories);
    if (home) return { thread: home, spaceId: null };
    for (const s of org.spaces ?? []) {
        const thread = find(s.threads, s.categories);
        if (thread) return { thread, spaceId: s.id };
    }
    return null;
}

export const threadInOpenedOrg = (threadId: string): boolean => !!openedOrg.value && !!threadPlace(openedOrg.value, threadId);

/** Membres montrés à l'écran pour ce salon ou cet espace (même règle que UsersBar.vue), propriétaire de l'org compris. */
export function shownMemberIds(kind: RecipientKind, ref: string): Set<string> {
    const org = openedOrg.value;
    if (!org) return new Set();
    let ids = (org.members ?? []).map((m) => m.userId);
    const place = kind === 'thread' ? threadPlace(org, ref) : null;
    const spaceId = kind === 'space' ? ref : place?.spaceId;
    if (spaceId) {
        const members = org.spaces?.find((s) => s.id === spaceId)?.membersId ?? [];
        ids = ids.filter((id) => id === org.ownerId || members.includes(id));
    }
    if (place?.thread.isPrivate) ids = ids.filter((id) => id === org.ownerId || place.thread.membersId.includes(id));
    return new Set(ids);
}

const REFRESH_MIN_MS = 10_000;
let lastRefresh = 0;
let refreshing: Promise<void> | null = null;

/**
 * Relit l'organisation : un membre tout juste ajouté apparaît d'abord dans la liste, et seulement ensuite reçoit la clé.
 * Au plus une lecture toutes les 10 s ; `wait` attend la suivante au lieu d'y renoncer.
 */
function refreshShownMembers(wait = false): Promise<void> {
    if (refreshing) return refreshing;
    const delay = lastRefresh + REFRESH_MIN_MS - Date.now();
    if (!openedOrg.value?.id || (delay > 0 && !wait)) return Promise.resolve();
    refreshing = (async () => {
        if (delay > 0) await new Promise((r) => setTimeout(r, delay));
        const id = openedOrg.value?.id;
        if (!id) return;
        lastRefresh = Date.now();
        const res = await sfetch(`/api/orgs/${encodeURIComponent(id)}`);
        if (!res.ok) return;
        const fresh = await res.json() as Org | null;
        if (fresh?.id === id && Array.isArray(fresh.members) && openedOrg.value?.id === id) openedOrg.value = fresh;
    })().catch(() => { /* liste inchangée */ }).finally(() => { refreshing = null; });
    return refreshing;
}

/**
 * Clé publique d'un membre qui demande une clé, relue si l'organisation en mémoire est en retard sur `registered` (clé
 * enregistrée, annoncée avec la demande). Sans cela, après une réinitialisation, la copie partait scellée pour l'ANCIENNE
 * clé, encore épinglée : illisible, et la demande était close. Ne vaut pas confiance : requireTrustedKey reste dû.
 * `null` : les deux lectures ne concordent pas, rien n'est scellé et la demande reste en attente.
 */
export async function currentMemberKey(userId: string, registered: string | null | undefined): Promise<string | null> {
    const shown = () => openedOrg.value?.members?.find((m) => m.userId === userId)?.user?.publicKey ?? null;
    if (!registered) return shown();
    const canon = (k: string | null) => { try { return k && canonicalEncryptionJwk(k); } catch { return null; } };
    const wanted = canon(registered);
    if (!wanted) return null;
    if (canon(shown()) !== wanted) await refreshShownMembers(true);
    return canon(shown()) === wanted ? shown() : null;
}

export async function isShownMember(kind: RecipientKind, ref: string, userId: string): Promise<boolean> {
    if (userId === user.value?.id || shownMemberIds(kind, ref).has(userId)) return true;
    await refreshShownMembers();
    return shownMemberIds(kind, ref).has(userId);
}

/** Jamais vue par cet appareil (aucune clé épinglée) : à demander AVANT de sceller, qui épingle. */
export async function isFirstSeen(userId: string, publicKey: string): Promise<boolean> {
    return userId !== user.value?.id && await checkKeyTrust(userId, publicKey) === 'new';
}

// ── Accès donnés par cet appareil ───────────────────────────────────────

const GRANTS_MAX = 5000;
const grantsKey = (ctx: string) => `access-grants:${user.value?.id ?? 'anon'}:${ctx}`;
/** Change à chaque écriture : l'avis du salon ouvert se relit. */
export const accessGrantsRevision = shallowRef(0);

export const readAccessGrants = async (kind: RecipientKind, ref: string): Promise<string[]> => (await get<string[]>(grantsKey(`${kind}:${ref}`))) ?? [];

/** Au mieux : un stockage indisponible n'annule pas un envoi déjà fait. */
export async function noteAccessGrants(kind: RecipientKind, ref: string, userIds: readonly string[]): Promise<void> {
    if (userIds.length === 0) return;
    try {
        const all = [...new Set([...userIds, ...await readAccessGrants(kind, ref)])].slice(0, GRANTS_MAX);
        await set(grantsKey(`${kind}:${ref}`), all);
        accessGrantsRevision.value++;
    } catch (e) {
        console.warn('[E2EE] Accès donné non noté :', e);
    }
}

export async function dismissAccessGrants(kind: RecipientKind, ref: string): Promise<void> {
    await del(grantsKey(`${kind}:${ref}`));
    accessGrantsRevision.value++;
}
