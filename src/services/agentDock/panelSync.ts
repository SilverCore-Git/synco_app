/**
 * Lien entre une entrée du dock et la conversation active de l'app (L23). Pur, pour les tests.
 *
 * Règle : un panneau n'affiche que SA conversation. Un brouillon n'affiche qu'une page blanche (aucune conversation
 * active) ; il ne se lie jamais à une autre conversation que celle que son propre envoi crée (liaison synchrone par
 * `session-created`). Ainsi le contexte de l'outil part toujours vers la bonne destination.
 */

export interface PanelView { sessionId: string | null; full: boolean; picking: boolean; active: string | null }

/**
 * - `reset` : brouillon, mais une autre conversation est active (page ouverte entre-temps) → page blanche ;
 * - `load` : charger la conversation de l'entrée ;
 * - `fork` : la conversation affichée vient d'être quittée sur place (changement de fournisseur, suppression) →
 *   l'entrée devient un brouillon ;
 * - `none` : rien à faire (page complète ouverte, choix affiché, ou déjà la bonne conversation).
 */
export type PanelSyncAction = 'none' | 'reset' | 'load' | 'fork';

export function panelSyncAction(now: PanelView, prev?: Pick<PanelView, 'active' | 'full'>): PanelSyncAction {
    if (now.full || now.picking) return 'none';
    if (!now.sessionId) return now.active !== null ? 'reset' : 'none';
    if (now.active === now.sessionId) return 'none';
    if (now.active === null && prev && !prev.full && prev.active === now.sessionId) return 'fork';
    return 'load';
}

/** Le panneau peut monter la conversation : jamais celle d'une autre entrée. */
export function panelReady(v: PanelView & { loading: boolean }): boolean {
    if (v.full || v.picking || v.loading) return false;
    return v.sessionId ? v.active === v.sessionId : v.active === null;
}
