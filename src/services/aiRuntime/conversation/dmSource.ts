/**
 * Source des messages privés pour l'extrait joint à une conversation (15 §3.6).
 *
 * Tout est lu et déchiffré SUR L'APPAREIL avec la clé du MP que l'utilisateur détient ; rien de ce fichier ne
 * part vers le runtime ni l'API. Les messages dont l'authenticité est invalide (FC7) ne sont jamais copiés.
 * La lecture passe par `join-dm` (même échange que le fil de discussion) ; le sélecteur de personnes est une
 * recherche locale sur l'annuaire déjà chargé, au plus 8 résultats (jamais une rangée par membre, orgs de 1 000 membres).
 */
import type { DmExcerptInput } from './attachments';

export interface DmPeer { id: string; name: string; subtitle?: string }

export interface DmSource {
    /** Personnes dont le nom correspond ; minimum 2 caractères, au plus `PEER_LIMIT` résultats. */
    searchPeers(query: string): DmPeer[];
    /** Derniers messages (au plus `last`) du MP avec `peerId`, déchiffrés, du plus ancien au plus récent. */
    loadLines(peerId: string, last: number): Promise<DmExcerptInput['lines']>;
}

export const PEER_LIMIT = 8;
export const PEER_MIN_QUERY = 2;
/** Plus que le plafond de l'extrait (200) : on garde les plus récents. */
export const LOAD_LIMIT = 200;

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Filtre une annuaire en mémoire : recherche par nom ou pseudo, sans soi-même, bornée. */
export function filterPeers(members: ReadonlyArray<{ id: string; name: string; pseudo?: string | null }>, me: string | undefined, query: string): DmPeer[] {
    const q = fold(query.trim());
    if (q.length < PEER_MIN_QUERY) return [];
    const out: DmPeer[] = [];
    for (const m of members) {
        if (m.id === me) continue;
        if (fold(m.name).includes(q) || (m.pseudo && fold(m.pseudo).includes(q))) {
            out.push({ id: m.id, name: m.name, ...(m.pseudo ? { subtitle: m.pseudo } : {}) });
            if (out.length >= PEER_LIMIT) break;
        }
    }
    return out;
}

/** Message du serveur, avant déchiffrement. */
export interface RawDm {
    id: string; senderId: string; recipientId: string; createdAt: string | Date; content: string; nonce: string | null;
    isE2EE: boolean; encryptedAesKey: string | null; selfEncryptedAesKey: string | null; files?: unknown[];
}

export interface DmDecryptDeps {
    me: string;
    /** `{ text, ok }` : `ok` faux si le message est illisible ou son authenticité invalide : il n'est pas copié. */
    decrypt(msg: RawDm, replayed: boolean): Promise<{ text: string; ok: boolean }>;
    findReplayed(list: RawDm[]): Set<string>;
}

/** Messages bruts → lignes de l'extrait (ordre chronologique, illisibles et invalides écartés, fichiers sans contenu). */
export async function toLines(raw: RawDm[], d: DmDecryptDeps, last: number): Promise<DmExcerptInput['lines']> {
    const sorted = [...raw].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()).slice(-Math.max(1, last));
    const replayed = d.findReplayed(sorted);
    const lines: DmExcerptInput['lines'] = [];
    for (const m of sorted) {
        const r = await d.decrypt(m, replayed.has(m.id));
        if (!r.ok) continue;
        lines.push({
            at: new Date(m.createdAt).toISOString(),
            from: m.senderId === d.me ? 'me' : 'peer',
            text: r.text,
            ...(Array.isArray(m.files) && m.files.length > 0 ? { hasFile: true } : {}),
        });
    }
    return lines;
}
