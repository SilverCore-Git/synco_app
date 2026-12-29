import { openedOrg } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';

/**
 * Droits d'accès d'un fichier ou d'un dossier, membre par membre (règles de synco_api : propriétaire, rôles,
 * space, dossiers parents). Utilisé par ManageAccessModal.vue et par l'onglet Présents des documents.
 */

export type AccessLevel = 'none' | 'read' | 'write';

export interface AccessRow {
  userId: string;
  /** Réglage posé sur cet élément pour ce membre, null = par défaut. */
  override: AccessLevel | null;
  /** Ce qu'il aurait sans réglage (rôles, space, dossiers parents). */
  inherited: AccessLevel;
  effective: AccessLevel;
  locked: 'owner' | 'org-owner' | 'superior' | null;
}

export interface ItemAccess { canManage: boolean; members: AccessRow[] }

/** Changement envoyé : un niveau, ou `inherit` pour revenir au défaut. */
export interface AccessChange { userId: string; level: AccessLevel | 'inherit' }

export class AccessError extends Error {}

const endpoint = (type: 'file' | 'folder', id: string) =>
  `/api/orgs/${openedOrg.value?.id}/${type === 'file' ? 'files' : 'folders'}/${encodeURIComponent(id)}/access`;

export async function fetchItemAccess(type: 'file' | 'folder', id: string): Promise<ItemAccess> {
  if (!openedOrg.value?.id) throw new AccessError('Organisation non chargée');
  const res = await sfetch(endpoint(type, id));
  if (!res.ok) throw new AccessError('Erreur de chargement des accès');
  const data = await res.json();
  return { canManage: !!data.canManage, members: data.members ?? [] };
}

export async function saveItemAccess(type: 'file' | 'folder', id: string, access: AccessChange[]): Promise<void> {
  const res = await sfetch(endpoint(type, id), { method: 'PUT', body: JSON.stringify({ access }) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new AccessError(err.error || 'Erreur de sauvegarde');
  }
}

/** Niveau réel d'un membre : réglage, sinon défaut ; les propriétaires peuvent toujours modifier. */
export const effectiveLevel = (row: AccessRow): AccessLevel =>
  row.locked === 'owner' || row.locked === 'org-owner' ? 'write' : row.override ?? row.inherited;

/** Ce qu'il faut envoyer pour donner `level` : revenir au défaut quand il donne déjà ce niveau. */
export const accessChangeFor = (row: AccessRow, level: AccessLevel): AccessChange =>
  ({ userId: row.userId, level: level === row.inherited ? 'inherit' : level });
