/**
 * Sélecteur « reprendre une conversation » du dock (L23) : la route `GET /api/orgs/:orgId/ai/sessions` rend toutes les
 * conversations de l'utilisateur (titres chiffrés, triées par `updatedAt` décroissant) ; `fetchSessions` déchiffre les
 * titres. La recherche et la pagination se font donc ici, sur les titres déjà en clair, sans rien persister.
 */

export interface PickableSession { id: string; title?: string | null; updatedAt?: string | null; status?: string | null; regime?: string | null }

export const PICKER_PAGE_SIZE = 8;
/** Titre affiché quand le déchiffrement a échoué (AIService.fetchSessions) : jamais trouvé par une recherche. */
export const LOCKED_TITLE = '🔒 Titre chiffré';

export function normalizeTitle(s: string): string {
    return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const time = (s: PickableSession) => {
    const t = s.updatedAt ? Date.parse(s.updatedAt) : NaN;
    return Number.isNaN(t) ? 0 : t;
};

export interface PickerPage<T> { items: T[]; total: number; hasMore: boolean }

/** `limit` grandit de `PICKER_PAGE_SIZE` à chaque « Voir plus ». `exclude` : conversation déjà affichée. */
export function pickConversations<T extends PickableSession>(sessions: readonly T[], query: string, limit = PICKER_PAGE_SIZE, exclude?: string | null): PickerPage<T> {
    const q = normalizeTitle(query);
    const matching = sessions
        .filter(s => s && typeof s.id === 'string' && s.id !== exclude)
        .filter(s => !q || (s.title !== LOCKED_TITLE && normalizeTitle(s.title || '').includes(q)))
        .map((s, i) => ({ s, i }))
        .sort((a, b) => time(b.s) - time(a.s) || a.i - b.i)
        .map(x => x.s);
    const n = Math.max(PICKER_PAGE_SIZE, Math.floor(limit));
    return { items: matching.slice(0, n), total: matching.length, hasMore: matching.length > n };
}
