/**
 * Contrôleur du moteur Whisper local (§4.3) : choix WebGPU/WASM, worker neuf pour le repli, relève en arrière-plan contre
 * la fuite GPU #1739, test de capacité. Le modèle n'est téléchargé qu'au premier `load()` (première acceptation), jamais au lancement.
 *
 * Le modèle vient du choix de la personne, borné par ceux que l'org permet (TRANSCRIPTION_PROVIDERS_FEATURE.md §3.1) :
 * un modèle précis, ou « Automatique », qui descend au modèle plus léger tant que l'appareil est jugé incapable.
 */
import TranscriptionWorker from '@/workers/transcription.worker.ts?worker';
import type { WorkerIn, WorkerOut } from '@/workers/transcription.worker';
import {
    CAPABILITY_TEST_SECONDS, capabilityTestAudio, readCapability, recycleStage, writeCapability,
    type CapabilityVerdict, type EngineDevice, type EnginePlan,
} from './enginePolicy';
import { AUTO_MODEL, candidatePlans, type LocalModelChoice, type LocalSttModelId } from '@/services/transcription/localModels';
import type { EngineCapability, EngineHooks, SpeechEngine } from '@/services/transcription/speechEngine';

export type { EngineHooks };

export interface LocalModelSelection {
    model: LocalModelChoice;
    /** Modèles que l'org permet ; absent = tous. */
    allowed?: readonly LocalSttModelId[];
}

export async function hasWebGpu(): Promise<boolean> {
    try {
        const gpu = (navigator as unknown as { gpu?: { requestAdapter: (o?: unknown) => Promise<unknown | null> } }).gpu;
        return !!gpu && !!(await gpu.requestAdapter({ powerPreference: 'high-performance' }));
    } catch {
        return false;
    }
}

/** Identifiant du calcul d'échauffement (les vrais calculs commencent à 1). */
const WARMUP_ID = 0;

export class TranscriptionEngine implements SpeechEngine {
    readonly location = 'device' as const;
    private worker: Worker | null = null;
    private _plan: EnginePlan | null = null;
    private ready: Promise<void> | null = null;
    private nextId = 1;
    private jobs = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
    private runs = 0;
    /** Worker de relève (#1739) en cours de chargement, et le même une fois prêt. */
    private spare: Promise<Worker> | null = null;
    private spareReady: Worker | null = null;
    private disposed = false;
    private chain: Promise<unknown> = Promise.resolve();

    private readonly hooks: EngineHooks;
    private readonly selection: LocalModelSelection;
    /** Plans à essayer pour l'appareil retenu (« Automatique » : du meilleur au plus léger) et rang du plan courant. */
    private candidates: EnginePlan[] = [];
    private rank = 0;

    constructor(hooks: EngineHooks = {}, selection: LocalModelSelection = { model: AUTO_MODEL }) {
        this.hooks = hooks;
        this.selection = selection;
    }

    get plan(): EnginePlan | null { return this._plan; }
    get label(): string { return this._plan?.label ?? ''; }

    private plansFor(device: EngineDevice): EnginePlan[] {
        return candidatePlans(this.selection.model, device, this.selection.allowed);
    }

    /** Charge le modèle : WebGPU si l'adaptateur existe, sinon (ou si la session est refusée) WASM dans un worker NEUF. */
    load(): Promise<void> {
        return this.loadPlan().then(() => undefined);
    }

    private loadPlan(): Promise<EnginePlan> {
        if (!this.ready) {
            this.ready = (async () => {
                const gpu = (await hasWebGpu()) && this.plansFor('webgpu').length > 0;
                this.candidates = this.plansFor(gpu ? 'webgpu' : 'wasm');
                this.rank = 0;
                if (!this.candidates.length) throw new Error('no_local_model');
                try {
                    await this.start(this.candidates[0]!);
                } catch (e) {
                    if (!gpu) throw e;
                    // Session WebGPU refusée : le worker est empoisonné, on le jette et on repart en WASM.
                    this.candidates = this.plansFor('wasm');
                    if (!this.candidates.length) throw e;
                    await this.start(this.candidates[0]!);
                }
            })();
            this.ready.catch(() => { this.ready = null; });
        }
        return this.ready.then(() => this._plan!);
    }

    /** Premier chargement : la progression est montrée (téléchargement du modèle). */
    private async start(plan: EnginePlan): Promise<void> {
        this.dropSpare();
        this.killWorker();
        this._plan = plan;
        this.worker = await this.spawn(plan, true);
        this.runs = 0;
    }

