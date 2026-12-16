/** Types partagés de la transcription d'appel (CALL_TRANSCRIPTION_FEATURE.md §4). */

export type ConsentState = 'pending' | 'accepted' | 'refused';

/** Transcription active d'un salon, telle que l'API la renvoie (jeton LiveKit, route de démarrage, socket `voc:transcription`). */
export interface ActiveTranscript {
    transcriptId: string;
    startedBy: string;
    /** Instant de démarrage (ms depuis l'époque) : origine de `startMs`/`endMs`. */
    startedAtMs: number;
}

/** Ligne affichée dans l'onglet Direct. */
export interface TranscriptLine {
    /** Clé stable : `<orateur>:<seq>`. */
    key: string;
    speakerUserId: string;
    seq: number;
    text: string;
    lang: string;
    startMs: number;
    endMs: number;
    /** `false` : brouillon (gris, italique) ; remplacé par la phrase définitive de même clé. */
    final: boolean;
    gap?: boolean;
}

/** Statut d'un participant vu par les autres (pastille des tuiles, mentions du panneau). */
export type VoiceStatus = 'transcribed' | 'refused' | 'pending' | 'device_unable';

export interface TranscriptParticipantState {
    userId: string;
    consent: ConsentState;
    deviceUnable: boolean;
}

export function voiceStatusOf(p: TranscriptParticipantState | undefined): VoiceStatus {
    if (!p || p.consent === 'pending') return 'pending';
    if (p.consent === 'refused') return 'refused';
    return p.deviceUnable ? 'device_unable' : 'transcribed';
}

/** Une phrase que l'appareil local vient de produire. */
export interface LocalUtterance {
    kind: 'draft' | 'final';
    seq: number;
    text: string;
    lang: string;
    startMs: number;
    endMs: number;
    /** Moteur de l'appareil (« Whisper base, WASM »), joint aux phrases définitives envoyées à l'API. */
    engine?: string;
}
