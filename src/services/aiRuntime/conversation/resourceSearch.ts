/**
 * Recherche de ressources pour le sélecteur (15 §3.2) : recherche SERVEUR sur les métadonnées
 * (`/api/mentions/search`, déjà bornée et paginée côté API), jamais la liste complète de l'org.
 */
import sfetch from '@/assets/utils/sfetch';
import type { ResourceKind } from './attachments';

export type SearchTab = 'thread' | 'file' | 'task';

export interface ResourceHit { kind: ResourceKind; id: string; name: string; subtitle?: string }

export const TAB_TYPES: Record<SearchTab, { types: string; label: string }> = {
    thread: { types: 'thread', label: 'Salons' },
    file: { types: 'file,folder', label: 'Fichiers' },
    task: { types: 'task', label: 'Tâches' },
};

/** Au plus ce nombre de lignes affichées : au-delà, « Affinez la recherche ». */
export const HIT_LIMIT = 12;

interface Entry { id: string; label: string; subtitle?: string }

export function parseHits(tab: SearchTab, data: Record<string, Entry[] | undefined>): { hits: ResourceHit[]; more: boolean } {
    const take = (kind: ResourceKind, list: Entry[] | undefined): ResourceHit[] =>
        (list ?? []).map(e => ({ kind, id: e.id, name: e.label, ...(e.subtitle ? { subtitle: e.subtitle } : {}) }));
    const all = tab === 'file' ? [...take('folder', data.folder), ...take('file', data.file)]
        : tab === 'thread' ? take('thread', data.thread) : take('task', data.task);
    return { hits: all.slice(0, HIT_LIMIT), more: all.length > HIT_LIMIT };
}

export async function searchResources(orgId: string, tab: SearchTab, query: string, signal?: AbortSignal): Promise<{ hits: ResourceHit[]; more: boolean }> {
    const params = new URLSearchParams({ q: query, types: TAB_TYPES[tab].types, orgId });
    const res = await sfetch(`/api/mentions/search?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`search_${res.status}`);
    return parseHits(tab, await res.json());
}
