/**
 * Bouton « Transcrire » des messages vocaux (spéc synco_messages_vocaux §7) : le destinataire transcrit, à la demande, sur
 * son appareil, avec le Whisper local des appels. Le texte reste dans la mémoire de l'onglet : rien n'est envoyé.
 *
 * Le moteur est chargé à la première demande (le modèle est téléchargé une fois, puis servi par le cache du navigateur)
 * et libéré après IDLE_MS sans transcription, pour ne pas garder un modèle en mémoire GPU.
 */
import { ref } from 'vue';
import { TranscriptionEngine } from '@/services/callTranscript/transcriptionEngine';
import { SAMPLE_RATE, cleanText } from '@/services/callTranscript/pipeline';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { getTranscriptionLang } from '@/assets/utils/voicePrefs';
import { isSilent, splitForWhisper } from './voiceChunks';

const IDLE_MS = 2 * 60 * 1000;

/** Progression du téléchargement du modèle (0 à 100), null hors téléchargement : partagée par tous les lecteurs. */
export const voiceModelProgress = ref<number | null>(null);

let engine: TranscriptionEngine | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let active = 0;

function acquireEngine(): TranscriptionEngine {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    active++;
    engine ??= new TranscriptionEngine({ onProgress: (p) => { voiceModelProgress.value = p; } });
    return engine;
}

function releaseEngine(): void {
    active = Math.max(0, active - 1);
    if (active > 0) return;
    idleTimer = setTimeout(() => {
        engine?.dispose();
        engine = null;
        voiceModelProgress.value = null;
    }, IDLE_MS);
}

const policyCache = new Map<string, Promise<boolean>>();

/** La politique de l'org autorise-t-elle cette personne à transcrire les vocaux ? (gardé par org, relu au rechargement) */
export function voiceTranscriptionAllowed(orgId: string | undefined): Promise<boolean> {
    if (!orgId) return Promise.resolve(false);
    let pending = policyCache.get(orgId);
    if (!pending) {
        pending = fetchMyFeatures(runtimeDeps().api, orgId)
            .then((features) => !!features.find((f) => f.feature === 'voice_note_transcription')?.allowed)
            .catch(() => false);
        policyCache.set(orgId, pending);
    }
    return pending;
}

/** L'audio d'un vocal, en mono à 16 kHz (ce qu'attend Whisper). */
async function decodeTo16k(blob: Blob): Promise<Float32Array> {
    const bytes = await blob.arrayBuffer();
    // Un premier décodage donne la durée ; l'OfflineAudioContext à 16 kHz rééchantillonne et mélange en mono.
    const probe = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    const decoded = await probe.decodeAudioData(bytes.slice(0));
    const length = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
    const ctx = new OfflineAudioContext(1, length, SAMPLE_RATE);
    const source = ctx.createBufferSource();
    source.buffer = decoded;
    source.connect(ctx.destination);
    source.start();
    const rendered = await ctx.startRendering();
    return rendered.getChannelData(0);
}

const transcripts = new Map<string, Promise<string>>();

/** Texte partiel d'une transcription en cours, par fichier (un lecteur remonté reprend l'affichage là où il en est). */
const partials = new Map<string, string>();
const partialListeners = new Map<string, Set<(text: string) => void>>();

/** Suit le texte partiel d'une transcription en cours ; rend la fonction de désabonnement. */
export function onVoiceTranscriptPartial(fileId: string, listener: (text: string) => void): () => void {
    const set = partialListeners.get(fileId) ?? new Set();
    set.add(listener);
    partialListeners.set(fileId, set);
    const current = partials.get(fileId);
    if (current) listener(current);
    return () => { set.delete(listener); };
}

const publishPartial = (fileId: string, text: string) => {
    partials.set(fileId, text);
    partialListeners.get(fileId)?.forEach((l) => l(text));
};

/**
 * Texte d'un vocal. Gardé par fichier pour la durée de l'onglet (un second clic, ou le même vocal affiché deux fois, ne
 * relance rien) ; une erreur n'est pas gardée.
 *
 * - le modèle se charge PENDANT le téléchargement et le décodage de l'audio (au premier usage, son téléchargement domine) ;
 * - les tranches silencieuses sont sautées : le moteur complète chaque tranche à 30 s, et Whisper invente du texte sur le
 *   silence ; ce qu'il invente malgré tout (« Sous-titres réalisés par… ») est retiré par `cleanText` ;
 * - le texte s'affiche tranche par tranche (`onVoiceTranscriptPartial`).
 */
export function transcribeVoiceNote(fileId: string, loadAudio: () => Promise<Blob>): Promise<string> {
    let pending = transcripts.get(fileId);
    if (!pending) {
        pending = (async () => {
            const eng = acquireEngine();
            try {
                const [pcm] = await Promise.all([loadAudio().then(decodeTo16k), eng.load()]);
                const lang = getTranscriptionLang();
                const parts: string[] = [];
                for (const [a, b] of splitForWhisper(pcm, SAMPLE_RATE)) {
                    if (isSilent(pcm, a, b)) continue;
                    const text = cleanText(await eng.transcribe(pcm.subarray(a, b), lang));
                    if (!text) continue;
                    parts.push(text);
                    publishPartial(fileId, parts.join(' '));
                }
                return parts.join(' ');
            } finally {
                partials.delete(fileId);
                partialListeners.delete(fileId);
                releaseEngine();
            }
        })();
        pending.catch(() => transcripts.delete(fileId));
        transcripts.set(fileId, pending);
    }
    return pending;
}

/** Texte déjà obtenu pour ce fichier dans cet onglet, sinon undefined (réaffichage d'un message). */
export async function cachedTranscript(fileId: string): Promise<string | undefined> {
    const pending = transcripts.get(fileId);
    if (!pending) return undefined;
    try { return await pending; } catch { return undefined; }
}
