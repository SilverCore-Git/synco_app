/**
 * Contrat commun des moteurs de transcription (TRANSCRIPTION_PROVIDERS_FEATURE.md §4.1).
 *
 * Le pipeline des appels et la transcription des vocaux n'en connaissent que `transcribe(audio, lang)` : une fenêtre
 * mono 16 kHz d'au plus 30 s, rendue en texte brut. Le reste (VAD, consentement, chiffrement) ne dépend pas du moteur.
 */
import type { CapabilityVerdict } from '@/services/callTranscript/enginePolicy';

/** Où part l'audio : resté sur l'appareil, envoyé à un serveur de l'org, ou à un fournisseur cloud. */
export type EngineLocation = 'device' | 'org' | 'cloud';

export interface EngineCapability {
    verdict: CapabilityVerdict;
    /** Secondes de calcul par seconde d'audio (mesurée en local, estimée ailleurs). */
    rtf: number;
    /** Étiquette du moteur retenu (« Whisper small, WebGPU », « Voxtral (Mistral AI, cloud) »). */
    label: string;
}

export interface EngineHooks {
    /** Progression du téléchargement du modèle (0 à 100) ; `null` une fois chargé. Moteurs locaux seulement. */
    onProgress?: (percent: number | null, file?: string) => void;
}

export interface SpeechEngine {
    readonly location: EngineLocation;
    /** Étiquette lisible, connue après `load()`. */
    readonly label: string;
    load(): Promise<void>;
    transcribe(audio: Float32Array, lang: string): Promise<string>;
    /**
     * Le moteur tient-il le temps réel ? En local : test de 10 s, gardé par appareil et par modèle. À distance : le
     * serveur fait le calcul ; « phrases seules » par défaut (§6 : un brouillon retranscrit toute la fenêtre).
     */
    capability(lang: string, force?: boolean): Promise<EngineCapability>;
    dispose(): void;
}

/** Message d'erreur lisible d'un moteur distant (codes levés par `httpEngine.ts` et `relayEngine.ts`). */
export function engineErrorMessage(code: string): string {
    switch (code) {
        case 'stt_unreachable': return 'Le serveur de transcription ne répond pas.';
        case 'stt_rejected': return 'Le serveur de transcription a refusé la demande.';
        case 'stt_quota': return 'Le quota de transcription de votre organisation est atteint pour le moment.';
        case 'stt_not_allowed': return "Ce moteur de transcription n'est pas permis par votre organisation.";
        case 'stt_key_missing': return "Ce fournisseur n'a pas de clé enregistrée.";
        case 'consent_required': return "Votre accord n'est pas enregistré pour cet appel.";
        default: return 'Le moteur de transcription a répondu par une erreur.';
    }
}
