import { describe, expect, test } from 'bun:test';
import { AUTO_MODEL, LOCAL_STT_MODELS, LOCAL_STT_MODEL_IDS, candidatePlans, planForModel } from './localModels';
import {
    normalizeSttConfig, parseSttModelPrefs, resolveSttTarget, sttModelsOf, sttUnusable, usableSttProviders,
} from './sttProviders';
import { encodeWav, transcriptionsUrl } from './remoteEngines';
import { sttPayload, formOf, validateSttForms } from './sttAdmin';
import { STT_PROVIDER_IDS, STT_PROVIDERS, defaultUses, type SttProviderId } from './sttProviders';
import { planFor } from '@/services/callTranscript/enginePolicy';

describe('catalogue local', () => {
    test('chaque modèle est épinglé sur un commit (40 hexa) du dépôt onnx-community', () => {
        for (const id of LOCAL_STT_MODEL_IDS) {
            expect(LOCAL_STT_MODELS[id].revision).toMatch(/^[0-9a-f]{40}$/);
            expect(LOCAL_STT_MODELS[id].repo).toBe(`onnx-community/${id}`);
        }
    });

    test('le défaut historique ne change pas : small en WebGPU, base en WASM', () => {
        expect(planFor('webgpu')).toMatchObject({ model: 'onnx-community/whisper-small', label: 'Whisper small, WebGPU' });
        expect(planFor('wasm')).toMatchObject({ model: 'onnx-community/whisper-base', dtype: 'q8', label: 'Whisper base, WASM' });
    });

    test('turbo : WebGPU seulement', () => {
        expect(planForModel('whisper-large-v3-turbo', 'wasm')).toBeNull();
        expect(planForModel('whisper-large-v3-turbo', 'webgpu')?.revision).toMatch(/^[0-9a-f]{40}$/);
    });

    test('automatique : du meilleur au plus léger, jamais le turbo', () => {
        expect(candidatePlans(AUTO_MODEL, 'webgpu').map(p => p.label)).toEqual(['Whisper small, WebGPU', 'Whisper base, WebGPU', 'Whisper tiny, WebGPU']);
        expect(candidatePlans(AUTO_MODEL, 'wasm').map(p => p.label)).toEqual(['Whisper base, WASM', 'Whisper tiny, WASM']);
    });

    test('choix précis : ce modèle seul ; non permis ou absent de l\'appareil : automatique', () => {
        expect(candidatePlans('whisper-large-v3-turbo', 'webgpu').map(p => p.model)).toEqual(['onnx-community/whisper-large-v3-turbo']);
        expect(candidatePlans('whisper-large-v3-turbo', 'wasm')[0]?.model).toBe('onnx-community/whisper-base');
        expect(candidatePlans('whisper-small', 'webgpu', ['whisper-tiny']).map(p => p.model)).toEqual(['onnx-community/whisper-tiny']);
    });

    test('automatique restreint aux modèles permis ; seul le turbo permis en WASM : rien', () => {
        expect(candidatePlans(AUTO_MODEL, 'webgpu', ['whisper-base', 'whisper-large-v3-turbo']).map(p => p.label)).toEqual(['Whisper base, WebGPU']);
        expect(candidatePlans(AUTO_MODEL, 'webgpu', ['whisper-large-v3-turbo']).map(p => p.label)).toEqual(['Whisper large v3 turbo, WebGPU']);
        expect(candidatePlans(AUTO_MODEL, 'wasm', ['whisper-large-v3-turbo'])).toEqual([]);
    });
});

describe('config de l\'org (miroir de synco_api sttConfig.ts)', () => {
    test('absente : local automatique, comme avant', () => {
        const c = normalizeSttConfig(undefined);
        expect(c).toEqual({ defaultProvider: 'local', providers: { local: { enabled: true, modelId: 'auto', uses: { calls: true, voiceNotes: true } } }, allowMemberChoice: true });
    });

    test('aucun moteur activé : le local revient', () => {
        expect(normalizeSttConfig({ providers: { custom: { enabled: false } } }).providers.local?.enabled).toBe(true);
    });

    test('vocaux interdits au cloud par défaut', () => {
        expect(normalizeSttConfig({ providers: { ovhcloud: { enabled: true } } }).providers.ovhcloud?.uses).toEqual({ calls: true, voiceNotes: false });
    });

    test('cloud utilisable : politique, clé, accord et modèle', () => {
        const c = normalizeSttConfig({ providers: { mistral: { enabled: true, modelId: 'v', hasApiKey: true, acceptedCloud: true } } });
        expect(sttUnusable(c, 'mistral', 'calls', true)).toBeNull();
        expect(sttUnusable(c, 'mistral', 'calls', false)).toBe('cloud_policy');
        expect(sttUnusable(normalizeSttConfig({ providers: { mistral: { enabled: true, modelId: 'v', acceptedCloud: true } } }), 'mistral', 'calls', true)).toBe('incomplete');
    });

    test('custom sans adresse : inutilisable', () => {
        const c = normalizeSttConfig({ providers: { custom: { enabled: true, modelId: 'w' } } });
        expect(usableSttProviders(c, 'calls', false)).toEqual([]);
    });
});

