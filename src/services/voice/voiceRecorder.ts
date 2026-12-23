/**
 * Enregistrement d'un message vocal (spéc §3) : Opus mono à 32 kb/s, jusqu'à VOICE_MAX_DURATION_MS.
 *
 * Deux moteurs, choisis une fois par `detectVoiceEngine()` :
 * - `MediaRecorder` en WebM/Opus ou Ogg/Opus (Firefox, Chrome, Safari ≥ 18.4, Android) ;
 * - WebCodecs : le micro passe par un AudioWorklet, `AudioEncoder` produit des paquets Opus et `OggOpusWriter` les
 *   emballe. C'est le repli de WebKitGTK (Tauri sous Linux), dont le `MediaRecorder` dépend des plugins GStreamer.
 * En dernier recours, `MediaRecorder` en MP4 (anciens iOS) : lisible presque partout, mais pas toujours sous WebKitGTK.
 *
 * L'onde est mesurée pendant l'enregistrement (AnalyserNode, une mesure toutes les 50 ms) ; la durée vient de l'horloge
 * de l'enregistrement, pauses exclues : le WebM de MediaRecorder n'en porte pas dans son en-tête.
 */
import pcmCaptureWorkletUrl from './pcmCapture.worklet.js?url';
import { OggOpusWriter } from './oggOpusWriter';
import { VOICE_MAX_DURATION_MS, downsamplePeaks, pickRecorderMime } from './voiceFormat';

export { pickRecorderMime };

export type VoiceEngineKind = 'media-recorder' | 'webcodecs';

export interface VoiceEngine {
    kind: VoiceEngineKind;
    /** Type du fichier produit, sans paramètre de codec. */
    mime: string;
    /** Type demandé à MediaRecorder (avec codec), pour le moteur `media-recorder`. */
    recorderMime?: string;
}

export interface RecordedVoice {
    blob: Blob;
    mime: string;
    durationMs: number;
    peaks: number[];
}

export type VoiceRecorderErrorCode = 'unsupported' | 'permission' | 'no-device' | 'failed';

export class VoiceRecorderError extends Error {
    readonly code: VoiceRecorderErrorCode;

    constructor(code: VoiceRecorderErrorCode, message: string) {
        super(message);
        this.code = code;
        this.name = 'VoiceRecorderError';
    }
}

const BITRATE = 32000;
const LEVEL_INTERVAL_MS = 50;
const bareMime = (type: string) => type.split(';')[0]!.trim();

let detected: Promise<VoiceEngine | null> | null = null;

/** Moteur utilisable sur cet appareil (résultat gardé), ou null : le micro du composer est alors masqué. */
export function detectVoiceEngine(): Promise<VoiceEngine | null> {
    detected ??= (async () => {
        if (!navigator.mediaDevices?.getUserMedia) return null;
        const hasRecorder = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';
        const opus = hasRecorder ? pickRecorderMime((t) => MediaRecorder.isTypeSupported(t)) : null;
        if (opus) return { kind: 'media-recorder', mime: bareMime(opus), recorderMime: opus };
        if (await webCodecsOpusSupported()) return { kind: 'webcodecs', mime: 'audio/ogg' };
        const mp4 = hasRecorder ? pickRecorderMime((t) => MediaRecorder.isTypeSupported(t), true) : null;
        if (mp4) return { kind: 'media-recorder', mime: bareMime(mp4), recorderMime: mp4 };
        return null;
    })();
    return detected;
}

async function webCodecsOpusSupported(): Promise<boolean> {
    if (typeof AudioEncoder === 'undefined' || typeof AudioWorkletNode === 'undefined' || typeof AudioData === 'undefined') return false;
    try {
        const { supported } = await AudioEncoder.isConfigSupported({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: BITRATE });
        return !!supported;
    } catch {
        return false;
    }
}

function mapMediaError(error: unknown): VoiceRecorderError {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') {
        return new VoiceRecorderError('permission', "Synco n'a pas accès au micro. Autorisez-le dans les réglages du navigateur ou du système.");
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError') {
        return new VoiceRecorderError('no-device', 'Aucun micro utilisable n\'a été trouvé.');
    }
    return new VoiceRecorderError('failed', "L'enregistrement n'a pas pu démarrer.");
}

