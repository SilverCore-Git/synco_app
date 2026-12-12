import { describe, expect, test } from 'bun:test';
import type { ApiPort, HttpMethod } from '@/services/aiRuntime/ports';
import {
    allowedPersonalKinds, AI_PROVIDERS, isConnectableKind, isProviderChoice, normalizeAiConfig, personalIdOfChoice, PERSONAL_PROVIDER_KINDS,
    PROVIDER_KEY_PAGES, regimeOf, resolveEffectiveChoice, type UsablePersonalProvider,
} from './aiProviders';
import {
    PERSONAL_KIND_META, PERSONAL_PROVIDER_WARNING_VERSION, PersonalProviderApiError, addPersonalProvider, blockPersonalProvider,
    kindMeta, listMyPersonalProviders, updatePersonalProvider, listPersonalProvidersAdmin, personalProviderErrorMessage,
    chatCompletionsUrl, keyTestMessage, testProviderKey, usablePersonalProviders, type PersonalProvider,
} from './aiPersonalProviders';
import { GrantApiError, createModelGrant, listAlwaysGrants, revokeAlwaysGrant } from './aiModelGrants';

function fakeApi(handler: (method: HttpMethod, path: string, body?: unknown) => { status: number; body: unknown }) {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const api: ApiPort = { request: async (method, path, body) => { calls.push({ method, path, body }); return handler(method, path, body); } };
    return { api, calls };
}

describe('paliers et types de fournisseurs (aiConfig)', () => {
    test('ancien format sans paliers ni types : rien d\'ajouté, tous les types permis', () => {
        const cfg = normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true, modelId: 'm' } } });
        expect(cfg.providers.openai).toEqual({ enabled: true, modelId: 'm', models: ['m'] });
        expect(cfg.personalProviders).toBeUndefined();
        expect(allowedPersonalKinds(cfg)).toEqual(PERSONAL_PROVIDER_KINDS);
    });
    test('paliers lus, types inconnus ignorés', () => {
        const cfg = normalizeAiConfig({
            defaultProvider: 'openai',
            providers: { openai: { enabled: true, modelId: 'm', lightModelId: 'l', strongModelId: 's' } },
            personalProviders: { allowedKinds: ['openai', 'local', 'x', 'openai'] },
        });
        expect(cfg.providers.openai).toMatchObject({ lightModelId: 'l', strongModelId: 's' });
        expect(allowedPersonalKinds(cfg)).toEqual(['openai']);
    });
    test('chaque type permis a ses métadonnées (liste extensible)', () => {
        for (const k of PERSONAL_PROVIDER_KINDS) expect(PERSONAL_KIND_META[k].id).toBe(k);
        expect(kindMeta('inconnu')).toBeNull();
    });
});

