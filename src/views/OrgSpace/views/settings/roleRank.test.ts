import { describe, expect, test } from 'bun:test';
import type { RoleData } from '@/config/permissions.config';
import type { OrgMember } from '@/types/types';
import { isSystemRole, memberRank, memberRoleIds, roleLabel } from './roleRank';

const role = (id: string, name: string, position: number, isSystem = false) => ({ id, name, position, isSystem }) as RoleData;
const ROLES = [role('o', 'OWNER', 100, true), role('a', 'ADMIN', 90, true), role('c', 'Chef de chantier', 60), role('m', 'MEMBER', 10, true)];
const member = (roleIds: string[], legacy = 'MEMBER') => ({ role: legacy, memberRoles: roleIds.map(roleId => ({ roleId })) }) as unknown as OrgMember;

describe('rang d’un membre (getMemberRank de l’API)', () => {
    test('la plus haute position de ses rôles', () => {
        expect(memberRank(member(['m', 'c']), ROLES)).toBe(60);
    });
    test('sans rôle rattaché : l’ancien champ role', () => {
        expect(memberRoleIds(member([], 'ADMIN'), ROLES)).toEqual(['a']);
        expect(memberRank(member([], 'ADMIN'), ROLES)).toBe(90);
    });
    test('aucun rôle connu : la position de MEMBER ; pas membre : -1', () => {
        expect(memberRank(member([], 'INCONNU'), ROLES)).toBe(10);
        expect(memberRank(undefined, ROLES)).toBe(-1);
    });
});

describe('rôles système', () => {
    test('noms en français, nom personnalisé tel quel', () => {
        expect(roleLabel(ROLES[1]!)).toBe('Administrateur');
        expect(roleLabel(ROLES[2]!)).toBe('Chef de chantier');
    });
    test('reconnus par le drapeau ou par le nom', () => {
        expect(isSystemRole({ name: 'GUEST', isSystem: false })).toBe(true);
        expect(isSystemRole(ROLES[2]!)).toBe(false);
    });
});
