import type { Granularity } from '../../../../components/SpaceStats/statsTypes';

/** « Messages par jour / semaine / mois ». */
export const GRAIN: Record<Granularity, string> = { day: 'jour', week: 'semaine', month: 'mois' };

/** « 18 % » ; un tiret quand il n'y a rien à rapporter. */
export const pct = (part: number, total: number): string => (total ? `${Math.round((part / total) * 100)} %` : '—');

/** « 0,23 » par message. */
export const perMessage = (n: number, total: number): string =>
    (total ? (n / total).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '—');
