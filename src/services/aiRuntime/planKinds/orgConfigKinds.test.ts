import { afterEach, describe, expect, mock, test } from 'bun:test';
import oc from '../../../../scripts/e2ee-vectors/org-config-kinds.json';
import { PlanInvalidError, ToolManifest, validatePlan, type JsonObject, type JsonValue, type PlanContext } from '@/assets/utils/aiActionPlan';
import { isAutoAcceptable } from '@/services/aiAutoAccept';

mock.module('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, del: async () => {} }));

// Kinds de configuration (L17-conf, 12 §4.2 bis, 15 §13) rejoués sur le vecteur `org-config-kinds.json` : validation
// stricte (aucune clé), exécutant toujours l'appareil, permission recontrôlée par l'appareil, hausses de pouvoir.

const { setPlanKindModules } = await import('./index');
const { CONFIG_KINDS, configAllowed, carriesSecret } = await import('./orgConfigArgs');
const { mergeAiConfig, mergeModules, acceptedWarningVersion } = await import('./orgConfigApply');
const { computeRaises, raiseSentence, namedRaiseRows } = await import('../plan/powerRaise');
const { isSensitiveAction, buildPlanModel } = await import('../plan/planModel');
const { noResolver } = await import('../plan/planLabels');
const { canAutoAccept } = await import('../plan/planAutoAccept');

const mods: Record<string, { default: unknown }> = {};
for (const k of CONFIG_KINDS) mods[`./${k}.ts`] = { default: (await import(`./${k}.ts`)).default };
const inject = () => setPlanKindModules(mods);
afterEach(() => setPlanKindModules(undefined));

const ids = oc.ids;
const ctx = (patch: Partial<PlanContext> = {}): PlanContext => ({
    sessionId: ids.sessionId, maxLifetimeSecs: ids.expiresAt - ids.createdAt, manifest: new ToolManifest(), mode: 'ask', createThreadAsk: true,
    availableTools: new Set([oc.configTool]), ...patch,
});
const plan = (actions: JsonValue[]): JsonObject => ({
    v: 1, planId: ids.planId, sessionId: ids.sessionId, toolCallId: ids.toolCallId, createdAt: ids.createdAt, expiresAt: ids.expiresAt, summary: 'Réglages', actions,
});
const detailOf = (fn: () => unknown): string => {
    try { fn(); return 'ok'; } catch (e) { return e instanceof PlanInvalidError ? e.detail : String(e); }
};

describe('validation (vecteur validationCases)', () => {
    for (const c of oc.validationCases) {
        test(c.name, () => {
            inject();
            const tools = (c as { tools?: string[] }).tools;
            const got = detailOf(() => validatePlan(plan(c.actions as JsonValue[]), ctx(tools ? { availableTools: new Set(tools) } : {})));
            expect(got).toBe(c.expect === 'ok' ? 'ok' : (c as { detail: string }).detail);
        });
    }

    test('mode autonome : chaque action de configuration reste à l’appareil (PC149)', () => {
        inject();
        const ok = oc.validationCases[0]!;
        for (const mode of ['ask', 'auto'] as const) {
            const graph = validatePlan(plan(ok.actions as JsonValue[]), ctx({ mode }));
            expect(graph.actions.every(a => a.executor === 'device')).toBe(true);
        }
    });

    test('sans le registre (kind non déclaré) : refusé', () => {
        expect(detailOf(() => validatePlan(plan([{ n: 1, kind: 'org.settings.update', args: { name: 'a' } }]), ctx()))).toBe('plan_kind');
    });
});

describe('sensibles : jamais précochés, jamais « Toujours accepter », jamais acceptés sans clic', () => {
    test('chaque kind est sensible et hors liste blanche', () => {
        for (const k of CONFIG_KINDS) {
            expect(isSensitiveAction(k, undefined, [])).toBe(true);
            expect(isAutoAcceptable(k)).toBe(false);
        }
    });

    test('un plan d’une baisse de pouvoir, liste « Toujours accepter » forcée et politique ouverte : clic exigé', () => {
        inject();
        const actions = [{ n: 1, kind: 'ai.self.opt_in', args: { feature: 'web_access', enabled: false } }];
        const opened = { plan: plan(actions), graph: validatePlan(plan(actions), ctx({ mode: 'auto' })) } as unknown as Parameters<typeof buildPlanModel>[0];
        const model = buildPlanModel(opened, noResolver);
        expect(model.actions[0]!.sensitive).toBe(true);
        expect(canAutoAccept(model, ['ai.self.opt_in'], [], true)).toBe(false);
    });
});

describe('permission recontrôlée par l’appareil (vecteur permissionCases)', () => {
    for (const c of oc.permissionCases) {
        test(c.name, () => {
            const kind = c.config.kind as (typeof CONFIG_KINDS)[number];
            const args = (c.config as unknown as JsonObject);
            const rights = { isOwner: c.user.isOwner, permissions: new Set(c.user.permissions), allowedPolicies: new Set(c.allowedPolicies) };
            expect(configAllowed(kind, args, rights) ? 'allowed' : 'permission_required').toBe(c.expect as 'allowed' | 'permission_required');
        });
    }
    test('hors de l’org : refus', () => {
        for (const k of CONFIG_KINDS) expect(configAllowed(k, { feature: 'web_access', enabled: false }, null)).toBe(false);
    });
});

describe('hausses de pouvoir (vecteur raiseCases)', () => {
    const state = oc.raiseState as unknown as Parameters<typeof computeRaises>[1];
    for (const c of oc.raiseCases) {
        test(c.name, () => {
            expect(computeRaises(c.action as { kind: string; args: JsonObject }, state)).toEqual(c.expect as ReturnType<typeof computeRaises>);
        });
    }

    test('codes du vecteur seulement, une phrase par effet', () => {
        const codes = new Set(oc.raiseCases.flatMap(c => c.expect.map(e => e.code)));
        expect([...codes].sort()).toEqual([...oc.raiseCodes].sort());
        for (const c of oc.raiseCases) for (const r of c.expect) expect(raiseSentence(r as ReturnType<typeof computeRaises>[number]).length).toBeGreaterThan(10);
    });

    test('état illisible : toute ouverture est signalée (échec fermé)', () => {
        expect(computeRaises({ kind: 'org.ai.policy.update', args: { feature: 'web_access', addMemberIds: ['cm3userexample00000000001'] } }, {})).toHaveLength(1);
        expect(computeRaises({ kind: 'ai.self.opt_in', args: { feature: 'web_access', enabled: true } }, {})).toHaveLength(1);
        expect(computeRaises({ kind: 'org.modules.update', args: { modules: { agenda: true } } }, {})).toHaveLength(1);
        expect(computeRaises({ kind: 'org.ai.personal_provider.block', args: { providerId: 'x', blocked: false } }, {})).toHaveLength(1);
        // Relecture m7 : politique d'outil inconnue = `deny` ; plafonds inconnus = toute valeur est une hausse.
        expect(computeRaises({ kind: 'org.ai.config.update', args: { runtime: { toolPolicy: { create_task: 'ask' }, limits: { maxStepsPerTurn: 1 }, maxDelegationDays: 1 } } }, {}))
            .toEqual([{ code: 'runtime_widened', subject: 'maxDelegationDays' }, { code: 'tool_relaxed', subject: 'create_task' }, { code: 'runtime_widened', subject: 'maxStepsPerTurn' }]);
    });
});

describe('bénéficiaires nommés depuis l’état relu (relecture I4)', () => {
    const memberNames = { u1: 'Alice Martin', u2: 'Bob\u202eniboR', u3: 'Chloé' };
    const act = (kind: string, args: JsonObject) => ({ n: 1, kind, args, label: 'intitulé du plan' });

    test('membres ajoutés à une politique : nommés dans l’intitulé et la phrase rouge — échoue sans la résolution', () => {
        inject();
        const rows = namedRaiseRows([act('org.ai.policy.update', { feature: 'web_access', mode: 'list', addMemberIds: ['u1', 'u2', 'zz'] })], { policies: { web_access: 'none' }, memberNames });
        expect(rows).toHaveLength(1);
        expect(rows[0]!.label).toBe('Politique « accès web » : ouvert à une liste de membres, +3 membres (« Alice Martin », « Bob niboR » et 1 inconnu de l’organisation)');
        expect(rows[0]!.sentences).toEqual(['Ouvre « accès web » à « Alice Martin », « Bob niboR » et 1 inconnu de l’organisation.']);
    });

    test('un nom choisi par un membre est toujours cité : « personne » ne se lit pas comme un mot de la phrase', () => {
        inject();
        const rows = namedRaiseRows([act('org.ai.policy.update', { feature: 'web_access', addMemberIds: ['u9'] })], { policies: { web_access: 'list' }, memberNames: { u9: 'personne' } });
        expect(rows[0]!.sentences).toEqual(['Ouvre « accès web » à « personne ».']);
        const unblock = namedRaiseRows([act('org.ai.personal_provider.block', { providerId: 'p1', blocked: false })], { personalProviders: [{ id: 'p1', blocked: true, userId: 'u9' }], memberNames: { u9: 'personne' } });
        expect(unblock[0]!.sentences[0]).toContain('de « personne » :');
    });

    test('jusqu’à 100 membres : tous nommés dans la section rouge, l’intitulé en montre 3', () => {
        inject();
        const many = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`m${i}`, `Membre ${i}`]));
        const rows = namedRaiseRows([act('org.ai.policy.update', { feature: 'agent_memory', addMemberIds: Object.keys(many) })], { policies: { agent_memory: 'list' }, memberNames: many });
        expect(rows[0]!.label).toContain('(« Membre 0 », « Membre 1 », « Membre 2 » et 97 autres)');
        for (let i = 0; i < 100; i++) expect(rows[0]!.sentences[0]).toContain(i === 99 ? 'et « Membre 99 ».' : i === 98 ? '« Membre 98 » et' : `« Membre ${i} »,`);
    });

    test('déblocage : le propriétaire relu est nommé ; inconnu, la phrase le dit', () => {
        inject();
        const a = act('org.ai.personal_provider.block', { providerId: 'p1', blocked: false });
        const named = namedRaiseRows([a], { personalProviders: [{ id: 'p1', blocked: true, userId: 'u3' }], memberNames });
        expect(named[0]!.label).toBe('Débloquer un fournisseur personnel de « Chloé »');
        expect(named[0]!.sentences[0]).toContain('Débloque le fournisseur personnel de « Chloé »');
        const unknown = namedRaiseRows([a], {});
        expect(unknown[0]!.label).toBe('Débloquer un fournisseur personnel d’un membre');
        expect(unknown[0]!.sentences[0]).toContain('que Synco n’a pas pu identifier');
    });

    test('intitulé du plan : membres nommés par l’annuaire de l’org', () => {
        inject();
        const actions = [{ n: 1, kind: 'org.ai.policy.update', args: { feature: 'subagents', addMemberIds: ['u1'] } }];
        const opened = { plan: plan(actions), graph: validatePlan(plan(actions), ctx()) } as unknown as Parameters<typeof buildPlanModel>[0];
        const model = buildPlanModel(opened, { resolve: (k, id) => (k === 'user' && id === 'u1' ? 'Alice' : null) });
        expect(model.actions[0]!.label).toContain('+1 membre (« Alice »)');
    });
});

