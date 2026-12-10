/** Libellés et calculs d'affichage de la mémoire (purs, testés). */
import type { MemoryCategory } from './memoryCrypto';

export const CATEGORY_LABEL: Readonly<Record<MemoryCategory, string>> = {
    preference: 'Préférence',
    context: 'Contexte',
    fact: 'Fait',
};

const DAY_MS = 86_400_000;
/** En dessous : « Garder » est mis en avant (PC135, un souvenir s'efface 1 an après sa dernière modification). */
export const EXPIRY_SOON_DAYS = 60;

export interface ExpiryInfo {
    daysLeft: number;
    soon: boolean;
    text: string;
}

const dateFr = (d: Date): string => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export function expiryInfo(expiresAt: Date, now: number): ExpiryInfo {
    const daysLeft = Math.ceil((expiresAt.getTime() - now) / DAY_MS);
    const soon = daysLeft <= EXPIRY_SOON_DAYS;
    if (daysLeft <= 0) return { daysLeft: 0, soon: true, text: 'Effacé aujourd\'hui' };
    if (daysLeft === 1) return { daysLeft, soon, text: 'Effacé demain' };
    if (soon) return { daysLeft, soon, text: `Effacé dans ${daysLeft} jours` };
    return { daysLeft, soon, text: `Effacé le ${dateFr(expiresAt)}` };
}

export function bytesText(n: number): string {
    if (n < 1024) return `${n} o`;
    return `${(n / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1, minimumFractionDigits: 0 })} Kio`;
}

export function summaryText(count: number, bytes: number): string {
    if (count === 0) return 'Aucun souvenir';
    return `${count} souvenir${count > 1 ? 's' : ''}, ${bytesText(bytes)}`;
}

/** Message d'une erreur de l'API ou du service, sans valeur reçue. */
export function memoryErrorText(code: string | undefined): string {
    switch (code) {
        case 'feature_not_allowed': return 'Votre organisation n\'a pas activé la mémoire de l\'agent.';
        case 'memory_full': return 'Vous avez atteint les 100 souvenirs : supprimez-en un avant d\'en ajouter.';
        case 'invalid_text': return 'Un souvenir fait entre 1 et 500 caractères.';
        case 'locked': return 'Déverrouillez votre sécurité (code PIN) pour utiliser la mémoire.';
        case 'memory_key_stale': return 'Votre mémoire a été effacée ou renouvelée depuis un autre appareil : réessayez.';
        case 'not_found': return 'Ce souvenir n\'existe plus.';
        default: return 'La mémoire n\'est pas joignable pour le moment : réessayez.';
    }
}
