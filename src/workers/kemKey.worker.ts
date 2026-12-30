import { KemKeyHolder, type KemKeyRequest } from '@/assets/utils/kemKeyCore';

/**
 * Worker de clé E2EE v5 (spécification §4.3, décision D2). Toute la logique est dans kemKeyCore.ts ;
 * le client de la page est assets/utils/kemKey.ts. Les graines ne sortent jamais de ce Worker.
 */

const holder = new KemKeyHolder();

/** Tampons à transférer (et non copier) vers la page : la copie du Worker disparaît avec eux. */
function transferables(value: unknown): Transferable[] {
    if (value instanceof Uint8Array) return [value.buffer];
    const rsa = (value as { archivedRsa?: unknown } | null)?.archivedRsa;
    return Array.isArray(rsa) ? rsa.filter((b): b is Uint8Array => b instanceof Uint8Array).map(b => b.buffer) : [];
}

self.onmessage = async (event: MessageEvent<{ id: number; req: KemKeyRequest }>) => {
    const { id, req } = event.data ?? ({} as { id: number; req: KemKeyRequest });
    try {
        const value = await holder.handle(req);
        (self as unknown as Worker).postMessage({ id, ok: true, value }, transferables(value));
    } catch (e) {
        // Message générique : aucune information sur la graine ni sur la cause cryptographique.
        (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : 'Erreur du Worker de clé' });
    }
};
