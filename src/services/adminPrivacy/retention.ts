/**
 * Raccourcit-on la conservation ? Le serveur le décide seul (il répond `preview_required` sans rien appliquer) ;
 * ceci ne sert qu'à savoir s'il faut une confirmation d'appareil APRÈS l'aperçu plutôt qu'avant (un seul PIN, R11).
 */
export interface ShortenInput {
    kind: 'set' | 'reset';
    orgId: string | null;
    newDays?: number;
    /** Durée effective actuelle de la cible (globale, ou de l'organisation). */
    currentEffectiveDays: number | null;
    /** Réglage propre retiré (reset) : jours du réglage global ou de l'organisation. */
    overrideDays?: number | null;
    /** Durée globale effective (cible d'un retrait de réglage d'organisation). */
    globalEffectiveDays?: number | null;
    catalogDays?: number | null;
}

export function retentionShortens(i: ShortenInput): boolean {
    if (i.kind === 'set') return i.newDays !== undefined && i.currentEffectiveDays !== null && i.newDays < i.currentEffectiveDays;
    if (i.overrideDays === undefined || i.overrideDays === null) return false;
    const after = i.orgId === null ? i.catalogDays : i.globalEffectiveDays;
    return after !== undefined && after !== null && after < i.overrideDays;
}
