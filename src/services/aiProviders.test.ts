import { describe, expect, test } from "bun:test";
import {
    modelListOf, normalizeAiConfig, parseModelPrefs, providerForRegime, resolveEffectiveModel, regimeOf, resolveEffectiveEffort, resolveEffectiveProvider,
} from "./aiProviders";

const multi = normalizeAiConfig({
    defaultProvider: 'openai',
    reasoningEffort: 'low',
    providers: {
        local: { enabled: true },
        openai: { enabled: true, modelId: 'gpt-4o', hasApiKey: true },
        mistral: { enabled: true, modelId: 'm' },
        gemini: { enabled: false },
    },
});

describe("normalizeAiConfig", () => {
    test("ancien format → un provider activé", () => {
        const cfg = normalizeAiConfig({ provider: 'gateway', gatewayUrl: 'https://gw', modelId: 'llama' });
        expect(cfg.defaultProvider).toBe('gateway');
        expect(cfg.providers.gateway).toEqual({ enabled: true, gatewayUrl: 'https://gw', modelId: 'llama', models: ['llama'] });
    });

    test("aucune config → local", () => {
        expect(normalizeAiConfig(undefined).defaultProvider).toBe('local');
    });

    test("défaut désactivé → premier provider activé", () => {
        const cfg = normalizeAiConfig({ defaultProvider: 'gemini', providers: { gemini: { enabled: false }, mistral: { enabled: true } } });
        expect(cfg.defaultProvider).toBe('mistral');
    });
});

describe("résolution du provider effectif", () => {
    test("sans préférence → défaut de l'org", () => {
        expect(resolveEffectiveProvider(multi, {})).toBe('openai');
    });

    test("préférence utilisateur prioritaire si activée", () => {
        expect(resolveEffectiveProvider(multi, { provider: 'mistral' })).toBe('mistral');
    });

    test("préférence sur un provider désormais désactivé → défaut de l'org", () => {
        expect(resolveEffectiveProvider(multi, { provider: 'gemini' })).toBe('openai');
    });

    test("l'override de session passe avant la préférence", () => {
        expect(resolveEffectiveProvider(multi, { provider: 'openai' }, 'local')).toBe('local');
    });

    test("effort : préférence sinon défaut de l'org", () => {
        expect(resolveEffectiveEffort(multi, {})).toBe('low');
        expect(resolveEffectiveEffort(multi, { reasoningEffort: 'high' })).toBe('high');
    });
});

describe("providerForRegime", () => {
    test("retrouve un provider de la même famille que la conversation", () => {
        expect(providerForRegime(multi, 'server', 'mistral')).toBe('mistral');
        expect(providerForRegime(multi, 'server')).toBe('openai');
        expect(providerForRegime(multi, 'client')).toBe('local');
        expect(providerForRegime(multi, 'gateway')).toBeNull();
    });

    test("la passerelle relève du régime client : boucle locale, plus de régime propre (L11)", () => {
        expect(regimeOf('gateway')).toBe('client');
        expect(regimeOf('custom')).toBe('client');
        expect(regimeOf('openai')).toBe('server');
    });
});

describe('plusieurs modèles par fournisseur', () => {
    test('liste lue (ancien format : défaut et paliers), défaut = premier de la liste sans modelId', () => {
        expect(modelListOf({ modelId: 'a', lightModelId: 'b' })).toEqual(['a', 'b']);
        expect(modelListOf({ models: ['x', 'x', 'avec espace', 3, 'y'], modelId: 'a' })).toEqual(['x', 'y', 'a']);
        const cfg = normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true, models: ['m1', 'm2'] } } });
        expect(cfg.providers.openai).toMatchObject({ modelId: 'm1', models: ['m1', 'm2'] });
    });

    test('modèle effectif : choix du membre s\'il est encore autorisé, sinon le défaut', () => {
        const entry = { modelId: 'a', models: ['a', 'b'] };
        expect(resolveEffectiveModel(entry, 'openai', {})).toBe('a');
        expect(resolveEffectiveModel(entry, 'openai', { models: { openai: 'b' } })).toBe('b');
        expect(resolveEffectiveModel(entry, 'openai', { models: { openai: 'retiré' } })).toBe('a');
        expect(resolveEffectiveModel(entry, 'openai', { models: { mistral: 'b' } })).toBe('a');
    });

    test('réglage ai_model_<orgId> : JSON tolérant', () => {
        expect(parseModelPrefs('{"openai":"b","personal:x":"c","bad":3}')).toEqual({ openai: 'b', 'personal:x': 'c' });
        expect(parseModelPrefs('pas du json')).toEqual({});
        expect(parseModelPrefs(undefined)).toEqual({});
        expect(parseModelPrefs('[1]')).toEqual({});
    });
});

describe('consentement cloud externe', () => {
    test('relu depuis la config enregistrée ; absent = non coché', () => {
        const cfg = normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true, modelId: 'gpt-4o', acceptedCloud: true }, mistral: { enabled: true, modelId: 'm' } } });
        expect(cfg.providers.openai?.acceptedCloud).toBe(true);
        expect(cfg.providers.mistral?.acceptedCloud).toBeUndefined();
    });
});
