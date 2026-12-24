import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_SEARCH_INDEX, searchSettings } from './settingsSearch';
import { AI_PROVIDERS } from '@/services/aiProviders';
import { POLICY_FEATURES } from '@/services/aiFeaturePolicies';
import { ORG_MODULES } from './orgModules';

const all = () => true;
const ids = (query: string, canSee: (route: string) => boolean = all) => searchSettings(query, canSee).map(r => r.entry.id);

describe('searchSettings', () => {
    test('ignore accents, casse et apostrophes', () => {
        expect(ids('ROLE')).toContain('roles-list');
        expect(ids('reflexion')).toEqual(['ai-reasoning']);
        expect(ids("d’invitation")).toContain('members-invite-links');
    });

    test('trouve par mot-clé, pas seulement par libellé', () => {
        expect(ids('expulser')).toContain('members-list');
        expect(ids('calendrier')).toContain('general-module-agenda');
    });

    test('chaque mot doit correspondre, en début de mot', () => {
        expect(ids('supprimer organisation')).toEqual(['general-delete']);
        expect(ids('xyzzy')).toEqual([]);
        expect(ids('nisation')).toEqual([]); // pas de correspondance au milieu d'un mot
    });

    test('le libellé passe avant les mots-clés, le réglage avant sa page', () => {
        // « Logo » : libellé du réglage ; la page Paramètres généraux ne correspond pas.
        expect(ids('logo')[0]).toBe('general-logo');
        // « Webhooks » : la liste (un réglage) passe avant sa page.
        expect(ids('webhook')[0]).toBe('webhooks-list');
        expect(ids('webhook')).toContain('OrgSettingsWebhooks');
        // « Stockage » : les réglages dont le libellé commence par le mot passent avant la page.
        expect(ids('stockage')[0]).toBe('storage-usage');
    });

    test('requête vide : aucun résultat', () => {
        expect(ids('')).toEqual([]);
        expect(ids('   ')).toEqual([]);
    });

    test('écarte les pages que le membre ne voit pas', () => {
        const noAI = (route: string) => !route.startsWith('OrgSettingsAI');
        expect(ids('fournisseur', noAI)).toEqual([]);
        expect(ids('module ia', noAI)).toEqual(['general-module-ai']);
    });

    test('fil d’Ariane : groupe, page, et sous-page s’il y en a une', () => {
        const runtime = searchSettings('politique du runtime', all)[0];
        expect(runtime.entry.id).toBe('ai-runtime-policy');
        expect(runtime.breadcrumb).toBe('Synco AI › Runtime');
        expect(runtime.icon).toBe('bi-hdd-rack');
        expect(searchSettings('logo', all)[0].breadcrumb).toBe('Organisation › Profil');
        expect(searchSettings('anthropic', all)[0].breadcrumb).toBe('Synco AI › Fournisseurs');
    });

    test('chaque règle de Synco AI mène à la page de son sujet', () => {
        const pageOf = (q: string) => searchSettings(q, all)[0].entry.route;
        expect(pageOf('accès web')).toBe('OrgSettingsAIWebSearch');
        expect(pageOf('fournisseurs ia privés')).toBe('OrgSettingsAIMemberKeys');
        expect(pageOf('mode runtime')).toBe('OrgSettingsAIRuntime');
        expect(pageOf('mode autonome')).toBe('OrgSettingsAISecurity');
        expect(pageOf('transcription dans le cloud')).toBe('OrgSettingsAITranscription');
    });
});

describe('index des paramètres', () => {
    const root = join(import.meta.dir, 'views');
    const vueFiles = (dir: string): string[] => readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? vueFiles(path) : path.endsWith('.vue') ? [path] : [];
    });
    const sources = vueFiles(root).map(f => readFileSync(f, 'utf8')).join('\n');

    // Ancres statiques des pages, plus celles qu'AiProviderCard et FeaturePolicyCard posent pour chaque élément.
    const staticAnchors = new Set([...sources.matchAll(/\sdata-setting="([^"]+)"/g)].map(m => m[1]));
    const dynamicAnchors = new Set([
        ...AI_PROVIDERS.map(p => `ai-provider-${p.id}`),
        ...POLICY_FEATURES.map(f => `ai-policy-${f}`),
        ...ORG_MODULES.map(m => `general-module-${m.key}`),
    ]);
    const indexed = new Set(SETTINGS_SEARCH_INDEX.flatMap(e => (e.anchor ? [e.anchor] : [])));

    test('les ancres dynamiques sont bien posées par leurs composants', () => {
        expect(sources).toContain(':data-setting="`ai-provider-${meta.id}`"');
        expect(sources).toContain(':data-setting="`ai-policy-${summary.feature}`"');
        expect(sources).toContain(':data-setting="`general-module-${m.key}`"');
    });

    test('chaque ancre de l’index existe dans une page', () => {
        const missing = [...indexed].filter(a => !staticAnchors.has(a) && !dynamicAnchors.has(a));
        expect(missing).toEqual([]);
    });

    test('chaque ancre posée dans une page est dans l’index', () => {
        const orphan = [...staticAnchors, ...dynamicAnchors].filter(a => !indexed.has(a));
        expect(orphan).toEqual([]);
    });

    test('identifiants uniques', () => {
        const all = SETTINGS_SEARCH_INDEX.map(e => e.id);
        expect(new Set(all).size).toBe(all.length);
    });
});
