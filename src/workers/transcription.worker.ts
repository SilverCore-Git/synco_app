/**
 * Worker de transcription des appels (CALL_TRANSCRIPTION_FEATURE.md §4.3) : Whisper local via transformers.js 4.x.
 *
 * Un worker = une session de calcul. Le contrôleur (transcriptionEngine.ts) le TERMINE et en crée un neuf :
 *   - quand une session WebGPU est refusée (elle empoisonne le worker) : repli WASM dans un worker neuf ;
 *   - périodiquement en WebGPU, pour rendre la mémoire GPU que Whisper garde (transformers.js #1739).
 * Aucun audio ne quitte l'appareil : le modèle est téléchargé, l'audio reste ici.
 */
import { pipeline, env } from '@huggingface/transformers';
import { selfHostOnnxRuntime } from '@/services/callTranscript/speechAssets';
import type { EnginePlan } from '@/services/callTranscript/enginePolicy';

env.allowLocalModels = false;
env.useBrowserCache = true;
selfHostOnnxRuntime(env as never);

export type WorkerIn =
    | { type: 'load'; plan: EnginePlan }
    | { type: 'transcribe'; id: number; audio: Float32Array; lang: string };

export type WorkerOut =
    | { type: 'progress'; status: string; progress?: number; file?: string }
    | { type: 'loaded' }
    | { type: 'load_error'; error: string }
    | { type: 'result'; id: number; text: string }
    | { type: 'run_error'; id: number; error: string };

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

let asr: ((audio: Float32Array, opts: Record<string, unknown>) => Promise<unknown>) | null = null;

async function load(plan: EnginePlan): Promise<void> {
    if (plan.device === 'webgpu') {
        const gpu = (navigator as unknown as { gpu?: { requestAdapter: (o?: unknown) => Promise<unknown | null> } }).gpu;
        const adapter = gpu ? await gpu.requestAdapter({ powerPreference: 'high-performance' }) : null;
        if (!adapter) throw new Error('webgpu_unavailable');
    }
    asr = await pipeline('automatic-speech-recognition', plan.model, {
        device: plan.device,
        revision: plan.revision, // commit épinglé (enginePolicy.ts), jamais « main »
        dtype: plan.dtype as never,
        progress_callback: (p: { status?: string; progress?: number; file?: string }) => {
            post({ type: 'progress', status: String(p.status ?? ''), progress: typeof p.progress === 'number' ? p.progress : undefined, file: p.file });
        },
    }) as unknown as typeof asr;
}

self.addEventListener('message', async (event: MessageEvent<WorkerIn>) => {
    const m = event.data;
    if (m.type === 'load') {
        try {
            await load(m.plan);
            post({ type: 'loaded' });
        } catch (e) {
            post({ type: 'load_error', error: e instanceof Error ? e.message : String(e) });
        }
        return;
    }
    if (m.type === 'transcribe') {
        try {
            if (!asr) throw new Error('not_loaded');
            // Pas d'horodatage par mot ni de découpage interne : la fenêtre fait au plus 30 s (la VAD et le pipeline y veillent),
            // et les horodatages par mot sont le chemin le plus touché par la fuite #1739.
            const out = await asr(m.audio, { language: m.lang, task: 'transcribe', return_timestamps: false });
            const first = Array.isArray(out) ? out[0] : out;
            post({ type: 'result', id: m.id, text: String((first as { text?: string } | undefined)?.text ?? '') });
        } catch (e) {
            post({ type: 'run_error', id: m.id, error: e instanceof Error ? e.message : String(e) });
        }
    }
});