describe('API des fournisseurs personnels', () => {
    test('la liste du membre ne lit jamais de clé : seulement hasApiKey', async () => {
        const { api } = fakeApi(() => ({ status: 200, body: { providers: [
            { id: 'p1', kind: 'openai', label: 'Mon OpenAI', config: { modelId: 'm' }, hasApiKey: true, apiKey: 'sk-secret', state: 'active', createdAt: '2026-01-01' },
            { id: 'p2', kind: 'custom', label: 'Bloqué', config: null, hasApiKey: false, state: 'blocked', createdAt: '' },
            { id: 'p3', state: 'bizarre' },
        ] } }));
        const list = await listMyPersonalProviders(api, 'o1');
        expect(list.map(p => p.id)).toEqual(['p1', 'p2']);
        expect(JSON.stringify(list)).not.toContain('sk-secret');
        expect(list[1]!.state).toBe('blocked');
        expect(list[1]!.config).toBeNull();
    });
    test('ajout : version de l\'avertissement envoyée, clé vide = null', async () => {
        const { api, calls } = fakeApi(() => ({ status: 201, body: {} }));
        await addPersonalProvider(api, 'o 1', { kind: 'custom', label: ' Mon Ollama ', config: { modelId: 'm', endpointUrl: 'https://x.example' }, apiKey: '' });
        expect(calls[0]).toEqual({ method: 'POST', path: '/api/orgs/o%201/ai/personal-providers', body: {
            kind: 'custom', label: 'Mon Ollama', config: { modelId: 'm', endpointUrl: 'https://x.example' }, apiKey: null, warningVersion: PERSONAL_PROVIDER_WARNING_VERSION,
        } });
    });
    test('erreur de l\'API : code typé et message lisible, jamais le code brut', async () => {
        const { api } = fakeApi(() => ({ status: 403, body: { error: 'personal_provider_blocked' } }));
        const err = await addPersonalProvider(api, 'o', { kind: 'openai', label: 'a', config: { modelId: 'm' }, apiKey: 'k' }).catch(e => e);
        expect(err).toBeInstanceOf(PersonalProviderApiError);
        expect(personalProviderErrorMessage(err.code)).toContain("interdit par l'administrateur de votre organisation");
        expect(personalProviderErrorMessage('???')).not.toContain('???');
    });
    test('vue admin : filtres en paramètres, aucune clé lue même si le serveur en renvoyait une', async () => {
        const { api, calls } = fakeApi(() => ({ status: 200, body: { items: [
            { id: 'p1', userId: 'u1', kind: 'gateway', label: 'G', host: 'g.example', models: ['a', 3, 'b'], state: 'active', createdAt: 'd', apiKey: 'sk-secret' },
        ], next: 'p1' } }));
        const page = await listPersonalProvidersAdmin(api, 'o', { kind: 'gateway', memberId: 'u1', cursor: 'c0' });
        expect(calls[0]!.path).toBe('/api/orgs/o/ai/personal-providers/admin?cursor=c0&memberId=u1&kind=gateway');
        expect(page.items[0]!.models).toEqual(['a', 'b']);
        expect(page.next).toBe('p1');
        expect(JSON.stringify(page)).not.toContain('sk-secret');
    });
    test('modification : PATCH, clé envoyée seulement si ressaisie, avertissement ré-accepté', async () => {
        const { api, calls } = fakeApi(() => ({ status: 200, body: {} }));
        await updatePersonalProvider(api, 'o', 'p1', { label: ' Nouveau ', config: { modelId: 'm2' }, apiKey: '' });
        await updatePersonalProvider(api, 'o', 'p1', { label: 'N', config: { modelId: 'm2' }, apiKey: 'sk-new' });
        expect(calls[0]).toEqual({ method: 'PATCH', path: '/api/orgs/o/ai/personal-providers/p1', body: { label: 'Nouveau', config: { modelId: 'm2' }, warningVersion: PERSONAL_PROVIDER_WARNING_VERSION } });
        expect(calls[1]!.body).toMatchObject({ apiKey: 'sk-new' });
    });
    test('blocage : POST sur la route admin', async () => {
        const { api, calls } = fakeApi(() => ({ status: 204, body: null }));
        await blockPersonalProvider(api, 'o', 'p/1');
        expect(calls[0]).toMatchObject({ method: 'POST', path: '/api/orgs/o/ai/personal-providers/p%2F1/block' });
    });
});

describe('API des accords de modèle', () => {
    test('création : route utilisateur de la conversation, portée et appel d\'outil', async () => {
        const { api, calls } = fakeApi(() => ({ status: 201, body: { id: 'g1' } }));
        const id = await createModelGrant(api, 'o', 's1', { provider: 'mistral', modelId: 'm', scope: 'always', toolCallId: 'tc1' });
        expect(id).toBe('g1');
        expect(calls[0]).toEqual({ method: 'POST', path: '/api/orgs/o/ai/sessions/s1/model-grants', body: { provider: 'mistral', modelId: 'm', scope: 'always', toolCallId: 'tc1' } });
    });
    test('liste « toujours » et révocation', async () => {
        const { api, calls } = fakeApi((m) => (m === 'GET' ? { status: 200, body: { grants: [{ id: 'g', provider: 'openai', modelId: 'm', createdAt: 'd' }, { id: 5 }] } } : { status: 204, body: null }));
        expect((await listAlwaysGrants(api, 'o')).map(g => g.id)).toEqual(['g']);
        await revokeAlwaysGrant(api, 'o', 'g');
        expect(calls[1]).toMatchObject({ method: 'DELETE', path: '/api/orgs/o/ai/model-grants/g' });
    });
    test('refus de l\'API : GrantApiError', async () => {
        const { api } = fakeApi(() => ({ status: 400, body: { error: 'model_not_allowed' } }));
        const err = await createModelGrant(api, 'o', 's', { provider: 'p', modelId: 'm', scope: 'once', toolCallId: 't' }).catch(e => e);
        expect(err).toBeInstanceOf(GrantApiError);
        expect(err.code).toBe('model_not_allowed');
    });
});

