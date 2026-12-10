/**
 * Une seule demande de confirmation à la fois : en ouvrir une nouvelle rejette l'ancienne (sinon son
 * `Promise` resterait en attente pour toujours et l'action correspondante figée).
 */
export class PendingSlot<T> {
    private current: { resolve: (value: T) => void; reject: (reason: unknown) => void } | null = null;

    /** Ouvre la demande ; une demande encore en cours est rejetée avec `supersededBy`. */
    open(supersededBy: unknown): Promise<T> {
        this.cancel(supersededBy);
        return new Promise<T>((resolve, reject) => { this.current = { resolve, reject }; });
    }

    get active(): boolean { return this.current !== null; }

    resolve(value: T): void {
        const c = this.current;
        this.current = null;
        c?.resolve(value);
    }

    cancel(reason: unknown): void {
        const c = this.current;
        this.current = null;
        c?.reject(reason);
    }
}