interface EngineSession {
    pause(): void;
    resume(): void;
    /** Termine et rend le fichier. */
    finish(): Promise<Blob>;
    abort(): void;
}

export type RecorderState = 'idle' | 'recording' | 'paused' | 'finished';

export interface VoiceRecorderHooks {
    /** Niveau du micro (0 à 1), toutes les 50 ms pendant l'enregistrement. */
    onLevel?: (level: number) => void;
    /** Durée maximale atteinte : l'appelant arrête l'enregistrement. */
    onLimit?: () => void;
}

export class VoiceRecorder {
    state: RecorderState = 'idle';
    private stream: MediaStream | null = null;
    private ctx: AudioContext | null = null;
    private analyser: AnalyserNode | null = null;
    private session: EngineSession | null = null;
    private levelTimer: ReturnType<typeof setInterval> | null = null;
    private levels: number[] = [];
    private elapsedBefore = 0;
    private resumedAt = 0;

    private readonly engine: VoiceEngine;
    private readonly hooks: VoiceRecorderHooks;

    constructor(engine: VoiceEngine, hooks: VoiceRecorderHooks = {}) {
        this.engine = engine;
        this.hooks = hooks;
    }

    /** Durée enregistrée, pauses exclues. */
    get elapsedMs(): number {
        return this.elapsedBefore + (this.state === 'recording' ? performance.now() - this.resumedAt : 0);
    }

    async start(deviceId?: string): Promise<void> {
        if (this.state !== 'idle') throw new Error('Enregistrement déjà démarré');
        // Contexte audio créé AVANT la demande d'accès au micro, tant que le clic de l'utilisateur compte encore : un
        // navigateur ne démarre un AudioContext qu'à la suite d'un geste, et la fenêtre d'autorisation peut durer.
        this.ctx = new AudioContext();
        void this.ctx.resume().catch(() => {});
        try {
            this.stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
                    channelCount: 1,
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
        } catch (e) {
            this.release();
            throw mapMediaError(e);
        }

        try {
            if (!(await ensureRunning(this.ctx))) {
                throw new VoiceRecorderError('failed', "Le navigateur n'a pas démarré l'audio. Cliquez de nouveau sur le micro.");
            }
            const source = this.ctx.createMediaStreamSource(this.stream);
            this.analyser = this.ctx.createAnalyser();
            this.analyser.fftSize = 1024;
            source.connect(this.analyser);
            this.session = this.engine.kind === 'webcodecs'
                ? await startWebCodecs(this.ctx, source)
                : startMediaRecorder(this.stream, this.engine.recorderMime!);
        } catch (e) {
            this.release();
            throw e instanceof VoiceRecorderError ? e : new VoiceRecorderError('failed', "L'enregistrement n'a pas pu démarrer.");
        }

        this.state = 'recording';
        this.resumedAt = performance.now();
        this.levelTimer = setInterval(() => this.sample(), LEVEL_INTERVAL_MS);
    }

    pause(): void {
        if (this.state !== 'recording') return;
        this.session?.pause();
        this.elapsedBefore += performance.now() - this.resumedAt;
        this.state = 'paused';
    }

    resume(): void {
        if (this.state !== 'paused') return;
        this.session?.resume();
        this.resumedAt = performance.now();
        this.state = 'recording';
    }

    async stop(): Promise<RecordedVoice> {
        if (this.state !== 'recording' && this.state !== 'paused') throw new Error('Aucun enregistrement en cours');
        const durationMs = Math.min(this.elapsedMs, VOICE_MAX_DURATION_MS);
        this.state = 'finished';
        try {
            const blob = await this.session!.finish();
            if (blob.size === 0) throw new VoiceRecorderError('failed', "L'enregistrement est vide : le micro n'a rien transmis.");
            return { blob, mime: this.engine.mime, durationMs: Math.round(durationMs), peaks: downsamplePeaks(this.levels) };
        } finally {
            this.release();
        }
    }

    cancel(): void {
        this.session?.abort();
        this.state = 'finished';
        this.release();
    }

