/**
 * Catalogue des modèles de transcription locaux (TRANSCRIPTION_PROVIDERS_FEATURE.md §3.1). Pur : testable sans navigateur.
 *
 * Catalogue FERMÉ : chaque modèle est épinglé sur un commit du hub (40 hexa), jamais une branche, pour que les appareils
 * ne puissent recevoir que des poids examinés. Commits et tailles relevés le 2026-12-24 (`/api/models/<dépôt>/revision/main`
 * et `/tree/<commit>/onnx`).
 */
import type { EngineDevice, EnginePlan } from '@/services/callTranscript/enginePolicy';

export const LOCAL_STT_MODEL_IDS = ['whisper-tiny', 'whisper-base', 'whisper-small', 'whisper-large-v3-turbo'] as const;
export type LocalSttModelId = (typeof LOCAL_STT_MODEL_IDS)[number];
/** Choix « Automatique » : le meilleur modèle que l'appareil tient (profil puis test de capacité). */
export const AUTO_MODEL = 'auto';
export type LocalModelChoice = LocalSttModelId | typeof AUTO_MODEL;

export const isLocalSttModelId = (v: unknown): v is LocalSttModelId =>
    typeof v === 'string' && (LOCAL_STT_MODEL_IDS as readonly string[]).includes(v);
export const isLocalModelChoice = (v: unknown): v is LocalModelChoice => v === AUTO_MODEL || isLocalSttModelId(v);

interface Variant {
    dtype: EnginePlan['dtype'];
    /** Octets à télécharger (encodeur + décodeur), pour l'affichage. */
    bytes: number;
}

export interface LocalSttModel {
    id: LocalSttModelId;
    name: string;
    repo: string;
    revision: string;
    desc: string;
    /** Variantes par appareil ; absente = modèle trop lourd pour cet appareil. */
    variants: Partial<Record<EngineDevice, Variant>>;
}

const MB = 1_000_000;
/** En WebGPU : encodeur en pleine précision (qualité), décodeur quantifié en 4 bits (le plus sollicité). */
const GPU_MIXED = { encoder_model: 'fp32', decoder_model_merged: 'q4' } as const;

export const LOCAL_STT_MODELS: Record<LocalSttModelId, LocalSttModel> = {
    'whisper-tiny': {
        id: 'whisper-tiny', name: 'Whisper tiny', repo: 'onnx-community/whisper-tiny',
        revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7',
        desc: 'Très léger et rapide, qualité modeste. Pour les appareils peu puissants.',
        variants: { webgpu: { dtype: GPU_MIXED, bytes: 120 * MB }, wasm: { dtype: 'q8', bytes: 41 * MB } },
    },
    'whisper-base': {
        id: 'whisper-base', name: 'Whisper base', repo: 'onnx-community/whisper-base',
        revision: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c',
        desc: 'Bon compromis sans carte graphique.',
        variants: { webgpu: { dtype: GPU_MIXED, bytes: 206 * MB }, wasm: { dtype: 'q8', bytes: 77 * MB } },
    },
    'whisper-small': {
        id: 'whisper-small', name: 'Whisper small', repo: 'onnx-community/whisper-small',
        revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732',
        desc: 'Bonne qualité avec une carte graphique.',
        variants: { webgpu: { dtype: GPU_MIXED, bytes: 586 * MB }, wasm: { dtype: 'q8', bytes: 249 * MB } },
    },
    'whisper-large-v3-turbo': {
        id: 'whisper-large-v3-turbo', name: 'Whisper large v3 turbo', repo: 'onnx-community/whisper-large-v3-turbo',
        revision: '360ebcde2559d60bb474678be3c1de9ef347d01a',
        desc: 'Meilleure qualité, gros téléchargement. Carte graphique récente nécessaire.',
        // Encodeur en 4 bits : en pleine précision il pèse 2,9 Go. Trop lent sans carte graphique : WebGPU seulement.
        variants: { webgpu: { dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' }, bytes: 759 * MB } },
    },
};

const DEVICE_LABEL: Record<EngineDevice, string> = { webgpu: 'WebGPU', wasm: 'WASM' };

/** Plan de chargement de ce modèle sur cet appareil ; `null` si le modèle n'y est pas proposé. */
export function planForModel(id: LocalSttModelId, device: EngineDevice): EnginePlan | null {
    const m = LOCAL_STT_MODELS[id];
    const v = m.variants[device];
    if (!v) return null;
    return { device, model: m.repo, revision: m.revision, dtype: v.dtype, label: `${m.name}, ${DEVICE_LABEL[device]}` };
}

/**
 * Ordre d'essai du choix « Automatique », du meilleur au plus léger. Le turbo n'en fait pas partie : 760 Mo ne se
 * téléchargent pas sans que la personne l'ait choisi. En WebGPU on commence par `small` (le défaut historique).
 */
const AUTO_ORDER: Record<EngineDevice, readonly LocalSttModelId[]> = {
    webgpu: ['whisper-small', 'whisper-base', 'whisper-tiny'],
    wasm: ['whisper-base', 'whisper-tiny'],
};

/**
 * Plans à essayer, dans l'ordre, pour ce choix sur cet appareil, restreints aux modèles permis par l'org (`allowed`,
 * absent = tous). Le premier dont le test de capacité n'est pas « incapable » est retenu.
 *
 * - choix précis : ce modèle seul ; s'il n'existe pas pour l'appareil ou n'est plus permis, on retombe sur « Automatique ».
 * - « Automatique » : `AUTO_ORDER`, puis, si l'org n'y permet rien, les modèles permis du plus léger au plus lourd.
 */
export function candidatePlans(choice: LocalModelChoice, device: EngineDevice, allowed?: readonly LocalSttModelId[]): EnginePlan[] {
    const ok = (id: LocalSttModelId) => !allowed || allowed.includes(id);
    if (choice !== AUTO_MODEL && ok(choice)) {
        const plan = planForModel(choice, device);
        if (plan) return [plan];
    }
    let ids = AUTO_ORDER[device].filter(ok);
    if (!ids.length) ids = LOCAL_STT_MODEL_IDS.filter(ok);
    return ids.map(id => planForModel(id, device)).filter((p): p is EnginePlan => p !== null);
}

/** Taille à télécharger pour ce modèle sur cet appareil, ou `null`. */
export const downloadBytes = (id: LocalSttModelId, device: EngineDevice): number | null =>
    LOCAL_STT_MODELS[id].variants[device]?.bytes ?? null;
