import type { RoleData } from '@/config/permissions.config';
import type { OrgMember } from '@/types/types';

/** Rôles système (non supprimables, nom fixe) et leur nom affiché. */
export const SYSTEM_ROLE_LABELS: Record<string, string> = { OWNER: 'Propriétaire', ADMIN: 'Administrateur', MEMBER: 'Membre', GUEST: 'Invité' };

export const isSystemRole = (r: Pick<RoleData, 'name' | 'isSystem'>) => r.isSystem || r.name in SYSTEM_ROLE_LABELS;
export const roleLabel = (r: Pick<RoleData, 'name' | 'isSystem'>) => (isSystemRole(r) && SYSTEM_ROLE_LABELS[r.name]) || r.name;

/** Rôles d'un membre ; l'ancien champ `role` s'il n'en a aucun de rattaché. */
export function memberRoleIds(member: OrgMember, roles: RoleData[]): string[] {
    const ids = (member.memberRoles ?? []).map((mr: { roleId: string }) => mr.roleId);
    if (ids.length) return ids;
    const legacy = roles.find(r => r.name === member.role);
    return legacy ? [legacy.id] : [];
}

/**
 * Rang (même règle que getMemberRank dans l'API) : la plus haute position de ses rôles, celle de MEMBER s'il n'en a
 * aucun, -1 s'il n'est pas membre. Le propriétaire réel de l'organisation est traité à part par l'appelant.
 */
export function memberRank(member: OrgMember | undefined, roles: RoleData[]): number {
    if (!member) return -1;
    const byId = new Map(roles.map(r => [r.id, r]));
    const positions = memberRoleIds(member, roles).map(id => byId.get(id)?.position).filter((p): p is number => typeof p === 'number');
    if (positions.length) return Math.max(...positions);
    return roles.find(r => r.name === 'MEMBER')?.position ?? 10;
}
