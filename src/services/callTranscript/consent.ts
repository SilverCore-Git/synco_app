/**
 * Garde de consentement côté appareil (§4.2, G3) : la garantie ne vient pas du serveur mais de l'appareil.
 * Tant que la personne n'a pas accepté, pour CET appel, le moteur ne se lance pas et aucun audio n'est transmis au modèle.
 */
import type { ConsentState } from './types';

export class ConsentRequiredError extends Error {
    constructor() {
        super('consent_required');
        this.name = 'ConsentRequiredError';
    }
}

export class ConsentGate {
    private state: ConsentState = 'pending';
    private transcriptId: string | null = null;
    private listeners = new Set<(open: boolean) => void>();

    /** Nouvelle transcription : le consentement vaut pour cet appel seulement, on repart de « sans réponse ». */
    reset(transcriptId: string | null): void {
        this.transcriptId = transcriptId;
        this.set('pending');
    }

    set(state: ConsentState): void {
        const was = this.isOpen();
        this.state = state;
        if (was !== this.isOpen()) for (const l of this.listeners) l(this.isOpen());
    }

    /** Vrai seulement si une transcription est active ET que la personne a accepté. */
    isOpen(): boolean {
        return this.transcriptId !== null && this.state === 'accepted';
    }

    assertOpen(): void {
        if (!this.isOpen()) throw new ConsentRequiredError();
    }

    onChange(fn: (open: boolean) => void): () => void {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
    }
}
