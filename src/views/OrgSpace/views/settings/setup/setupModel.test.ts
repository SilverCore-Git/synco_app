import { describe, expect, test } from 'bun:test';
import type { Permission, PermissionValue, RoleData } from '@/config/permissions.config';
import { normalizeAiConfig } from '@/services/aiProviders';
import {
    PARCOURS, aiWhereChanges, aiWhereMissing, changesFor, initialAnswer, missingFor, modulesChanges, parseEmails,
    visibleParcours, type ChoiceQuestion, type SetupContext,
} from './setupModel';

const role = (id: string, name: string, position: number, perms: Partial<Record<Permission, PermissionValue>>): RoleData => ({
    id, name, color: null, icon: null, isSystem: true, position, orgId: 'o1', memberCount: 0,
    permissions: Object.entries(perms).map(([permission, value]) => ({ id: `${id}-${permission}`, permission, value: value! })),
});

const ctx = (over: Partial<SetupContext> = {}): SetupContext => ({
    org: { id: 'o1', name: 'Ondine Énergie', features: ['todo', 'files', 'ai'], activeModules: { todo: true, ai: true } },
    roles: [
        role('r-member', 'MEMBER', 10, { FILE_DELETE: 'ALLOW', UPLOAD: 'ALLOW', TASK_CREATE: 'DENY' }),
        role('r-admin', 'ADMIN', 50, { FILE_DELETE: 'ALLOW', UPLOAD: 'ALLOW', TASK_CREATE: 'ALLOW' }),
    ],
    isOwner: true, myRank: 100, can: () => true,
    ai: normalizeAiConfig({ defaultProvider: 'local', reasoningEffort: 'medium', providers: { local: { enabled: true } } }),
    web: null,
    policies: [
        { feature: 'agent_memory', mode: 'none', memberCount: 0, enabledCount: 0 },
        { feature: 'tool_auto_accept', mode: 'all', memberCount: 24, enabledCount: 24 },
        { feature: 'autonomous_mode', mode: 'none', memberCount: 0, enabledCount: 0 },
        { feature: 'web_access', mode: 'list', memberCount: 6, enabledCount: 4 },
    ],
    ...over,
});
const question = (id: string) => PARCOURS.flatMap(p => p.questions).find(q => q.id === id)!;
const name = (p: string) => p;

describe('configuration guidée', () => {
    test('rôles : « seulement les administrateurs » retire au Membre par INHERIT, jamais DENY', () => {
        const q = question('f-delete') as ChoiceQuestion;
        expect(q.current(ctx())).toBe('all');
        const changes = q.changes('admins', ctx());
        expect(changes.map(c => c.op)).toEqual([{ type: 'role', roleId: 'r-member', permission: 'FILE_DELETE', value: 'INHERIT' }]);
        expect(q.changes('all', ctx())).toEqual([]);
    });

    test('rôles : un rôle de rang égal ou supérieur n’est pas touché ; on n’accorde pas un droit que l’on n’a pas', () => {
        const q = question('f-delete') as ChoiceQuestion;
        const admin = ctx({ isOwner: false, myRank: 50 });
        expect(q.changes('none', admin).map(c => c.op)).toEqual([{ type: 'role', roleId: 'r-member', permission: 'FILE_DELETE', value: 'INHERIT' }]);
        const t = question('t-create') as ChoiceQuestion;
        const noRight = ctx({ isOwner: false, myRank: 100, can: p => p !== 'TASK_CREATE' });
        expect(t.changes('all', noRight)).toEqual([]);
        expect(t.changes('all', ctx()).map(c => c.op)).toEqual([{ type: 'role', roleId: 'r-member', permission: 'TASK_CREATE', value: 'ALLOW' }]);
    });

    test('verrou : sans ORG_ROLES, une question de rôle ne produit rien', () => {
        const locked = ctx({ isOwner: false, can: p => p !== 'ORG_ROLES' });
        expect(question('f-upload').lock(locked)).not.toBeNull();
        expect(changesFor(question('f-upload'), 'admins', locked, name)).toEqual([]);
    });

    test('règles de Synco AI : une liste en place se garde ; « Équilibré » ne change rien ici', () => {
        expect(initialAnswer(question('a-autonomy'), ctx())).toBe('balanced');
        expect(changesFor(question('a-autonomy'), 'balanced', ctx(), name)).toEqual([]);
        expect(changesFor(question('a-autonomy'), 'prudent', ctx(), name).map(c => c.op))
            .toEqual([{ type: 'policy', feature: 'tool_auto_accept', from: 'all', to: 'none' }]);
        expect(changesFor(question('a-memory'), 'all', ctx(), name).map(c => c.to)).toEqual(['Tout le monde']);
        expect(changesFor(question('a-web'), { mode: 'list', provider: null, apiKey: '' }, ctx(), name)).toEqual([]);
        expect(missingFor(question('a-web'), { mode: 'all', provider: null, apiKey: '' }, ctx())).toBe('Choisissez un service de recherche');
    });

    test('fournisseurs : une clé et l’accord manquent avant d’activer un service cloud', () => {
        const a = { providers: ['local' as const, 'mistral' as const], keys: {}, consent: {} };
        expect(aiWhereMissing(ctx(), a, 'mistral')).toBe('Collez la clé de Mistral AI');
        const ok = { ...a, keys: { mistral: 'sk-12345678' }, consent: { mistral: true } };
        expect(aiWhereMissing(ctx(), ok, 'mistral')).toBeNull();
        expect(aiWhereChanges(ok, ctx()).map(c => c.op)).toEqual([{ type: 'ai-provider', id: 'mistral', apiKey: 'sk-12345678', acceptedCloud: true }]);
    });

    test('modules, e-mails et parcours visibles', () => {
        expect(modulesChanges(['todo', 'files'], ctx()).map(c => [c.label, c.to])).toEqual([['Synco AI', 'Désactivé']]);
        expect(parseEmails('a@b.fr, A@b.fr\nnope c@d.com;')).toEqual(['a@b.fr', 'c@d.com']);
        expect(visibleParcours(ctx().org).map(p => p.id)).toEqual(['general', 'todo', 'files', 'ai']);
        expect(visibleParcours({ ...ctx().org, features: ['files'] }).map(p => p.id)).toEqual(['general', 'files']);
    });
});
