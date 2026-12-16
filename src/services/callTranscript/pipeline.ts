/**
 * Découpage de la parole en brouillons et phrases définitives (§4.3), indépendant du moteur et du navigateur.
 *
 * Reçoit les événements de la VAD (début de parole, trames 16 kHz, fin de parole) et appelle `transcribe`
 * (le moteur Whisper) seulement :
 *   - si la porte de consentement est ouverte (accord explicite de la personne pour CET appel) ;
 *   - pendant une parole détectée (rien n'est envoyé au modèle sur du silence).
 * Un seul calcul à la fois ; un brouillon est abandonné si le moteur est occupé ; une phrase définitive attend son tour.
 */
import type { ConsentGate } from './consent';
import type { LocalUtterance } from './types';

export const SAMPLE_RATE = 16000;
const MAX_WINDOW_SECONDS = 30;

export interface PipelineOptions {
    gate: ConsentGate;
    /** Appelle le moteur ; renvoie le texte de la fenêtre. */
    transcribe: (audio: Float32Array, lang: string) => Promise<string>;
    emit: (u: LocalUtterance) => void;
    lang: string;
    /** Origine de `startMs`/`endMs` : `startedAt` de la transcription, en ms depuis l'époque. */
    epochMs: number;
    now?: () => number;
    draftEveryMs?: number;
    /** Un tour plus long est coupé en phrases définitives successives (le moteur traite au plus 30 s). */
    maxTurnMs?: number;
    draftsEnabled?: boolean;
    /** Le facteur temps réel des brouillons est trop haut : le pipeline passe en phrases définitives seules. */
    onDraftsDisabled?: () => void;
    /**
     * Numéro de la première phrase. La numérotation est par personne et par transcription (unicité côté API) : un
     * pipeline recréé pendant la même transcription (pause puis reprise) repart après la dernière phrase déjà émise,
     * sinon ses phrases seraient refusées par l'API et écraseraient les précédentes à l'écran.
     */
    firstSeq?: number;
    /** Mesure (secondes de calcul / secondes d'audio) de chaque appel au moteur, pour le réglage du facteur temps réel. */
    onRealtimeFactor?: (rtf: number, kind: 'draft' | 'final') => void;
    rtfDraftLimit?: number;
}

