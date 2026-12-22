import { openedOrg } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import sfetch from '@/assets/utils/sfetch';

export interface DirectoryPerson {
    userId: string;
    name: string;
    role: string;
    avatar: string;
}

const toPerson = (m: NonNullable<NonNullable<typeof openedOrg.value>['members']>[number]): DirectoryPerson => ({
    userId: m.userId,
    name: m.user?.name || m.user?.email || 'Membre',
    role: typeof m.role === 'string' && m.role !== 'member' && m.role !== 'admin' ? m.role : (m.role === 'admin' ? 'Administrateur' : 'Membre'),
    avatar: m.user?.avatarUrl || defaultAvatar(m.user?.name, '#062d1f'),
});

/** Une personne de l'org par identifiant ; inconnue (membre parti) : identifiant tronqué, jamais d'erreur. */
export function personOf(userId: string): DirectoryPerson {
    const m = openedOrg.value?.members?.find(x => x.userId === userId);
    if (m) return toPerson(m);
    return { userId, name: `Ancien membre (${userId.slice(0, 6)})`, role: '', avatar: defaultAvatar('?', '#555555') };
}

export const orgMemberCount = (): number => openedOrg.value?.members?.length ?? 0;

const fold = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Membres déjà chargés dans l'app (openedOrg.members), sans les personnes exclues, triés par nom ; filtrés par nom ou
 * e-mail quand `query` est renseignée. Sert l'affichage immédiat du sélecteur ; searchPeople complète par le serveur.
 */
export function localPeople(query: string, exclude: ReadonlySet<string>): DirectoryPerson[] {
    const q = fold(query.trim());
    const members = (openedOrg.value?.members ?? []).filter(m => !exclude.has(m.userId)
        && (!q || fold(`${m.user?.name ?? ''} ${m.user?.email ?? ''}`).includes(q)));
    return members.map(toPerson).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export const MIN_QUERY = 2;
export const MAX_QUERY = 64;

interface ServedPerson { userId: string; name: string; role: string | null; avatarUrl: string | null }

/**
 * Recherche côté serveur (`GET /api/orgs/:orgId/members/search`, PC121) : complète localPeople (pseudo, membres absents
 * de la liste chargée).
 * `q` de 2 à 64 caractères, au plus 8 résultats ; les personnes déjà choisies (`exclude`) sont retirées.
 * Échec réseau ou refus : liste vide et `failed`.
 */
export async function searchPeople(orgId: string, query: string, exclude: ReadonlySet<string>, signal?: AbortSignal): Promise<{ people: DirectoryPerson[]; truncated: boolean; failed: boolean }> {
    const q = query.trim();
    if (q.length < MIN_QUERY || q.length > MAX_QUERY) return { people: [], truncated: false, failed: false };
    try {
        const res = await sfetch(`/api/orgs/${encodeURIComponent(orgId)}/members/search?q=${encodeURIComponent(q)}`, { signal });
        if (!res.ok) return { people: [], truncated: false, failed: true };
        const body = await res.json() as { people?: ServedPerson[]; truncated?: boolean };
        const people = (body.people ?? []).filter(p => !exclude.has(p.userId)).map((p): DirectoryPerson => ({
            userId: p.userId,
            name: p.name || 'Membre',
            role: typeof p.role === 'string' && p.role !== 'member' && p.role !== 'admin' ? p.role : (p.role === 'admin' ? 'Administrateur' : 'Membre'),
            avatar: p.avatarUrl || defaultAvatar(p.name, '#062d1f'),
        }));
        return { people, truncated: body.truncated === true, failed: false };
    } catch { return { people: [], truncated: false, failed: true }; }
}

/** Nombre de résultats montrés par une recherche, comme côté serveur. */
export const MAX_RESULTS = 8;

/**
 * Recherche parmi une liste connue de membres (ceux d'un espace, par exemple), sans requête : nom, pseudo ou
 * e-mail, accents ignorés, `MAX_RESULTS` au plus. Même forme de résultat que `searchPeople`.
 */
export function searchAmong(candidateIds: ReadonlySet<string>, query: string, exclude: ReadonlySet<string>): { people: DirectoryPerson[]; truncated: boolean; failed: boolean } {
    const q = fold(query.trim());
    if (q.length < MIN_QUERY || q.length > MAX_QUERY) return { people: [], truncated: false, failed: false };
    const hits = (openedOrg.value?.members ?? []).filter(m => candidateIds.has(m.userId) && !exclude.has(m.userId) && m.user && (
        fold(m.user.name || '').includes(q) || fold(m.user.pseudo || '').includes(q) || fold(m.user.email || '').includes(q)
    ));
    return { people: hits.slice(0, MAX_RESULTS).map(toPerson), truncated: hits.length > MAX_RESULTS, failed: false };
}

/** Choix fait dans un MemberSelector : des personnes et des rôles entiers. */
export interface MemberSelection {
    userIds: string[];
    roleIds: string[];
}

/**
 * Personnes réellement choisies : celles nommées, plus les porteurs des rôles choisis, sans doublon. Avec
 * `within`, seuls les membres de cette liste comptent (un rôle n'apporte que ses porteurs membres de l'espace).
 */
export function resolveMemberSelection(sel: MemberSelection, within?: ReadonlySet<string> | null): string[] {
    const ids = new Set(sel.userIds);
    for (const roleId of sel.roleIds) for (const id of memberIdsWithRole(roleId)) ids.add(id);
    return [...ids].filter(id => !within || within.has(id));
}

/** Membres de l'organisation qui portent ce rôle (memberRoles est chargé avec l'organisation). */
export function memberIdsWithRole(roleId: string): string[] {
    return (openedOrg.value?.members ?? [])
        .filter(m => (m.memberRoles ?? []).some((mr: any) => mr.role?.id === roleId || mr.roleId === roleId))
        .map(m => m.userId);
}