describe('Claude et « Connecter » guidé (PC152, PC153)', () => {
    test('anthropic : fournisseur cloud en régime server et type personnel, avec ses modèles par défaut', () => {
        expect(regimeOf('anthropic')).toBe('server');
        expect(AI_PROVIDERS.find(p => p.id === 'anthropic')).toMatchObject({ category: 'cloud', needsKey: true, defaultModel: 'claude-sonnet-5-5' });
        expect(PERSONAL_KIND_META.anthropic).toMatchObject({ cloud: true, needsKey: true });
        expect(allowedPersonalKinds(normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true } } }))).toContain('anthropic');
    });

    test('ancien aiConfig sans anthropic : lu sans erreur, aucun fournisseur Claude ajouté', () => {
        const cfg = normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true, modelId: 'm' } } });
        expect(cfg.providers.anthropic).toBeUndefined();
        expect(normalizeAiConfig({ defaultProvider: 'anthropic', providers: { anthropic: { enabled: true, modelId: 'claude-sonnet-5-5' } } }).defaultProvider).toBe('anthropic');
    });

    test('liens officiels : https, hôte attendu, sans paramètre — échoue si un lien venait d\'une autre origine', () => {
        for (const [kind, page] of Object.entries(PROVIDER_KEY_PAGES)) {
            const u = new URL(page.url);
            expect(u.protocol).toBe('https:');
            expect(u.host).toBe(page.host);
            expect(u.search + u.hash).toBe('');
            expect(isConnectableKind(kind)).toBe(true);
        }
        expect(PROVIDER_KEY_PAGES.anthropic.host).toBe('platform.claude.com');
        for (const bad of ['custom', 'gateway', '__proto__', 'constructor', '']) expect(isConnectableKind(bad)).toBe(false);
    });

    test('test de clé : POST fixe { kind, apiKey } vers /test-key, résultat sans clé', async () => {
        const { api, calls } = fakeApi(() => ({ status: 200, body: { ok: true, code: 'ok' } }));
        expect(await testProviderKey(api, 'o 1', 'anthropic', 'sk-ant-xxxxxxxx')).toEqual({ ok: true, code: 'ok' });
        expect(calls).toEqual([{ method: 'POST', path: '/api/orgs/o%201/ai/personal-providers/test-key', body: { kind: 'anthropic', apiKey: 'sk-ant-xxxxxxxx' } }]);
    });

    test('échecs : clé refusée, trop de tests, réponse illisible, réseau coupé ; ok ne vaut vrai que si le code est ok', async () => {
        const run = async (status: number, body: unknown) => testProviderKey(fakeApi(() => ({ status, body })).api, 'o1', 'mistral', 'k'.repeat(10));
        expect(await run(200, { ok: false, code: 'invalid_key' })).toEqual({ ok: false, code: 'invalid_key' });
        expect(await run(200, { ok: true, code: 'invalid_key' })).toEqual({ ok: false, code: 'invalid_key' });
        expect(await run(200, { ok: true, code: 'inconnu' })).toEqual({ ok: false, code: 'provider_error' });
        expect(await run(429, { error: 'rate_limited' })).toEqual({ ok: false, code: 'rate_limited' });
        expect(await run(400, { error: 'invalid_body' })).toEqual({ ok: false, code: 'provider_error' });
        const down: ApiPort = { request: async () => { throw new Error('réseau'); } };
        expect(await testProviderKey(down, 'o1', 'gemini', 'k'.repeat(10))).toEqual({ ok: false, code: 'network' });
    });

    test('messages : un par code, jamais le code brut ni la clé', () => {
        for (const c of ['ok', 'invalid_key', 'rate_limited', 'provider_error', 'unreachable', 'network'] as const) {
            const m = keyTestMessage(c, 'Claude');
            expect(m.length).toBeGreaterThan(10);
            expect(m).not.toContain('_');
        }
    });
});

