/**
 * Bouton « Transcrire » des messages vocaux (spéc synco_messages_vocaux §7) : le destinataire transcrit, à la demande,
 * avec le moteur permis pour les vocaux (TRANSCRIPTION_PROVIDERS_FEATURE.md) : par défaut le Whisper local des appels,
 * sinon le serveur de l'org ou, si l'admin l'a permis pour les vocaux, un fournisseur cloud. Le texte reste dans la
 * mémoire de l'onglet.
 *
 * Le moteur est chargé à la première demande (le modèle est téléchargé une fois, puis servi par le cache du navigateur)
 * et libéré après IDLE_MS sans transcription, pour ne pas garder un modèle en mémoire GPU.
 */
import { ref } from 'vue';
import { user } from '@/assets/var';
import { createSpeechEngine, resolveSttTargetFor, useSttPrefs } from '@/services/transcription/engineFactory';
import type { SpeechEngine } from '@/services/transcription/speechEngine';
import type { SttTarget } from '@/services/transcription/sttProviders';
import { SAMPLE_RATE, cleanText } from '@/services/callTranscript/pipeline';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { getTranscriptionLang } from '@/assets/utils/voicePrefs';
import { isSilent, splitForWhisper } from './voiceChunks';

const IDLE_MS = 2 * 60 * 1000;

/** Progression du téléchargement du modèle (0 à 100), null hors téléchargement : partagée par tous les lecteurs. */
export const voiceModelProgress = ref<number | null>(null);

/** Moteur LOCAL partagé par tous les lecteurs (un seul modèle en mémoire), et le choix pour lequel il a été créé. */
let engine: SpeechEngine | null = null;
let engineKey = '';
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let active = 0;

/**
 * Moteur pour un vocal. Local : partagé et libéré après IDLE_MS sans usage. Distant : un moteur par vocal (le relais
 * cloud est rattaché au fichier, que l'API vérifie), libéré à la fin.
 */
function acquireEngine(orgId: string, target: SttTarget, fileId: string): { eng: SpeechEngine; release: () => void } {
    const create = () => createSpeechEngine({
        orgId, userId: user.value?.id ?? '', target, scope: { usage: 'voiceNotes', fileId },
        hooks: { onProgress: (p) => { voiceModelProgress.value = p; } },
    });
    if (target.location !== 'device') {
        const eng = create();
        return { eng, release: () => eng.dispose() };
    }
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    const key = `${orgId}|${target.model}`;
    if (engine && engineKey !== key && active === 0) { engine.dispose(); engine = null; }
    if (!engine) { engine = create(); engineKey = key; }
    active++;
    return { eng: engine, release: releaseEngine };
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

/** Moteur qu'utiliserait cette personne pour les vocaux de cette org (bouton « Transcrire » et son libellé). */
export function voiceEngineTarget(orgId: string | undefined): Promise<SttTarget | null> {
    if (!orgId) return Promise.resolve(null);
    return resolveSttTargetFor(orgId, 'voiceNotes', useSttPrefs(orgId).prefs.value).catch(() => null);
}

const policyCache = new Map<string, Promise<boolean>>();

/** La politique de l'org autorise-t-elle cette personne à transcrire les vocaux ? (gardé par org, relu au rechargement) */
export function voiceTranscriptionAllowed(orgId: string | undefined): Promise<boolean> {
    if (!orgId) return Promise.resolve(false);
    let pending = policyCache.get(orgId);
    if (!pending) {
        // La politique, et au moins un moteur permis pour les vocaux (l'admin peut n'en permettre aucun).
        pending = fetchMyFeatures(runtimeDeps().api, orgId)
            .then(async (features) => !!features.find((f) => f.feature === 'voice_note_transcription')?.allowed && (await voiceEngineTarget(orgId)) !== null)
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
export function transcribeVoiceNote(fileId: string, loadAudio: () => Promise<Blob>, orgId: string): Promise<string> {
    let pending = transcripts.get(fileId);
    if (!pending) {
        pending = (async () => {
            const target = await voiceEngineTarget(orgId);
            if (!target) throw new Error('stt_not_allowed');
            const { eng, release } = acquireEngine(orgId, target, fileId);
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
                release();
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
