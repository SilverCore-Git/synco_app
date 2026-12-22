import { KemKeyHolder, type KemKeyRequest } from '@/assets/utils/kemKeyCore';

/**
 * Worker de clé E2EE v5 (spécification §4.3, décision D2). Toute la logique est dans kemKeyCore.ts ;
 * le client de la page est assets/utils/kemKey.ts. Les graines ne sortent jamais de ce Worker.
 */

const holder = new KemKeyHolder();

self.onmessage = async (event: MessageEvent<{ id: number; req: KemKeyRequest }>) => {
    const { id, req } = event.data ?? ({} as { id: number; req: KemKeyRequest });
    try {
        const value = await holder.handle(req);
        const transfer = value instanceof Uint8Array ? [value.buffer] : [];
        (self as unknown as Worker).postMessage({ id, ok: true, value }, transfer);
    } catch (e) {
        // Message générique : aucune information sur la graine ni sur la cause cryptographique.
        (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : 'Erreur du Worker de clé' });
    }
};
