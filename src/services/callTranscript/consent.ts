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

const STORE_PREFIX = 'synco:call-transcript-consent:';

/** Accords donnés sur CET appareil, par transcription (le `sessionStorage` permet de survivre à une reconnexion). */
const granted = new Set<string>();

function storedGrant(transcriptId: string): boolean {
    if (granted.has(transcriptId)) return true;
    try { return sessionStorage.getItem(STORE_PREFIX + transcriptId) === '1'; } catch { return false; }
}
function storeGrant(transcriptId: string): void {
    granted.add(transcriptId);
    try { sessionStorage.setItem(STORE_PREFIX + transcriptId, '1'); } catch { /* stockage indisponible : accord en mémoire seulement */ }
}
function dropGrant(transcriptId: string): void {
    granted.delete(transcriptId);
    try { sessionStorage.removeItem(STORE_PREFIX + transcriptId); } catch { /* rien à retirer */ }
}

/**
 * La porte ne s'ouvre que par `accept()` (clic de la personne sur CET appareil) ou par un accord déjà mémorisé ici pour la
 * même transcription. Ce que le serveur rapporte (`applyServer`) ne peut que la FERMER : une API compromise ne déclenche
 * jamais le micro.
 */
export class ConsentGate {
    private state: ConsentState = 'pending';
    private transcriptId: string | null = null;
    private listeners = new Set<(open: boolean) => void>();

    /** Nouvelle transcription : repart de « sans réponse », sauf accord déjà donné ici pour ce même appel. */
    reset(transcriptId: string | null): void {
        this.transcriptId = transcriptId;
        this.setState(transcriptId !== null && storedGrant(transcriptId) ? 'accepted' : 'pending');
    }

    /** Clic sur « Accepter » : seul chemin d'ouverture. */
    accept(): void {
        if (this.transcriptId === null) return;
        storeGrant(this.transcriptId);
        this.setState('accepted');
    }

    /** Retrait local (refus, refus de l'API) : ferme et oublie l'accord. */
    close(state: Exclude<ConsentState, 'accepted'> = 'pending'): void {
        if (this.transcriptId !== null) dropGrant(this.transcriptId);
        this.setState(state);
    }

    /** Valeur renvoyée par le serveur : ferme la porte si elle diverge de « accepté », ne l'ouvre jamais. */
    applyServer(state: ConsentState): void {
        if (state !== 'accepted') this.close(state);
    }

    private setState(state: ConsentState): void {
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
