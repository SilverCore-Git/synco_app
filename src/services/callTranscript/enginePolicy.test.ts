import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
    capabilityTestAudio, capabilityVerdict, planFor, shouldRecycleWorker,
    WEBGPU_RECYCLE_AFTER_AUDIO_SECONDS, WEBGPU_RECYCLE_AFTER_RUNS,
} from './enginePolicy';

describe('moteur', () => {
    test('WebGPU : whisper-small ; sans WebGPU : whisper-base en WASM', () => {
        expect(planFor('webgpu').model).toBe('onnx-community/whisper-small');
        expect(planFor('wasm')).toMatchObject({ model: 'onnx-community/whisper-base', device: 'wasm', label: 'Whisper base, WASM' });
    });

    test('contournement #1739 : le worker WebGPU est recyclé, jamais le WASM', () => {
        expect(shouldRecycleWorker({ device: 'webgpu', runs: WEBGPU_RECYCLE_AFTER_RUNS - 1, audioSeconds: 10 })).toBe(false);
        expect(shouldRecycleWorker({ device: 'webgpu', runs: WEBGPU_RECYCLE_AFTER_RUNS, audioSeconds: 10 })).toBe(true);
        expect(shouldRecycleWorker({ device: 'webgpu', runs: 1, audioSeconds: WEBGPU_RECYCLE_AFTER_AUDIO_SECONDS })).toBe(true);
        expect(shouldRecycleWorker({ device: 'wasm', runs: 10_000, audioSeconds: 1e6 })).toBe(false);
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
