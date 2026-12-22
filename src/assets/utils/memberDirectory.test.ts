import { describe, expect, mock, test } from 'bun:test';
import { openedOrg } from '@/assets/var';

mock.module('@/assets/utils/sfetch', () => ({ default: async () => ({ ok: false, json: async () => ({}) }) }));
const { searchAmong, resolveMemberSelection, memberIdsWithRole } = await import('./memberDirectory');

const member = (userId: string, name: string, roleIds: string[] = [], email = `${userId}@ex.fr`) => ({
    userId, user: { id: userId, name, email }, role: 'member', memberRoles: roleIds.map(id => ({ roleId: id, role: { id, name: id } })),
});

(openedOrg as any).value = {
    id: 'org',
    members: [
        member('u1', 'Inès Petit', ['design']),
        member('u2', 'Hugo Martin', ['design', 'dev']),
        member('u3', 'Camille Roux', ['dev']),
        member('u4', 'Camille Bernard', [], 'cb@atelier.fr'),
    ],
};

describe('annuaire des membres (création d’espace et de salon)', () => {
    test('recherche parmi une liste connue : accents ignorés, e-mail compris, exclusions et périmètre respectés', () => {
        const all = new Set(['u1', 'u2', 'u3', 'u4']);
        expect(searchAmong(all, 'ines', new Set()).people.map(p => p.userId)).toEqual(['u1']);
        expect(searchAmong(all, 'atelier', new Set()).people.map(p => p.userId)).toEqual(['u4']);
        expect(searchAmong(all, 'camille', new Set(['u3'])).people.map(p => p.userId)).toEqual(['u4']);
        expect(searchAmong(new Set(['u1', 'u2']), 'camille', new Set()).people).toEqual([]);
        expect(searchAmong(all, 'c', new Set()).people).toEqual([]);
    });

    test('un rôle apporte ses porteurs, sans doublon, et seulement ceux du périmètre', () => {
        expect(memberIdsWithRole('design').sort()).toEqual(['u1', 'u2']);
        expect(resolveMemberSelection({ userIds: ['u2', 'u4'], roleIds: ['design'] }).sort()).toEqual(['u1', 'u2', 'u4']);
        expect(resolveMemberSelection({ userIds: [], roleIds: ['dev'] }, new Set(['u2'])).sort()).toEqual(['u2']);
    });
});
