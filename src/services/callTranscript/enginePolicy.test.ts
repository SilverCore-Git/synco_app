import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
    capabilityTestAudio, capabilityVerdict, planFor, recycleStage,
    WEBGPU_FORCE_SWAP_AFTER_RUNS, WEBGPU_PREPARE_SPARE_AFTER_RUNS,
} from './enginePolicy';

describe('moteur', () => {
    test('WebGPU : whisper-small ; sans WebGPU : whisper-base en WASM', () => {
        expect(planFor('webgpu').model).toBe('onnx-community/whisper-small');
        expect(planFor('wasm')).toMatchObject({ model: 'onnx-community/whisper-base', device: 'wasm', label: 'Whisper base, WASM' });
    });

    test('contournement #1739 : relève WebGPU préparée en arrière-plan, rarement ; jamais en WASM', () => {
        expect(recycleStage({ device: 'webgpu', runs: 6 })).toBe('none'); // l'ancien seuil bloquant
        expect(recycleStage({ device: 'webgpu', runs: WEBGPU_PREPARE_SPARE_AFTER_RUNS - 1 })).toBe('none');
        expect(recycleStage({ device: 'webgpu', runs: WEBGPU_PREPARE_SPARE_AFTER_RUNS })).toBe('prepare');
        expect(recycleStage({ device: 'webgpu', runs: WEBGPU_FORCE_SWAP_AFTER_RUNS })).toBe('wait');
        expect(recycleStage({ device: 'wasm', runs: 1e6 })).toBe('none');
    });

    test('verdict de capacité : brouillons, phrases seules, incapable', () => {
        expect(capabilityVerdict(0.3)).toBe('drafts');
        expect(capabilityVerdict(0.9)).toBe('finals_only');
        expect(capabilityVerdict(2.4)).toBe('unable');
        expect(capabilityVerdict(NaN)).toBe('unable');
    });

    test('audio du test : 10 s à 16 kHz, borné', () => {
        const a = capabilityTestAudio();
        expect(a.length).toBe(160_000);
        expect(Math.max(...a.subarray(0, 1000))).toBeLessThanOrEqual(0.15);
    });
});

describe('modèles épinglés (M7)', () => {
    test('chaque plan désigne un commit (40 hexa), jamais une branche', () => {
        for (const device of ['webgpu', 'wasm'] as const) expect(planFor(device).revision).toMatch(/^[0-9a-f]{40}$/);
    });

    test('le worker transmet la révision au chargement du modèle', () => {
        const src = readFileSync(new URL('../../workers/transcription.worker.ts', import.meta.url), 'utf8');
        expect(src).toContain('revision: plan.revision');
    });
});
