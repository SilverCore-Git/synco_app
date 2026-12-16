import { computed } from 'vue';
import router from '@/router';
import { openedOrg } from '@/assets/var';
import { joinVoiceThread } from './useVoiceJoin';
import type { EventThreadRef } from '@/types/agenda';
import type { Thread } from '@/types/types';

/**
 * Salon où se tient un événement d'agenda (CalendarEvent.threadId côté API).
 *
 * L'API renvoie déjà le salon résolu pour le lecteur (nom, type, espace) ou
 * `{ accessible: false }` s'il n'y a pas accès ; on le recoupe ici avec les
 * salons chargés dans `openedOrg` pour avoir l'objet Thread complet (clés,
 * membres) dont la jointure vocale a besoin.
 */

export interface OrgThreadOption {
    thread: Thread;
    /** `home` pour un salon de l'accueil (même convention que getSpaceIdByThreadId). */
    spaceId: string;
    /** Nom de l'espace, ou « Accueil ». */
    placeName: string;
}

function threadsOf(holder: { threads?: Thread[]; categories?: { threads?: Thread[] }[] } | undefined): Thread[] {
    if (!holder) return [];
    const byId = new Map<string, Thread>();
    for (const t of holder.threads || []) byId.set(t.id, t);
    for (const c of holder.categories || []) for (const t of c.threads || []) byId.set(t.id, t);
    return [...byId.values()].sort((a, b) => a.index - b.index);
}

/** Tous les salons visibles de l'org ouverte : accueil d'abord, puis chaque espace. */
const orgThreadOptions = computed<OrgThreadOption[]>(() => {
    const org = openedOrg.value;
    if (!org) return [];
    const options: OrgThreadOption[] = threadsOf(org.home).map(thread => ({ thread, spaceId: 'home', placeName: 'Accueil' }));
    for (const space of org.spaces || []) {
        for (const thread of threadsOf(space)) options.push({ thread, spaceId: space.id, placeName: space.name });
    }
    return options;
});

function findOrgThread(threadId: string | null | undefined): OrgThreadOption | null {
    if (!threadId) return null;
    return orgThreadOptions.value.find(o => o.thread.id === threadId) ?? null;
}

/** Ce qu'on affiche d'un salon d'événement : le Thread chargé s'il existe, sinon ce qu'en dit l'API. */
export interface EventThreadView {
    id: string;
    accessible: boolean;
    name: string;
    type: 'text' | 'vocal';
    placeName: string | null;
    option: OrgThreadOption | null;
}

function describeEventThread(ref: EventThreadRef | null | undefined, threadId?: string | null): EventThreadView | null {
    const id = ref?.id ?? threadId ?? null;
    if (!id) return null;
    const option = findOrgThread(id);
    if (option) {
        return { id, accessible: true, name: option.thread.name, type: option.thread.type, placeName: option.placeName, option };
    }
    if (ref?.accessible) {
        return { id, accessible: true, name: ref.name, type: ref.type, placeName: null, option: null };
    }
    return { id, accessible: false, name: 'Salon privé', type: 'text', placeName: null, option: null };
}

function threadRoute(option: OrgThreadOption, vocal: boolean) {
    const orgId = openedOrg.value?.id;
    const query = vocal ? { type: 'vocal', showView: '1' } : undefined;
    return option.spaceId === 'home'
        ? { name: 'OrgThreadHome', params: { orgId, threadId: option.thread.id }, query }
        : { name: 'SpaceThreadView', params: { orgId, spaceId: option.spaceId, threadId: option.thread.id }, query };
}

/**
 * Ouvre le salon (texte) ou rejoint l'appel (vocal), puis affiche la vue du salon.
 * `join: false` : un salon vocal s'affiche sans entrer dans l'appel.
 */
async function goToEventThread(view: EventThreadView | null, opts: { join?: boolean } = {}): Promise<void> {
    const option = view?.option;
    if (!option) return;
    if (option.thread.type === 'vocal' && opts.join !== false) {
        const joined = await joinVoiceThread(option.thread, option.spaceId);
        if (!joined) return;
    }
    await router.push(threadRoute(option, option.thread.type === 'vocal'));
}

export function useEventThread() {
    return { orgThreadOptions, findOrgThread, describeEventThread, goToEventThread };
}
