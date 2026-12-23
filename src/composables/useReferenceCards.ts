import { reactive } from 'vue';
import sfetch from '@/assets/utils/sfetch';
import { openedOrg } from '@/assets/var';
import type { Folder, StoredFile, Task } from '@/types/types';

/**
 * Données complètes des cartes de références tâche, fichier et dossier (vrais TaskCard.vue, FileCard.vue,
 * FolderRefCard.vue), partagées par les messages (MarkdownRender.vue) et les documents (RefChipView.vue).
 *
 * Il faut l'objet entier (tags, assignees, _count…), pas le {label, spaceId} léger de /mentions/resolve,
 * d'où un appel dédié par carte. Une seule requête par référence et par organisation, quel que soit le
 * nombre de messages ou de documents qui la citent.
 */

export type RefCardKind = 'task' | 'file' | 'folder';
export type RefCardStatus = 'loading' | 'ok' | 'error';

interface RefCardData { task: Task; file: StoredFile; folder: Folder }
export interface RefCardState<K extends RefCardKind> { status: RefCardStatus; data?: RefCardData[K] }

const URLS: Record<RefCardKind, (orgId: string, id: string) => string> = {
  task: (orgId, id) => `/api/tasks/${orgId}/tasks/${encodeURIComponent(id)}`,
  file: (orgId, id) => `/api/mentions/file/${encodeURIComponent(id)}?orgId=${orgId}`,
  folder: (orgId, id) => `/api/mentions/folder/${encodeURIComponent(id)}?orgId=${orgId}`,
};

/** `retry` : échec réseau, redemandé au prochain affichage (un refus du serveur, lui, est définitif). */
const states = reactive(new Map<string, { status: RefCardStatus; data?: unknown; retry?: boolean }>());
const pending = new Map<string, Promise<unknown>>();

const keyOf = (orgId: string, kind: RefCardKind, id: string) => `${orgId}:${kind}:${id}`;

/** État de la carte (« loading » tant qu'elle n'a pas été demandée par ensureRefCard). */
export function refCardState<K extends RefCardKind>(kind: K, id: string): RefCardState<K> {
  const orgId = openedOrg.value?.id;
  const s = orgId ? states.get(keyOf(orgId, kind, id)) : undefined;
  return (s as RefCardState<K> | undefined) ?? { status: 'loading' };
}

/** Charge la carte une fois et rend ses données (null : introuvable ou inaccessible). */
export async function ensureRefCard<K extends RefCardKind>(kind: K, id: string): Promise<RefCardData[K] | null> {
  const orgId = openedOrg.value?.id;
  if (!orgId || !id) return null;
  const key = keyOf(orgId, kind, id);
  const known = states.get(key);
  if (known?.status === 'ok') return known.data as RefCardData[K];
  if (known?.status === 'error' && !known.retry) return null;
  const running = pending.get(key);
  if (running) return running as Promise<RefCardData[K] | null>;

  states.set(key, { status: 'loading' });
  const task = (async () => {
    try {
      const res = await sfetch(URLS[kind](orgId, id));
      if (!res.ok) { states.set(key, { status: 'error' }); return null; }
      const data = (await res.json()) as RefCardData[K];
      states.set(key, { status: 'ok', data });
      return data;
    } catch (err) {
      console.error(`[referenceCards] ${kind} ${id}`, err);
      states.set(key, { status: 'error', retry: true });
      return null;
    } finally {
      pending.delete(key);
    }
  })();
  pending.set(key, task);
  return task;
}
