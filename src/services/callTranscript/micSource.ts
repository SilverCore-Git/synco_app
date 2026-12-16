/**
 * Micro local → VAD Silero (@ricky0123/vad-web) → pipeline (§4.3). La VAD est chargée à la demande : jamais au lancement.
 * Le micro est lu en clair SUR l'appareil (piste du `localParticipant`, avec l'annulation d'écho du navigateur) ;
 * micro coupé = silence = rien à transcrire.
 */
import { vadAssetsPath } from './speechAssets';
import type { VoicePipeline } from './pipeline';

export interface MicSource { stop(): Promise<void> }

export async function startMicSource(track: MediaStreamTrack, pipeline: VoicePipeline): Promise<MicSource> {
    const { MicVAD } = await import('@ricky0123/vad-web');
    // La VAD arrête ses pistes à la fin : on lui donne des clones, la piste publiée dans l'appel reste intacte.
    const clone = () => new MediaStream([track.clone()]);
    const base = vadAssetsPath();
    const vad = await MicVAD.new({
        model: 'v5',
        baseAssetPath: base,
        onnxWASMBasePath: base,
        getStream: async () => clone(),
        pauseStream: async () => {},
        resumeStream: async () => clone(),
        // Silence qui clôt une phrase : 600 ms (au lieu de 800) avancent d'autant la phrase définitive, sans couper aux respirations.
        redemptionMs: 600,
        positiveSpeechThreshold: 0.5,
        negativeSpeechThreshold: 0.35,
        onSpeechStart: () => pipeline.onSpeechStart(),
        onFrameProcessed: (p, frame) => pipeline.onFrame(frame, p.isSpeech),
        onSpeechEnd: (audio) => pipeline.onSpeechEnd(audio),
        startOnLoad: true,
    });
    return {
        async stop() {
            try { await vad.destroy(); } catch { /* déjà arrêtée */ }
            pipeline.stop();
        },
    };
}