    /**
     * Un worker neuf, modèle chargé. `report` : progression transmise à l'interface (premier chargement seulement ; une
     * relève se fait en silence, l'utilisateur n'a pas à voir « Préparation » réapparaître).
     */
    private spawn(plan: EnginePlan, report: boolean): Promise<Worker> {
        const w = new TranscriptionWorker() as Worker;
        // Progression du téléchargement : `progress` est PAR FICHIER (config, tokenizer, encodeur, décodeur… chargés en
        // parallèle) — l'afficher telle quelle faisait sauter la barre d'un fichier à l'autre (50 → 70 → 50…). On suit
        // `progress_total` (octets de tous les fichiers, tailles connues d'avance par pipeline()), sans jamais reculer.
        let shown = -1;
        let sawTotal = false;
        const progress = (pct: number, file?: string) => {
            if (!report) return;
            const p = Math.max(shown, Math.min(100, Math.floor(pct)));
            if (p === shown) return;
            shown = p;
            this.hooks.onProgress?.(p, file);
        };
        return new Promise<Worker>((resolve, reject) => {
            w.onmessage = (e: MessageEvent<WorkerOut>) => {
                const m = e.data;
                if (m.type === 'progress') {
                    if (typeof m.progress !== 'number') return;
                    if (m.status === 'progress_total') { sawTotal = true; progress(m.progress); }
                    else if (m.status === 'progress' && !sawTotal) progress(m.progress, m.file); // repli : bibliothèque sans agrégat
                } else if (m.type === 'loaded') {
                    if (report) this.hooks.onProgress?.(null);
                    // Échauffement : le premier calcul d'un worker neuf compile les shaders WebGPU (plusieurs secondes,
                    // plus de 10 sur un GPU modeste). On le fait ici, sur 1 s de silence, pour que la première vraie phrase
                    // (et le test de capacité) ne le paie pas. Le résultat est ignoré ; un échec n'empêche rien.
                    const warm = new Float32Array(16000);
                    w.onmessage = (ev: MessageEvent<WorkerOut>) => {
                        const r = ev.data;
                        if ((r.type === 'result' || r.type === 'run_error') && r.id === WARMUP_ID) {
                            w.onmessage = (ev2: MessageEvent<WorkerOut>) => this.onRun(ev2.data);
                            resolve(w);
                        }
                    };
                    w.postMessage({ type: 'transcribe', id: WARMUP_ID, audio: warm, lang: 'en' } satisfies WorkerIn, [warm.buffer]);
                } else if (m.type === 'load_error') {
                    w.terminate();
                    reject(new Error(m.error));
                }
            };
            w.onerror = (ev) => { w.terminate(); reject(new Error(ev.message || 'worker_error')); };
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

    private dropSpare(): void {
        const pending = this.spare;
        this.spare = null;
        this.spareReady = null;
        void pending?.then(w => w.terminate(), () => {});
    }

    /**
     * Relève du worker WebGPU (#1739), entre deux calculs : préparée en arrière-plan, elle remplace l'ancien dès qu'elle
     * est prête ; on ne l'attend que passé la limite haute.
     */
    private async maybeSwap(): Promise<void> {
        const plan = this._plan;
        if (!plan) return;
        const stage = recycleStage({ device: plan.device, runs: this.runs });
        if (stage === 'none' && !this.spareReady) return;
        if (!this.spare && stage !== 'none') {
            const p = this.spawn(plan, false);
            this.spare = p;
            p.then(w => { if (this.spare === p) this.spareReady = w; else w.terminate(); }, () => { if (this.spare === p) this.spare = null; });
        }
        let next = this.spareReady;
        if (!next && stage === 'wait' && this.spare) next = await this.spare.catch(() => null);
        if (!next || this.disposed) return;
        // Entre deux calculs (chaîne sérialisée) : aucun travail en cours sur l'ancien worker.
        this.killWorker();
        this.worker = next;
        this.spare = null;
        this.spareReady = null;
        this.runs = 0;
    }

    /** Un calcul à la fois ; la relève du worker WebGPU se fait entre deux calculs, sans les retarder (#1739). */
    transcribe(audio: Float32Array, lang: string): Promise<string> {
        const run = this.chain.then(async () => {
            if (this.disposed) throw new Error('engine_disposed');
            await this.loadPlan();
            await this.maybeSwap();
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
            return text;
        });
        this.chain = run.catch(() => undefined);
        return run;
    }

    /** Test de capacité (10 s d'audio) du plan courant, gardé par appareil et par modèle. */
    private async measure(plan: EnginePlan, lang: string, force: boolean): Promise<{ verdict: CapabilityVerdict; rtf: number }> {
        const stored = force ? null : readCapability(plan);
        if (stored) return { verdict: stored.verdict, rtf: stored.rtf };
        const t0 = performance.now();
        await this.transcribe(capabilityTestAudio(), lang);
        const rtf = (performance.now() - t0) / 1000 / CAPABILITY_TEST_SECONDS;
        return { verdict: writeCapability(plan, rtf).verdict, rtf };
    }

    /**
     * Test de capacité. « Automatique » : tant que l'appareil est jugé incapable, on passe au modèle plus léger suivant
     * (worker neuf). `force` ignore les résultats enregistrés.
     */
    async capability(lang: string, force = false): Promise<EngineCapability & { plan: EnginePlan }> {
        let plan = await this.loadPlan();
        for (;;) {
            const m = await this.measure(plan, lang, force);
            const next = this.candidates[this.rank + 1];
            if (m.verdict !== 'unable' || !next || this.disposed) return { ...m, label: plan.label, plan };
            this.rank++;
            await this.chain; // aucun calcul en cours sur l'ancien worker
            await this.start(next);
            plan = next;
        }
    }

    dispose(): void {
        this.disposed = true;
        this.dropSpare();
        this.killWorker();
        this.ready = null;
    }
}