    private sample(): void {
        if (!this.analyser) return;
        if (this.state === 'recording') {
            const data = new Float32Array(this.analyser.fftSize);
            this.analyser.getFloatTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) sum += data[i]! * data[i]!;
            // RMS ramené à une échelle perceptible : la voix parlée tourne autour de 0,02–0,2 en RMS.
            const level = Math.min(1, Math.sqrt(Math.sqrt(sum / data.length)) * 1.6);
            this.levels.push(level);
            this.hooks.onLevel?.(level);
        }
        if (this.elapsedMs >= VOICE_MAX_DURATION_MS) {
            this.pause();
            this.hooks.onLimit?.();
        }
    }

    private release(): void {
        if (this.levelTimer) clearInterval(this.levelTimer);
        this.levelTimer = null;
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.ctx?.close().catch(() => {});
        this.ctx = null;
        this.analyser = null;
        this.session = null;
    }
}

/** Attend que le contexte audio tourne, une seconde au plus (jamais d'attente sans fin d'un geste qui ne viendra pas). */
async function ensureRunning(ctx: AudioContext): Promise<boolean> {
    if (ctx.state === 'running') return true;
    await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
    return (ctx.state as AudioContextState) === 'running';
}

function startMediaRecorder(stream: MediaStream, mimeType: string): EngineSession {
    const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: BITRATE });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    recorder.start(1000);
    return {
        pause: () => { if (recorder.state === 'recording') recorder.pause(); },
        resume: () => { if (recorder.state === 'paused') recorder.resume(); },
        finish: () => new Promise<Blob>((resolve, reject) => {
            recorder.onstop = () => resolve(new Blob(chunks, { type: bareMime(mimeType) }));
            recorder.onerror = () => reject(new VoiceRecorderError('failed', "L'enregistrement s'est interrompu."));
            if (recorder.state === 'inactive') resolve(new Blob(chunks, { type: bareMime(mimeType) }));
            else recorder.stop();
        }),
        abort: () => {
            recorder.ondataavailable = null;
            if (recorder.state !== 'inactive') recorder.stop();
        },
    };
}

const workletLoaded = new WeakSet<BaseAudioContext>();

async function startWebCodecs(ctx: AudioContext, source: MediaStreamAudioSourceNode): Promise<EngineSession> {
    if (!workletLoaded.has(ctx)) {
        await ctx.audioWorklet.addModule(pcmCaptureWorkletUrl);
        workletLoaded.add(ctx);
    }
    const sampleRate = ctx.sampleRate;
    const writer = new OggOpusWriter({ channels: 1, inputSampleRate: sampleRate });
    let failure: Error | null = null;
    const encoder = new AudioEncoder({
        output: (chunk) => {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            // Durée du paquet en échantillons à 48 kHz (la référence d'Opus, quelle que soit la fréquence du micro).
            const samples = Math.round(((chunk.duration ?? 20000) * 48000) / 1_000_000);
            writer.addPacket(data, samples);
        },
        error: (e) => { failure = e instanceof Error ? e : new Error(String(e)); },
    });
    encoder.configure({ codec: 'opus', sampleRate, numberOfChannels: 1, bitrate: BITRATE });

    const node = new AudioWorkletNode(ctx, 'synco-pcm-capture', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    let paused = false;
    let frames = 0;
    node.port.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => {
        if (paused || encoder.state !== 'configured') return;
        const pcm = e.data;
        const audio = new AudioData({
            format: 'f32', sampleRate, numberOfFrames: pcm.length, numberOfChannels: 1,
            timestamp: Math.round((frames * 1_000_000) / sampleRate), data: pcm,
        });
        frames += pcm.length;
        encoder.encode(audio);
        audio.close();
    };
    source.connect(node);

    const stopCapture = () => {
        node.port.onmessage = null;
        try { source.disconnect(node); } catch { /* déjà détaché */ }
    };

    return {
        pause: () => { paused = true; },
        resume: () => { paused = false; },
        finish: async () => {
            // Derniers échantillons encore dans le worklet, puis vidage de l'encodeur.
            node.port.postMessage('flush');
            await new Promise((r) => setTimeout(r, 60));
            stopCapture();
            if (encoder.state === 'configured') await encoder.flush();
            encoder.close();
            if (failure) throw new VoiceRecorderError('failed', "L'encodage de l'enregistrement a échoué.");
            return new Blob([writer.finish()], { type: 'audio/ogg' });
        },
        abort: () => {
            stopCapture();
            if (encoder.state !== 'closed') encoder.close();
        },
    };
}