describe('choix d\'un fournisseur personnel dans la conversation (15 §12.5)', () => {
    const row = (over: Partial<PersonalProvider>): PersonalProvider => ({
        id: 'p1', kind: 'anthropic', label: 'Mon Claude', config: { modelId: 'claude-sonnet-5-5' }, hasApiKey: true, state: 'active', createdAt: '', ...over,
    });

    test('seules les lignes actives, permises et complètes sont proposées', () => {
        const rows = [
            row({ id: 'ok' }),
            row({ id: 'nokey', hasApiKey: false }),
            row({ id: 'blocked', state: 'blocked', config: null }),
            row({ id: 'custom', kind: 'custom', hasApiKey: false, config: { modelId: 'llama', endpointUrl: 'https://llm.test/v1' } }),
            row({ id: 'custom-sans-url', kind: 'custom', config: { modelId: 'llama' } }),
            row({ id: 'gw', kind: 'gateway', hasApiKey: false, config: { modelId: 'llama', gatewayUrl: 'https://gw.test' } }),
            row({ id: 'mistral', kind: 'mistral' }),
            row({ id: 'inconnu', kind: 'autre' }),
        ];
        expect(usablePersonalProviders(rows, PERSONAL_PROVIDER_KINDS).map(p => p.id)).toEqual(['ok', 'custom', 'gw', 'mistral']);
        expect(usablePersonalProviders(rows, ['mistral']).map(p => p.id)).toEqual(['mistral']);
        expect(usablePersonalProviders([row({ label: '' })], PERSONAL_PROVIDER_KINDS)[0]).toMatchObject({ label: 'Anthropic (Claude)', kind: 'anthropic', modelId: 'claude-sonnet-5-5' });
    });

    test('personal:<id> : gardé s\'il est utilisable, sinon défaut de l\'org ; une conversation rouverte passe avant', () => {
        const cfg = normalizeAiConfig({ defaultProvider: 'openai', providers: { openai: { enabled: true, modelId: 'gpt' }, local: { enabled: true } } });
        const mine: UsablePersonalProvider[] = [{ id: 'p1', kind: 'anthropic', label: 'Mon Claude', modelId: 'claude-sonnet-5-5' }];
        expect(resolveEffectiveChoice(cfg, { provider: 'personal:p1' }, mine)).toEqual({ provider: 'anthropic', personal: mine[0]! });
        expect(resolveEffectiveChoice(cfg, { provider: 'personal:disparu' }, mine)).toEqual({ provider: 'openai', personal: null });
        expect(resolveEffectiveChoice(cfg, { provider: 'personal:p1' }, mine, 'local')).toEqual({ provider: 'local', personal: null });
        expect(resolveEffectiveChoice(cfg, { provider: 'local' }, mine)).toEqual({ provider: 'local', personal: null });
    });

    test('lecture du choix stocké : identifiant de l\'org ou personal:<id>, rien d\'autre', () => {
        expect(isProviderChoice('openai')).toBe(true);
        expect(isProviderChoice('personal:abc')).toBe(true);
        expect(isProviderChoice('personal:')).toBe(false);
        expect(isProviderChoice('perso')).toBe(false);
        expect(personalIdOfChoice('personal:abc')).toBe('abc');
        expect(personalIdOfChoice('openai')).toBeNull();
    });

    test('adresse d\'un serveur custom : base ou adresse complète ; https, sauf la machine elle-même', () => {
        expect(chatCompletionsUrl('https://llm.test/v1')).toBe('https://llm.test/v1/chat/completions');
        expect(chatCompletionsUrl('https://llm.test/v1/')).toBe('https://llm.test/v1/chat/completions');
        expect(chatCompletionsUrl('https://llm.test/v1/chat/completions')).toBe('https://llm.test/v1/chat/completions');
        expect(chatCompletionsUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1/chat/completions');
        expect(chatCompletionsUrl('http://llm.test/v1')).toBeNull();
        expect(chatCompletionsUrl('https://moi:secret@llm.test/v1')).toBeNull();
        expect(chatCompletionsUrl('pas une adresse')).toBeNull();
    });
});
