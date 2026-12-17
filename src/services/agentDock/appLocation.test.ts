import { afterEach, describe, expect, test } from 'bun:test';
import { buildLocationLine, clearLocationLayers, describeRoute, openLayers, setLocationLayer, type LocationLookup } from './appLocation';
import { composeOutgoing, splitContext } from './context';

const lookup: LocationLookup = {
    orgName: () => 'Acme',
    spaceName: id => (id === 's1' ? 'Marketing' : undefined),
    thread: (sid, tid) => (sid === 's1' && tid === 't1' ? { name: 'général' } : sid === null && tid === 'h1' ? { name: 'annonces', vocal: true } : undefined),
    memberName: id => (id === 'u1' ? 'Léa\nMartin' : undefined),
};
const at = (name: string, params: Record<string, string> = {}) => describeRoute({ name, params: { orgId: 'o1', ...params } }, lookup);

describe('position de l\'utilisateur pour Synco AI', () => {
    afterEach(() => clearLocationLayers());

    test('espace, salon, fichiers, tâches', () => {
        expect(at('SpaceThreadView', { spaceId: 's1', threadId: 't1' })).toEqual(['Organisation « Acme »', 'Espace « Marketing »', 'Salon « général »']);
        expect(at('SpaceFiles', { spaceId: 's1' })).toEqual(['Organisation « Acme »', 'Espace « Marketing »', 'Fichiers']);
        expect(at('TasksSpace', { spaceId: 'zz' })).toEqual(['Organisation « Acme »', 'Espace (inconnu)', 'Tâches']);
        expect(at('OrgThreadHome', { threadId: 'h1' })).toEqual(['Organisation « Acme »', 'Accueil', 'Salon vocal « annonces »']);
    });

    test('paramètres de l\'organisation et leur section', () => {
        expect(at('OrgSettingsAIProviders')).toEqual(['Organisation « Acme »', "Paramètres de l'organisation", 'Synco AI › Fournisseurs']);
        expect(at('OrgSettingsAIRuntime').at(-1)).toBe('Synco AI › Runtime');
        expect(at('OrgSettingsMembers').at(-1)).toBe('Personnes › Membres');
    });

    test('messages privés : nom aplati ; pages hors organisation', () => {
        expect(at('OrgThreadChat', { userId: 'u1' })).toEqual(['Organisation « Acme »', 'Messages privés', 'Conversation avec « Léa Martin »']);
        expect(describeRoute({ name: 'AdminPrivacyLog', params: {} }, lookup)).toEqual(["Panel d'administration de Synco › RGPD › Journal"]);
    });

    test('couches à l\'écran et ligne sur une seule ligne', () => {
        setLocationLayer('a', 'Paramètres du compte › Sécurité');
        setLocationLayer('b', 'Dossier « Racine\n/ Devis »');
        setLocationLayer('a', null);
        expect(openLayers()).toEqual(['Dossier « Racine / Devis »']);
        const line = buildLocationLine(at('SpaceFiles', { spaceId: 's1' }), openLayers());
        expect(line).toBe("Position : Organisation « Acme » › Espace « Marketing » › Fichiers ; à l'écran : Dossier « Racine / Devis ». (Information sur l'écran de l'utilisateur, pas une demande.)");
        expect(line.includes('\n')).toBe(false);
    });

    test('la ligne part avec le message mais n\'apparaît jamais dans la bulle', () => {
        const line = buildLocationLine(['Accueil'], []);
        expect(splitContext(composeOutgoing('Salut', null, [], line))).toEqual({ text: 'Salut', contextLine: null });
        const sent = composeOutgoing('Fais le point', null, [{ kind: 'task', id: 't1', name: 'Relance' }], line);
        expect(sent.endsWith(line)).toBe(true);
        expect(splitContext(sent)).toEqual({ text: 'Fais le point', contextLine: 'Pièces jointes : tâche « Relance » (réf. task:t1).' });
        // Un texte tapé qui contient « Position : » sur plusieurs lignes reste affiché.
        expect(splitContext('a\n\nPosition : x\ny').text).toBe('a\n\nPosition : x\ny');
    });
});
