/**
 * Choix du moteur, mesure de capacité et recyclage du worker (§4.3). Pur : testable sans navigateur.
 */

export type EngineDevice = 'webgpu' | 'wasm';

export interface EnginePlan {
    device: EngineDevice;
    /** Dépôt Hugging Face du modèle ONNX. */
    model: string;
    /**
     * Commit du dépôt Hugging Face (40 hexa), jamais une branche : le hub ne peut pas servir d'autres poids que ceux examinés
     * (un dépôt compromis ou réécrit n'atteint pas les appareils). Vérifié en ligne le 2026-12-16 (`/api/models/<dépôt>/revision/main`).
     */
    revision: string;
    dtype: string | Record<string, string>;
    /** Texte du fichier d'informations de l'appel (ex. « Whisper base, WASM »). */
    label: string;
}

export function planFor(device: EngineDevice): EnginePlan {
    if (device === 'webgpu') {
        return {
            device,
            model: 'onnx-community/whisper-small',
            revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
            dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
            label: 'Whisper small, WebGPU',
        };
    }
    // Firefox Linux stable et tout appareil sans WebGPU : modèle plus petit, quantifié en 8 bits.
    return { device, model: 'onnx-community/whisper-base', revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', dtype: 'q8', label: 'Whisper base, WASM' };
}

// --- Contournement de la fuite mémoire GPU de Whisper (transformers.js #1739, encore ouvert le 2026-12-16) ---------------
// L'inférence WebGPU de Whisper garde ~100 à 650 Mo de mémoire GPU par fenêtre de 30 s. Aucune version publiée n'est
// corrigée (reproduit sur 4.3.2). Le seul moyen sûr de rendre cette mémoire est de TERMINER le worker (le navigateur
// libère alors le contexte GPU) puis d'en créer un neuf : les fichiers du modèle viennent du cache du navigateur.
// En WASM (mémoire CPU, bornée par le tas du worker), pas de fuite connue : jamais recyclé.
export const WEBGPU_RECYCLE_AFTER_RUNS = 6;
export const WEBGPU_RECYCLE_AFTER_AUDIO_SECONDS = 120;

export interface EngineStats {
    device: EngineDevice;
    runs: number;
    audioSeconds: number;
}

export function shouldRecycleWorker(s: EngineStats): boolean {
    return s.device === 'webgpu' && (s.runs >= WEBGPU_RECYCLE_AFTER_RUNS || s.audioSeconds >= WEBGPU_RECYCLE_AFTER_AUDIO_SECONDS);
}

// --- Test de capacité -------------------------------------------------------------------------------------------------
export type CapabilityVerdict = 'drafts' | 'finals_only' | 'unable';

export const CAPABILITY_TEST_SECONDS = 10;
const DRAFTS_MAX_RTF = 0.7;
const FINALS_MAX_RTF = 1.2;

/** `rtf` : secondes de calcul par seconde d'audio, mesuré sur 10 s d'audio. */
export function capabilityVerdict(rtf: number): CapabilityVerdict {
    if (!Number.isFinite(rtf) || rtf < 0) return 'unable';
    if (rtf <= DRAFTS_MAX_RTF) return 'drafts';
    return rtf <= FINALS_MAX_RTF ? 'finals_only' : 'unable';
}

export interface StoredCapability {
    model: string;
    device: EngineDevice;
    verdict: CapabilityVerdict;
    rtf: number;
    at: number;
}

const CAP_KEY = 'synco:callTranscriptCapability:v1';
const CAP_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

/** Résultat gardé localement pour CE modèle sur CET appareil ; périmé après 30 jours. */
export function readCapability(plan: EnginePlan, now = Date.now()): StoredCapability | null {
    try {
        const raw = JSON.parse(localStorage.getItem(CAP_KEY) ?? 'null') as StoredCapability | null;
        if (!raw || raw.model !== plan.model || raw.device !== plan.device || now - raw.at > CAP_MAX_AGE_MS) return null;
        if (raw.verdict !== 'drafts' && raw.verdict !== 'finals_only' && raw.verdict !== 'unable') return null;
        return raw;
    } catch {
        return null;
    }
}

export function writeCapability(plan: EnginePlan, rtf: number, now = Date.now()): StoredCapability {
    const cap: StoredCapability = { model: plan.model, device: plan.device, verdict: capabilityVerdict(rtf), rtf, at: now };
    try { localStorage.setItem(CAP_KEY, JSON.stringify(cap)); } catch { /* stockage indisponible : le test se refera */ }
    return cap;
}

/** Audio du test : 10 s de bruit à enveloppe de parole (ce qui compte, c'est le coût de calcul de la fenêtre). */
export function capabilityTestAudio(seconds = CAPABILITY_TEST_SECONDS, rate = 16000): Float32Array {
    const out = new Float32Array(seconds * rate);
    let seed = 12345;
    for (let i = 0; i < out.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const noise = seed / 0xffffffff - 0.5;
        const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * (i / rate));
        out[i] = noise * env * 0.3;
    }
    return out;
}