/** Textes que Whisper invente sur du bruit ou du silence : jamais publiés. */
const HALLUCINATION = /^\s*[\[(♪*]?\s*(blank_audio|silence|musique|music|applaudissements|sous-titrage[^\n]*|sous-titres[^\n]*|merci d'avoir regardé[^\n]*|thanks for watching[^\n]*)\s*[\])♪*]?\s*\.?\s*$/i;

export function cleanText(raw: string): string {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!t || !/[\p{L}\p{N}]/u.test(t) || HALLUCINATION.test(t)) return '';
    return t;
}

export class VoicePipeline {
    private readonly o: Required<Pick<PipelineOptions, 'draftEveryMs' | 'maxTurnMs' | 'rtfDraftLimit'>> & PipelineOptions;
    private readonly now: () => number;
    private frames: Float32Array[] = [];
    private samples = 0;
    private inTurn = false;
    private turnStartMs = 0;
    private seq = 0;
    private lastDraftAt = 0;
    private busy = false;
    private chain: Promise<void> = Promise.resolve();
    private draftsEnabled: boolean;
    private rtfWindow: number[] = [];
    private turnToken = 0;
    private split = false;

    constructor(options: PipelineOptions) {
        // Un brouillon par seconde au plus : le moteur occupé les espace de lui-même (un seul calcul à la fois).
        this.o = { draftEveryMs: 1000, maxTurnMs: 28_000, rtfDraftLimit: 0.7, ...options };
        this.now = options.now ?? Date.now;
        this.draftsEnabled = options.draftsEnabled ?? true;
        this.seq = Math.max(0, Math.floor(options.firstSeq ?? 0));
    }

    get draftsOn(): boolean { return this.draftsEnabled; }

    setLang(lang: string): void { this.o.lang = lang; }

    onSpeechStart(): void {
        // Garde de consentement : sans accord, la parole n'est même pas tamponnée.
        if (!this.o.gate.isOpen()) return;
        this.beginTurn();
    }

    onFrame(frame: Float32Array): void {
        if (!this.inTurn) return;
        if (!this.o.gate.isOpen()) { this.dropTurn(); return; }
        this.frames.push(frame);
        this.samples += frame.length;
        const t = this.now();
        if (this.samples / SAMPLE_RATE * 1000 >= this.o.maxTurnMs) {
            this.finishTurn(true);
            return;
        }
        if (this.draftsEnabled && !this.busy && t - this.lastDraftAt >= this.o.draftEveryMs) {
            this.lastDraftAt = t;
            this.runDraft();
        }
    }

    /** `audio` : la parole entière rendue par la VAD (avec son pré-tampon). */
    onSpeechEnd(audio: Float32Array): void {
        if (!this.inTurn) return;
        if (!this.o.gate.isOpen()) { this.dropTurn(); return; }
        // Tour déjà coupé : `audio` contient aussi ce qui est parti en phrases définitives ; on garde nos propres trames.
        if (!this.split) { this.frames = [audio]; this.samples = audio.length; }
        this.finishTurn(false);
    }

    /** Fin de l'appel ou retrait du consentement : on jette ce qui est en cours. */
    stop(): void { this.dropTurn(); }

    /** Attend la fin des calculs en cours (arrêt propre). */
    idle(): Promise<void> { return this.chain; }

    private beginTurn(): void {
        this.inTurn = true;
        this.split = false;
        this.turnToken++;
        this.frames = [];
        this.samples = 0;
        this.turnStartMs = this.now() - this.o.epochMs;
        this.lastDraftAt = this.now();
    }

    private dropTurn(): void {
        this.inTurn = false;
        this.turnToken++;
        this.frames = [];
        this.samples = 0;
    }

    private concat(): Float32Array {
        const max = MAX_WINDOW_SECONDS * SAMPLE_RATE;
        const total = Math.min(this.samples, max);
        const out = new Float32Array(total);
        // Fenêtre des 30 dernières secondes seulement.
        let skip = this.samples - total;
        let o = 0;
        for (const f of this.frames) {
            if (skip >= f.length) { skip -= f.length; continue; }
            const part = skip > 0 ? f.subarray(skip) : f;
            skip = 0;
            out.set(part, o);
            o += part.length;
        }
        return out;
    }

    private runDraft(): void {
        const audio = this.concat();
        const token = this.turnToken;
        const seq = this.seq;
        const startMs = this.turnStartMs;
        const endMs = this.now() - this.o.epochMs;
        this.busy = true;
        this.chain = this.chain.then(async () => {
            try {
                const t0 = this.now();
                const text = cleanText(await this.o.transcribe(audio, this.o.lang));
                this.measure((this.now() - t0) / 1000, audio.length / SAMPLE_RATE, 'draft');
                // Brouillon périmé (tour fini ou consentement retiré pendant le calcul) : jeté.
                if (token !== this.turnToken || !this.o.gate.isOpen() || !text) return;
                this.o.emit({ kind: 'draft', seq, text, lang: this.o.lang, startMs, endMs });
            } catch { /* un brouillon raté n'est pas grave : la phrase définitive suivra */ } finally {
                this.busy = false;
            }
        });
    }

    private finishTurn(continueTurn: boolean): void {
        const audio = this.concat();
        const seq = this.seq++;
        const startMs = this.turnStartMs;
        const endMs = this.now() - this.o.epochMs;
        if (continueTurn) {
            this.split = true;
            this.frames = [];
            this.samples = 0;
            this.turnStartMs = endMs;
            this.turnToken++;
        } else {
            this.inTurn = false;
            this.turnToken++;
            this.frames = [];
            this.samples = 0;
        }
        this.chain = this.chain.then(async () => {
            // Dernière vérification juste avant d'appeler le moteur (le consentement a pu être retiré entre-temps).
            if (!this.o.gate.isOpen()) return;
            try {
                const t0 = this.now();
                const text = cleanText(await this.o.transcribe(audio, this.o.lang));
                this.measure((this.now() - t0) / 1000, audio.length / SAMPLE_RATE, 'final');
                if (!this.o.gate.isOpen() || !text) return;
                this.o.emit({ kind: 'final', seq, text, lang: this.o.lang, startMs, endMs });
            } catch { /* phrase perdue : le trou apparaîtra dans le fichier d'informations */ }
        });
    }

    private measure(computeSeconds: number, audioSeconds: number, kind: 'draft' | 'final'): void {
        if (audioSeconds <= 0) return;
        const rtf = computeSeconds / audioSeconds;
        this.o.onRealtimeFactor?.(rtf, kind);
        if (kind !== 'draft') return;
        this.rtfWindow.push(rtf);
        if (this.rtfWindow.length > 3) this.rtfWindow.shift();
        const avg = this.rtfWindow.reduce((a, b) => a + b, 0) / this.rtfWindow.length;
        if (this.draftsEnabled && this.rtfWindow.length >= 3 && avg > this.o.rtfDraftLimit) {
            this.draftsEnabled = false;
            this.o.onDraftsDisabled?.();
        }
    }
}