describe('activation personnelle : avertissement officiel versionné avant l’envoi (relecture I3)', () => {
    test('la version n’est rendue qu’après l’avertissement affiché et accepté — échoue sans l’affichage', async () => {
        const shown: Array<[string, string | null]> = [];
        const v = await acceptedWarningVersion('web_access', { warningVersion: 3, provider: 'mojeek' }, async (f, p) => { shown.push([f, p]); return true; });
        expect(v).toBe(3);
        expect(shown).toEqual([['web_access', 'mojeek']]);
    });

    test('avertissement refusé ou fermé : rien n’est envoyé (DeviceNotSentError)', async () => {
        const err = await acceptedWarningVersion('autonomous_mode', { warningVersion: 2 }, async () => false).catch(e => e);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).name).toBe('DeviceNotSentError');
        expect((err as Error).message).toBe('warning_declined');
    });

    test('aucune version courante (fonctionnalité non permise) : l’avertissement n’est même pas ouvert', async () => {
        let opened = false;
        const err = await acceptedWarningVersion('web_access', { warningVersion: null }, async () => { opened = true; return true; }).catch(e => e);
        expect((err as Error).message).toBe('feature_not_allowed');
        expect(opened).toBe(false);
    });
});

describe('écriture : aucune clé relue ne repart, seuls les champs de l’action changent', () => {
    const normalize = (raw: unknown) => ({ defaultProvider: 'local', reasoningEffort: 'medium', providers: { local: { enabled: true } }, raw });
    test('config v2 : fusion champ par champ, clé et alias retirés', () => {
        const current = { defaultProvider: 'openai', providers: { openai: { enabled: true, modelId: 'm', apiKey: 'fuite', hasApiKey: true }, mistral: { enabled: false, key: 'x' } }, runtime: { enabled: false, toolPolicy: { a: 'ask' }, limits: { maxStepsPerTurn: 10 } } };
        const out = mergeAiConfig(current, { providers: { mistral: { enabled: true, strongModelId: null } }, runtime: { toolPolicy: { b: 'deny' }, limits: { maxTokensPerTurn: 5 } } }, normalize);
        expect(carriesSecret(out as unknown as JsonObject)).toBe(false);
        expect(out).toEqual({
            defaultProvider: 'openai',
            providers: { openai: { enabled: true, modelId: 'm', hasApiKey: true }, mistral: { enabled: true, strongModelId: '' } },
            runtime: { enabled: false, toolPolicy: { a: 'ask', b: 'deny' }, limits: { maxStepsPerTurn: 10, maxTokensPerTurn: 5 } },
        });
    });
    test('ancien format : lu par la normalisation, écrit en v2', () => {
        const out = mergeAiConfig({ provider: 'local' }, { reasoningEffort: 'low' }, normalize);
        expect(out.providers).toEqual({ local: { enabled: true } });
        expect(out.reasoningEffort).toBe('low');
    });
    test('modules : l’existant est gardé, sans clé', () => {
        expect(mergeModules({ todo: true, aiConfig: { providers: { openai: { apiKey: 'x', enabled: true } } } }, { agenda: true }))
            .toEqual({ todo: true, agenda: true, aiConfig: { providers: { openai: { enabled: true } } } });
    });
});
