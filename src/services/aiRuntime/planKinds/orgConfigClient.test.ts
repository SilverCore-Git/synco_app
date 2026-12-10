import { describe, expect, test } from 'bun:test';
import type { JsonObject } from '@/assets/utils/aiActionPlan';
import type { ConfigRights } from './orgConfigArgs';
import { neverAutoTool, parseConfigChanges, runConfigChanges } from './orgConfigClient';

// `change_org_settings` hors runtime (régimes server et client, 15 §13.5, relecture I2).

const admin: ConfigRights = { isOwner: false, permissions: new Set(['ORG_GENERAL', 'ORG_AI']), allowedPolicies: new Set(['web_access']) };
const member: ConfigRights = { isOwner: false, permissions: new Set(), allowedPolicies: new Set(['web_access']) };
/** Fausse clé assemblée à l'exécution (aucune valeur de clé dans le dépôt). */
const FAKE_KEY = ['sk', 'proj', 'x'.repeat(24)].join('-');
const modules = { kind: 'org.modules.update', args: { modules: { agenda: true } } };
const optIn = { kind: 'ai.self.opt_in', args: { feature: 'web_access', enabled: true } };

function deps(rights: ConfigRights | null, fail?: number) {
    const applied: Array<{ kind: string; args: JsonObject; orgId: string }> = [];
    return {
        applied,
        deps: {
            rights: async () => rights,
            apply: async (kind: string, args: JsonObject, orgId: string) => {
                applied.push({ kind, args, orgId });
                if (fail === applied.length) throw new Error('key_cancelled');
                return { id: `id${applied.length}` };
            },
        },
    };
}

describe('arguments revérifiés par l’appareil', () => {
    test('kinds de configuration seulement, 20 au plus, aucune clé', () => {
        expect(parseConfigChanges({ changes: [modules, optIn] })?.map(c => [c.n, c.kind])).toEqual([[1, 'org.modules.update'], [2, 'ai.self.opt_in']]);
        expect(parseConfigChanges({ changes: [] })).toBeNull();
        expect(parseConfigChanges({ changes: Array(21).fill(modules) })).toBeNull();
        expect(parseConfigChanges({ changes: [{ kind: 'message.send', args: { threadId: 't', text: 'x' } }] })).toBeNull();
        expect(parseConfigChanges({ changes: [{ kind: 'org.ai.config.update', args: { providers: { openai: { apiKey: FAKE_KEY } } } }] })).toBeNull();
        expect(parseConfigChanges({ changes: [{ ...modules, extra: 1 }] })).toBeNull();
    });
});

describe('exécution après la confirmation', () => {
    test('droits recontrôlés : un changement non permis bloque tout, rien n’est envoyé — échoue sans le recontrôle', async () => {
        const { applied, deps: d } = deps(member);
        expect(await runConfigChanges({ changes: [optIn, modules] }, 'o1', d)).toEqual({ error: 'permission_required', action: 2 });
        expect(applied).toHaveLength(0);
    });

    test('droits illisibles : rien n’est envoyé', async () => {
        const { applied, deps: d } = deps(null);
        expect(await runConfigChanges({ changes: [modules] }, 'o1', d)).toEqual({ error: 'rights_unreadable' });
        expect(applied).toHaveLength(0);
    });

    test('demande invalide (clé) : rien n’est envoyé, même pour un administrateur', async () => {
        const { applied, deps: d } = deps(admin);
        expect(await runConfigChanges({ changes: [{ kind: 'org.ai.key.set', args: { provider: 'openai', key: 'sk-abc' } }] }, 'o1', d)).toEqual({ error: 'invalid_args' });
        expect(applied).toHaveLength(0);
    });

    test('dans l’ordre, pour l’org de la conversation ; arrêt au premier échec, code seulement', async () => {
        const { applied, deps: d } = deps(admin, 1);
        expect(await runConfigChanges({ changes: [modules, optIn] }, 'o1', d)).toEqual({ results: [{ n: 1, kind: 'org.modules.update', ok: false, error: 'key_cancelled' }] });
        expect(applied.map(a => a.orgId)).toEqual(['o1']);
        const ok = deps(admin);
        expect(await runConfigChanges({ changes: [modules, optIn] }, 'o1', ok.deps)).toEqual({ results: [
            { n: 1, kind: 'org.modules.update', ok: true, id: 'id1' }, { n: 2, kind: 'ai.self.opt_in', ok: true, id: 'id2' },
        ] });
    });
});

describe('jamais auto (PC149)', () => {
    test('l’outil de configuration n’est jamais exécuté sans clic ; les autres outils gardent leur règle', () => {
        expect(neverAutoTool('change_org_settings')).toBe(true);
        expect(neverAutoTool('create_task')).toBe(false);
    });
});