describe('choix effectif', () => {
    const cfg = normalizeSttConfig({
        defaultProvider: 'custom',
        providers: {
            local: { enabled: true, modelId: 'auto', models: ['whisper-base', 'whisper-small'] },
            custom: { enabled: true, endpointUrl: 'https://stt.example.org', modelId: 'large', models: ['large', 'medium'] },
            mistral: { enabled: true, modelId: 'voxtral', hasApiKey: true, acceptedCloud: true },
        },
    });

    test('défaut de l\'org sans choix du membre', () => {
        expect(resolveSttTarget(cfg, {}, 'calls', false)).toMatchObject({ provider: 'custom', model: 'large', location: 'org' });
    });

    test('choix du membre gardé s\'il est permis, modèle compris', () => {
        expect(resolveSttTarget(cfg, { provider: 'local', models: { local: 'whisper-small' } }, 'calls', false)).toMatchObject({ provider: 'local', model: 'whisper-small' });
        expect(resolveSttTarget(cfg, { provider: 'local', models: { local: 'whisper-large-v3-turbo' } }, 'calls', false)?.model).toBe('auto');
        expect(resolveSttTarget(cfg, { provider: 'custom', models: { custom: 'medium' } }, 'calls', false)?.model).toBe('medium');
    });

    test('cloud choisi sans la politique : retombe sur le défaut', () => {
        expect(resolveSttTarget(cfg, { provider: 'mistral' }, 'calls', false)?.provider).toBe('custom');
        expect(resolveSttTarget(cfg, { provider: 'mistral' }, 'calls', true)?.provider).toBe('mistral');
        // Vocaux : Mistral n'y est pas permis par défaut.
        expect(resolveSttTarget(cfg, { provider: 'mistral' }, 'voiceNotes', true)?.provider).toBe('custom');
    });

    test('l\'org ne laisse pas choisir : toujours le défaut', () => {
        const locked = { ...cfg, allowMemberChoice: false };
        expect(resolveSttTarget(locked, { provider: 'local', models: { custom: 'medium' } }, 'calls', false)).toMatchObject({ provider: 'custom', model: 'large' });
    });

    test('aucun moteur permis pour l\'usage : null', () => {
        const onlyCloud = normalizeSttConfig({ providers: { mistral: { enabled: true, modelId: 'v', hasApiKey: true, acceptedCloud: true } } });
        expect(resolveSttTarget(onlyCloud, {}, 'voiceNotes', true)).toBeNull();
    });

    test('modèles proposés : « Automatique » puis les permis', () => {
        expect(sttModelsOf(cfg, 'local')).toEqual(['auto', 'whisper-base', 'whisper-small']);
    });

    test('préférences illisibles ignorées', () => {
        expect(parseSttModelPrefs('{"local":"whisper-tiny","inconnu":"x","custom":3}')).toEqual({ local: 'whisper-tiny' });
        expect(parseSttModelPrefs('pas du json')).toEqual({});
    });
});

describe('moteurs distants', () => {
    test('WAV PCM 16 bits mono 16 kHz, en-tête accepté par le relais', () => {
        const wav = encodeWav(new Float32Array([0, 1, -1, 0.5]));
        const dv = new DataView(wav.buffer);
        expect(wav.length).toBe(44 + 8);
        expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
        expect(dv.getUint16(22, true)).toBe(1);
        expect(dv.getUint32(24, true)).toBe(16000);
        expect(dv.getUint16(34, true)).toBe(16);
        expect(dv.getInt16(46, true)).toBe(32767);
        expect(dv.getInt16(48, true)).toBe(-32768);
    });

    test('adresse /v1/audio/transcriptions, que l\'URL finisse par /v1 ou non', () => {
        expect(transcriptionsUrl('https://stt.example.org')).toBe('https://stt.example.org/v1/audio/transcriptions');
        expect(transcriptionsUrl('https://stt.example.org/v1/')).toBe('https://stt.example.org/v1/audio/transcriptions');
    });
});

describe('administration', () => {
    const forms = () => Object.fromEntries(STT_PROVIDER_IDS.map(id => [id, formOf(id, undefined, defaultUses(id))])) as Record<SttProviderId, ReturnType<typeof formOf>>;
    const names = Object.fromEntries(STT_PROVIDER_IDS.map(id => [id, STT_PROVIDERS[id].name])) as Record<SttProviderId, string>;

    test('clé envoyée seulement si collée ; suppression explicite', () => {
        const f = forms();
        f.mistral = { ...f.mistral, enabled: true, modelId: 'v', apiKey: 'sk', acceptedCloud: true };
        expect(sttPayload(f, 'local', true).providers.mistral).toMatchObject({ apiKey: 'sk', acceptedCloud: true, models: ['v'] });
        f.mistral.apiKey = '';
        expect('apiKey' in sttPayload(f, 'local', true).providers.mistral).toBe(false);
        f.mistral.removeKey = true;
        expect(sttPayload(f, 'local', true).providers.mistral).toMatchObject({ apiKey: null });
    });

    test('validation : clé, accord, adresse, modèle, au moins un usage', () => {
        const initial = normalizeSttConfig(undefined);
        const f = forms();
        f.mistral = { ...f.mistral, enabled: true, modelId: 'v' };
        expect(validateSttForms(f, names, initial)).toContain('clé');
        f.mistral.apiKey = 'sk';
        expect(validateSttForms(f, names, initial)).toContain('Acceptez');
        f.mistral.acceptedCloud = true;
        expect(validateSttForms(f, names, initial)).toBeNull();
        f.custom = { ...f.custom, enabled: true, modelId: 'w' };
        expect(validateSttForms(f, names, initial)).toContain('adresse');
        f.custom.endpointUrl = 'https://x';
        f.custom.calls = false; f.custom.voiceNotes = false;
        expect(validateSttForms(f, names, initial)).toContain('ni pour les appels');
    });
});
