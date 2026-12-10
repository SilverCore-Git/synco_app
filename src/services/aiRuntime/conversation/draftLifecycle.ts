/**
 * Les brouillons de pièces jointes (références, extrait de MP) ne survivent ni à une déconnexion ni à un changement
 * d'organisation : un extrait de MP resterait sinon en mémoire pour le compte suivant (15 §3.6, m8).
 */
import { watch } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { clearAllDrafts } from './attachmentsDraft';

let started = false;
export function watchDraftLifecycle(): void {
    if (started) return;
    started = true;
    watch([() => user.value?.id, () => openedOrg.value?.id], () => clearAllDrafts(), { flush: 'sync' });
}
