/**
 * Format des messages vocaux (spéc : .claude/specs/synco_messages_vocaux.md).
 *
 * Un vocal est une pièce jointe ordinaire, chiffrée de bout en bout. Ce qui en fait un vocal (durée, onde, taille réelle de
 * l'audio) vit dans le manifeste chiffré du fichier (`FileManifest.voice`), jamais dans ce que voit le serveur : il ne
 * reçoit qu'un fichier `application/octet-stream` au nom aléatoire, dont la taille est arrondie à un palier.
 *
 * Module pur : pas de DOM, pas de réseau.
 */

/** Durée maximale d'un enregistrement. */
export const VOICE_MAX_DURATION_MS = 15 * 60 * 1000;

/** Nombre de barres de l'onde gardée dans le manifeste. */
export const VOICE_PEAK_COUNT = 64;

/**
 * Texte chiffré d'un message vocal. Les notifications dans l'app et les aperçus de conversation l'affichent tel quel ; une
 * version de Synco qui ne connaît pas les vocaux le montre avec la pièce jointe. Le lecteur le masque.
 */
export const VOICE_MESSAGE_TEXT = '🎤 Message vocal';

/** Type déclaré au serveur : celui de n'importe quel fichier au format inconnu. */
export const VOICE_DECLARED_MIME = 'application/octet-stream';

/** Premier palier de bourrage : en dessous, tous les vocaux ont la même taille. */
const PAD_FLOOR = 32 * 1024;

export interface VoiceMeta {
    /** Durée réelle, en millisecondes. */
    durationMs: number;
    /** VOICE_PEAK_COUNT valeurs de 0 à 255. */
    peaks: number[];
    /** Taille réelle de l'audio, avant le bourrage. */
    audioBytes: number;
}

/** `voice` d'un manifeste déchiffré, ou null s'il est absent ou mal formé (l'expéditeur peut écrire n'importe quoi). */
export function parseVoiceMeta(value: unknown): VoiceMeta | null {
    if (!value || typeof value !== 'object') return null;
    const v = value as Record<string, unknown>;
    const { durationMs, audioBytes, peaks } = v;
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0 || durationMs > VOICE_MAX_DURATION_MS + 5000) return null;
    if (typeof audioBytes !== 'number' || !Number.isSafeInteger(audioBytes) || audioBytes <= 0) return null;
    if (!Array.isArray(peaks) || peaks.length === 0 || peaks.length > 256) return null;
    if (!peaks.every((p) => typeof p === 'number' && Number.isFinite(p))) return null;
    return {
        durationMs: Math.round(durationMs),
        audioBytes,
        peaks: (peaks as number[]).map((p) => Math.max(0, Math.min(255, Math.round(p)))),
    };
}

/**
 * Taille après bourrage : la puissance de 2 supérieure ou égale, au moins PAD_FLOOR. Le serveur ne lit alors qu'un ordre de
 * grandeur de la durée (32 Ko ≈ 8 s, 4 Mo ≈ 15 min à 32 kb/s).
 */
export function paddedSize(bytes: number): number {
    let size = PAD_FLOOR;
    while (size < bytes) size *= 2;
    return size;
}

/** L'audio suivi de zéros jusqu'au palier. Les lecteurs WebM et Ogg ignorent ces zéros en fin de fichier. */
export function padAudio(audio: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(paddedSize(audio.byteLength));
    out.set(audio);
    return out;
}

/** Ramène une suite de niveaux (0 à 1) à `count` barres de 0 à 255, normalisées sur le plus fort. */
export function downsamplePeaks(levels: ArrayLike<number>, count = VOICE_PEAK_COUNT): number[] {
    const out = new Array<number>(count).fill(0);
    if (levels.length === 0) return out;
    for (let i = 0; i < count; i++) {
        const start = Math.floor((i * levels.length) / count);
        const end = Math.max(start + 1, Math.floor(((i + 1) * levels.length) / count));
        let max = 0;
        for (let j = start; j < end && j < levels.length; j++) max = Math.max(max, levels[j]!);
        out[i] = max;
    }
    const top = Math.max(...out);
    return out.map((v) => (top > 0 ? Math.round((v / top) * 255) : 0));
}

/** Nom envoyé au serveur : aléatoire et sans extension, pour qu'aucun nom fixe ne trahisse un vocal. */
export function randomVoiceFileName(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** « 0:42 », « 12:05 ». */
export function formatVoiceDuration(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** Vrai si un message est un vocal à afficher comme tel : le texte réservé et une seule pièce jointe. */
export function looksLikeVoiceMessage(content: string | null | undefined, fileCount: number): boolean {
    return content === VOICE_MESSAGE_TEXT && fileCount === 1;
}

const OPUS_CANDIDATES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus'];

/** Premier type Opus que MediaRecorder sait écrire, sinon MP4 si `allowMp4`, sinon null. */
export function pickRecorderMime(isTypeSupported: (type: string) => boolean, allowMp4 = false): string | null {
    for (const type of OPUS_CANDIDATES) if (safe(isTypeSupported, type)) return type;
    if (allowMp4 && safe(isTypeSupported, 'audio/mp4')) return 'audio/mp4';
    return null;
}

function safe(fn: (t: string) => boolean, type: string): boolean {
    try { return fn(type); } catch { return false; }
}
