/**
 * Contrôleur du moteur Whisper local (§4.3) : choix WebGPU/WASM, worker neuf pour le repli, recyclage contre la fuite
 * GPU #1739, test de capacité. Le modèle n'est téléchargé qu'au premier `load()` (première acceptation), jamais au lancement.
 */
import TranscriptionWorker from '@/workers/transcription.worker.ts?worker';
import type { WorkerIn, WorkerOut } from '@/workers/transcription.worker';
import {
    CAPABILITY_TEST_SECONDS, capabilityTestAudio, planFor, readCapability, shouldRecycleWorker, writeCapability,
    type CapabilityVerdict, type EngineDevice, type EnginePlan,
} from './enginePolicy';

export interface EngineHooks {
    /** Progression du téléchargement du modèle (0 à 100) ; `null` une fois chargé. */
    onProgress?: (percent: number | null, file?: string) => void;
}

export async function hasWebGpu(): Promise<boolean> {
    try {
        const gpu = (navigator as unknown as { gpu?: { requestAdapter: (o?: unknown) => Promise<unknown | null> } }).gpu;
        return !!gpu && !!(await gpu.requestAdapter({ powerPreference: 'high-performance' }));
    } catch {
        return false;
    }
}

export class TranscriptionEngine {
    private worker: Worker | null = null;
    private _plan: EnginePlan | null = null;
    private ready: Promise<void> | null = null;
    private nextId = 1;
    private jobs = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
    private runs = 0;
    private audioSeconds = 0;
    private disposed = false;
    private chain: Promise<unknown> = Promise.resolve();

    private readonly hooks: EngineHooks;

    constructor(hooks: EngineHooks = {}) { this.hooks = hooks; }

    get plan(): EnginePlan | null { return this._plan; }

    /** Charge le modèle : WebGPU si l'adaptateur existe, sinon (ou si la session est refusée) WASM dans un worker NEUF. */
    load(): Promise<EnginePlan> {
        if (!this.ready) {
            this.ready = (async () => {
                const wanted: EngineDevice = (await hasWebGpu()) ? 'webgpu' : 'wasm';
                try {
                    await this.start(planFor(wanted));
                } catch (e) {
                    if (wanted === 'wasm') throw e;
                    // Session WebGPU refusée : le worker est empoisonné, on le jette et on repart en WASM.
                    await this.start(planFor('wasm'));
                }
            })();
            this.ready.catch(() => { this.ready = null; });
        }
        return this.ready.then(() => this._plan!);
    }

    private start(plan: EnginePlan): Promise<void> {
        this.killWorker();
        const w = new TranscriptionWorker() as Worker;
        this.worker = w;
        this._plan = plan;
        this.runs = 0;
        this.audioSeconds = 0;
        // Progression du téléchargement : `progress` est PAR FICHIER (config, tokenizer, encodeur, décodeur… chargés en
        // parallèle) — l'afficher telle quelle faisait sauter la barre d'un fichier à l'autre (50 → 70 → 50…). On suit
        // `progress_total` (octets de tous les fichiers, tailles connues d'avance par pipeline()), sans jamais reculer.
        let shown = -1;
        let sawTotal = false;
        const report = (pct: number, file?: string) => {
            const p = Math.max(shown, Math.min(100, Math.floor(pct)));
            if (p === shown) return;
            shown = p;
            this.hooks.onProgress?.(p, file);
        };
        return new Promise<void>((resolve, reject) => {
            w.onmessage = (e: MessageEvent<WorkerOut>) => {
                const m = e.data;
                if (m.type === 'progress') {
                    if (typeof m.progress !== 'number') return;
                    if (m.status === 'progress_total') { sawTotal = true; report(m.progress); }
                    else if (m.status === 'progress' && !sawTotal) report(m.progress, m.file); // repli : bibliothèque sans agrégat
                } else if (m.type === 'loaded') {
                    this.hooks.onProgress?.(null);
                    w.onmessage = (ev: MessageEvent<WorkerOut>) => this.onRun(ev.data);
                    resolve();
                } else if (m.type === 'load_error') {
                    this.killWorker();
                    reject(new Error(m.error));
                }
            };
            w.onerror = (ev) => { this.killWorker(); reject(new Error(ev.message || 'worker_error')); };
            w.postMessage({ type: 'load', plan } satisfies WorkerIn);
        });
    }

    private onRun(m: WorkerOut): void {
        if (m.type === 'result') { this.jobs.get(m.id)?.resolve(m.text); this.jobs.delete(m.id); }
        else if (m.type === 'run_error') { this.jobs.get(m.id)?.reject(new Error(m.error)); this.jobs.delete(m.id); }
    }

    private killWorker(): void {
        this.worker?.terminate();
        this.worker = null;
        for (const j of this.jobs.values()) j.reject(new Error('worker_stopped'));
        this.jobs.clear();
    }

    /** Un calcul à la fois ; le worker WebGPU est recyclé entre deux calculs quand la politique l'exige (#1739). */
    transcribe(audio: Float32Array, lang: string): Promise<string> {
        const run = this.chain.then(async () => {
            if (this.disposed) throw new Error('engine_disposed');
            await this.load();
            if (this._plan && shouldRecycleWorker({ device: this._plan.device, runs: this.runs, audioSeconds: this.audioSeconds })) {
                await this.start(this._plan);
            }
            const w = this.worker;
            if (!w) throw new Error('engine_disposed');
            const id = this.nextId++;
            const text = await new Promise<string>((resolve, reject) => {
                this.jobs.set(id, { resolve, reject });
                // Copie : le tampon d'origine reste utilisable (brouillons successifs sur la même fenêtre).
                const copy = audio.slice();
                w.postMessage({ type: 'transcribe', id, audio: copy, lang } satisfies WorkerIn, [copy.buffer]);
            });
            this.runs++;
            this.audioSeconds += audio.length / 16000;
            return text;
        });
        this.chain = run.catch(() => undefined);
        return run;
    }

    /** Test de capacité (10 s d'audio), gardé par appareil et par modèle. `force` ignore le résultat enregistré. */
    async capability(lang: string, force = false): Promise<{ verdict: CapabilityVerdict; rtf: number; plan: EnginePlan }> {
        const plan = await this.load();
        const stored = force ? null : readCapability(plan);
        if (stored) return { verdict: stored.verdict, rtf: stored.rtf, plan };
        const t0 = performance.now();
        await this.transcribe(capabilityTestAudio(), lang);
        const rtf = (performance.now() - t0) / 1000 / CAPABILITY_TEST_SECONDS;
        const cap = writeCapability(plan, rtf);
        return { verdict: cap.verdict, rtf, plan };
    }

    dispose(): void {
        this.disposed = true;
        this.killWorker();
        this.ready = null;
    }
}
