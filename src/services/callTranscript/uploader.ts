/**
 * Envoi des phrases définitives à l'API (`POST …/segments`, table temporaire, §4.4 et §4.9).
 *
 * Garde de rotation : une phrase est chiffrée AU MOMENT de l'envoi, sous la clé COURANTE du salon (TrK de la version
 * en vigueur). Si l'API répond `key_rotation_required` ou `key_rotated`, la clé n'est plus la bonne : on la renouvelle
 * (`keys.refresh()`), et la phrase attend en mémoire (5 minutes au plus). Passé ce délai, un marqueur « trou » remplace
 * les phrases perdues. Jamais de phrase renvoyée telle quelle sous une version retirée.
 */
import { encryptTranscriptMessage, type TranscriptContext, type TranscriptMessageMeta, type TranscriptPayload } from './crypto';
import type { LocalUtterance } from './types';

export const ROTATION_HOLD_MS = 5 * 60 * 1000;

export interface TranscriptKeys {
    /** TrK de la version courante du salon et sa version. */
    current(): Promise<{ key: CryptoKey; version: number }>;
    /** Renouvelle ou recharge la clé du salon (après `key_rotation_required` ou `key_rotated`) ; la prochaine `current()` rend la nouvelle. */
    refresh(code: 'key_rotation_required' | 'key_rotated'): Promise<void>;
}

export type PostResult = { ok: true } | { ok: false; status: number; code: string };

export interface UploaderOptions {
    ctx: TranscriptContext;
    speakerUserId: string;
    keys: TranscriptKeys;
    post: (segment: { seq: number; keyVersion: number; ciphertext: string }) => Promise<PostResult>;
    now?: () => number;
    holdMs?: number;
    /** Phrase perdue après le délai de rotation : un marqueur de trou est envoyé à sa place si possible. */
    onGap?: (u: LocalUtterance) => void;
    /** L'API refuse (`403 consent_required`) : l'accord n'est plus valable, on jette tout. */
    onConsentRefused?: () => void;
}

interface Pending { u: LocalUtterance; since: number; gapNext: boolean }

const ROTATION_CODES = new Set(['key_rotation_required', 'key_rotated']);

export class SegmentUploader {
    private queue: Pending[] = [];
    private running = false;
    private dead = false;
    private readonly now: () => number;
    private readonly holdMs: number;
    /** Version sous laquelle le dernier envoi a réussi (pour les tests et l'affichage). */
    lastKeyVersion = 0;

    private readonly o: UploaderOptions;

    constructor(o: UploaderOptions) {
        this.o = o;
        this.now = o.now ?? Date.now;
        this.holdMs = o.holdMs ?? ROTATION_HOLD_MS;
    }

    get pending(): number { return this.queue.length; }

    submit(u: LocalUtterance): Promise<void> {
        if (this.dead || u.kind !== 'final') return Promise.resolve();
        this.queue.push({ u, since: this.now(), gapNext: false });
        return this.flush();
    }

    /** Envoie ce qui attend ; rend la main au premier échec retentable (rappelée au prochain `submit` ou par `retry`). */
    async flush(): Promise<void> {
        if (this.running || this.dead) return;
        this.running = true;
        try {
            while (this.queue.length > 0 && !this.dead) {
                const head = this.queue[0]!;
                const outcome = await this.sendOne(head);
                if (outcome === 'sent' || outcome === 'dropped') { this.queue.shift(); continue; }
                break;
            }
        } finally {
            this.running = false;
        }
    }

    /** Nouvelle tentative après une attente (à appeler par un minuteur extérieur). */
    retry(): Promise<void> { return this.flush(); }

    stop(): void { this.dead = true; this.queue = []; }

    private async sendOne(p: Pending): Promise<'sent' | 'dropped' | 'held'> {
        const expired = this.now() - p.since > this.holdMs;
        let payload: TranscriptPayload = { v: 1, text: p.u.text, lang: p.u.lang, startMs: p.u.startMs, endMs: p.u.endMs, ...(p.u.engine ? { engine: p.u.engine } : {}) };
        if (expired || p.gapNext) {
            // Délai dépassé : le texte est abandonné, seul l'intervalle perdu est consigné.
            payload = { v: 1, text: '', lang: p.u.lang, startMs: p.u.startMs, endMs: p.u.endMs, gap: true };
            this.o.onGap?.(p.u);
        }
        let current: { key: CryptoKey; version: number };
        try {
            current = await this.o.keys.current();
        } catch {
            return expired ? 'dropped' : 'held';
        }
        const meta: TranscriptMessageMeta = { ...this.o.ctx, kind: 'final', seq: p.u.seq, speakerUserId: this.o.speakerUserId, keyVersion: current.version };
        let ciphertext: string;
        try {
            ciphertext = await encryptTranscriptMessage(current.key, meta, payload);
        } catch {
            return 'dropped';
        }
        let res: PostResult;
        try {
            res = await this.o.post({ seq: p.u.seq, keyVersion: current.version, ciphertext });
        } catch {
            return expired ? 'dropped' : 'held';
        }
        if (res.ok) { this.lastKeyVersion = current.version; return 'sent'; }
        if (res.status === 403 && res.code === 'consent_required') { this.dead = true; this.queue = []; this.o.onConsentRefused?.(); return 'dropped'; }
        if (res.status === 409 && ROTATION_CODES.has(res.code)) {
            // Garde de rotation : on renouvelle la clé, la phrase sera rechiffrée sous la nouvelle version au prochain tour.
            try { await this.o.keys.refresh(res.code as 'key_rotation_required' | 'key_rotated'); } catch { /* clé pas encore renouvelée : on attend */ }
            if (expired) { p.gapNext = true; }
            return 'held';
        }
        if (res.status === 409 && res.code === 'segment_exists') return 'sent';
        // Erreur définitive (4xx hors rotation) : inutile de réessayer.
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return 'dropped';
        return expired ? 'dropped' : 'held';
    }
}
