const nf = new Intl.NumberFormat('fr-FR');

export const formatCount = (value: number | null | undefined): string => (value === null || value === undefined ? '—' : nf.format(value));

export function formatBytes(bytes: number | null | undefined): string {
    if (bytes === null || bytes === undefined) return '—';
    const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
    let value = bytes;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit += 1;
    }
    const digits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
    return `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })} ${units[unit]}`;
}

export const formatDate = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '—');

export const formatDateTime = (iso: string | null | undefined): string =>
    iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export function relativeFuture(iso: string | null | undefined, now: number = Date.now()): string {
    if (!iso) return '—';
    const diff = new Date(iso).getTime() - now;
    if (diff <= 0) return 'à la prochaine passe';
    const minutes = Math.round(diff / 60_000);
    if (minutes < 60) return `dans ${Math.max(1, minutes)} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 48) return `dans ${hours} h`;
    return `dans ${Math.round(hours / 24)} j`;
}

export function relativePast(iso: string | null | undefined, now: number = Date.now()): string {
    if (!iso) return 'jamais';
    const diff = now - new Date(iso).getTime();
    const minutes = Math.round(diff / 60_000);
    if (minutes < 1) return 'à l’instant';
    if (minutes < 60) return `il y a ${minutes} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 48) return `il y a ${hours} h`;
    return `il y a ${Math.round(hours / 24)} j`;
}

/** Jours restants avant une échéance (négatif si dépassée). */
export const daysUntil = (iso: string, now: number = Date.now()): number => Math.ceil((new Date(iso).getTime() - now) / 86_400_000);

export const formatDays = (days: number | null | undefined): string => (days === null || days === undefined ? '—' : `${nf.format(days)} j`);
