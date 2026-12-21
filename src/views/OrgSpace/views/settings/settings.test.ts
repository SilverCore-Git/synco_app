import { describe, expect, test } from 'bun:test';
import {
    SETTINGS_NODES, buildSettingsRoutes, firstSettingsRoute, flattenSettings, settingsNav, settingsNodeOf,
    type SettingsAccessContext, type SettingsGroupDef,
} from './settings';

const page = () => Promise.resolve({ default: {} });
const everything: SettingsAccessContext = {
    can: () => true, canSeeStats: true,
    modules: { todo: true, files: true, ai: true, agenda: true, whiteboard: true },
};

describe('registre des paramètres', () => {
    test('routes et chemins uniques, anciennes adresses comprises', () => {
        const names = SETTINGS_NODES.flatMap(n => [n.route, ...(n.def.aliases ?? []).flatMap(a => (a.route ? [a.route] : []))]);
        const paths = SETTINGS_NODES.flatMap(n => [n.path, ...(n.def.aliases ?? []).map(a => a.path)]);
        expect(new Set(names).size).toBe(names.length);
        expect(new Set(paths).size).toBe(paths.length);
        expect(names.every(n => n.startsWith('OrgSettings'))).toBe(true);
    });

    test('chaque section a son icône', () => {
        expect(SETTINGS_NODES.filter(n => !n.sub && !n.section.icon).map(n => n.route)).toEqual([]);
    });

    test('les anciennes adresses retrouvent leur page', () => {
        expect(settingsNodeOf('OrgSettingsGeneral')?.route).toBe('OrgSettingsProfile');
        expect(settingsNodeOf('OrgSettingsAI')?.route).toBe('OrgSettingsAIProviders');
        expect(settingsNodeOf('OrgSettingsAIMembers')?.route).toBe('OrgSettingsAIMemberKeys');
        const routes = buildSettingsRoutes();
        expect(routes.find(r => r.name === 'OrgSettingsGeneral')).toMatchObject({ path: 'general', redirect: { name: 'OrgSettingsProfile' } });
    });

    test('un module éteint retire son groupe ; un groupe vide disparaît', () => {
        const noAi = settingsNav({ ...everything, modules: { ...everything.modules, ai: false } });
        expect(noAi.map(g => g.group.id)).not.toContain('ai');
        const membersOnly = settingsNav({ ...everything, can: p => p === 'ORG_MEMBERS', canSeeStats: false });
        // La configuration guidée s'ouvre à qui a l'un des droits de ses parcours (ici, la question des invitations).
        expect(membersOnly.map(g => g.group.id)).toEqual(['organization', 'people']);
        expect(membersOnly[0].sections.map(s => s.node.route)).toEqual(['OrgSettingsSetup']);
        expect(membersOnly[1].sections.map(s => s.node.route)).toEqual(['OrgSettingsMembers', 'OrgSettingsInvitations']);
    });

    test('statistiques : un groupe, la vue d’ensemble toujours, chaque module selon son activation', () => {
        const statsOnly: SettingsAccessContext = { can: () => false, canSeeStats: true, modules: { todo: true } };
        expect(firstSettingsRoute(statsOnly)).toBe('OrgSettingsStats');
        const nav = settingsNav(statsOnly);
        expect(nav.map(g => g.group.id)).toEqual(['stats']);
        expect(nav[0].sections.map(s => s.node.route)).toEqual(['OrgSettingsStats', 'OrgSettingsStatsMessages', 'OrgSettingsStatsTasks']);
        expect(firstSettingsRoute({ ...statsOnly, canSeeStats: false })).toBeNull();
    });
});

describe('configuration guidée', () => {
    test('finie : on arrive sur Profil et la page Configuration prend une coche', () => {
        const owner: SettingsAccessContext = { can: () => true, canSeeStats: true, modules: {} };
        expect(firstSettingsRoute(owner)).toBe('OrgSettingsSetup');
        expect(settingsNav(owner)[0].sections[0]).toMatchObject({ target: 'OrgSettingsSetup', icon: 'bi-signpost-2' });
        const done = { ...owner, setupDone: true };
        expect(firstSettingsRoute(done)).toBe('OrgSettingsProfile');
        expect(settingsNav(done)[0].sections[0]).toMatchObject({ target: 'OrgSettingsSetup', icon: 'bi-check2-circle' });
    });
});

describe('sous-sections', () => {
    // Un registre d'essai : une section sans composant, qui mène à sa première sous-section visible.
    const groups: SettingsGroupDef[] = [{
        id: 'g', name: 'Groupe', permission: 'ORG_GENERAL',
        sections: [{
            route: 'OrgSettingsParent', path: 'parent', name: 'Parent', icon: 'bi-x',
            children: [
                { route: 'OrgSettingsChildA', path: 'a', name: 'A', permission: 'ORG_AI', component: page },
                { route: 'OrgSettingsChildB', path: 'b', name: 'B', component: page, aliases: [{ path: 'old-b' }] },
            ],
        }],
    }];
    const nodes = flattenSettings(groups);

    test('chemins imbriqués, redirection de la section vers sa première sous-section', () => {
        const routes = buildSettingsRoutes(groups);
        expect(routes.map(r => r.path)).toEqual(['parent', 'parent/a', 'parent/b', 'old-b']);
        expect(routes[0]).toMatchObject({ name: 'OrgSettingsParent', redirect: { name: 'OrgSettingsChildA' } });
    });

    test('la section mène à la première sous-section que le membre voit', () => {
        const noAi: SettingsAccessContext = { ...everything, can: p => p !== 'ORG_AI' };
        const [group] = settingsNav(noAi, nodes);
        expect(group.sections[0].target).toBe('OrgSettingsChildB');
        expect(group.sections[0].children.map(c => c.route)).toEqual(['OrgSettingsChildB']);
        expect(settingsNav({ ...everything, can: () => false }, nodes)).toEqual([]);
    });

    test('une sous-section hérite de la permission de son groupe', () => {
        expect(nodes.find(n => n.route === 'OrgSettingsChildB')?.permission).toBe('ORG_GENERAL');
        expect(nodes.find(n => n.route === 'OrgSettingsChildA')?.permission).toBe('ORG_AI');
    });
});
