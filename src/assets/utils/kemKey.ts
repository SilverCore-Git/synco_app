import type { GenerateResult, KemKeyRequest, NextIdentity, SealedNext, SealedSeed, SeedSlot, SignKey, UnlockResult } from './kemKeyCore';
import type { SealContext } from './pqKem';

/**
 * Client du Worker de clé E2EE v5 (src/workers/kemKey.worker.ts), pour la page.
 *
 * La page ne voit jamais une graine : elle transmet la clé de compte AK (CryptoKey non extractable,
 * qui le reste une fois clonée) et les graines scellées, puis ne peut que demander `open`, `sign`
 * et `wipe`. Le scellé vers un destinataire (sealTo, pqKem.ts) se fait dans la page, sans secret.
 * Branché sur crypto.ts (openForMe) et sur les liens de partage en P1 ; sur la session v4/v5
 * (e2eeV4/session.ts) en P2.
 */

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void };
type WorkerLike = Pick<Worker, 'postMessage' | 'terminate'> & { onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: any) => void) | null };

let factory: () => WorkerLike = () =>
    new Worker(new URL('../../workers/kemKey.worker.ts', import.meta.url), { type: 'module', name: 'synco-kem-key' }) as WorkerLike;

let worker: WorkerLike | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

/** Tests seulement : remplace la fabrique du Worker et abandonne le Worker en cours (le suivant viendra de `f`). */
export function setKemKeyWorkerFactory(f: () => WorkerLike) {
    factory = f;
    if (worker) {
        worker.terminate();
        worker = null;
        failAll(new Error('Worker de clé remplacé'));
    }
}

function failAll(error: Error) {
    for (const p of pending.values()) p.reject(error);
    pending.clear();
}

function ensureWorker(): WorkerLike {
    if (worker) return worker;
    const w = factory();
    w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; value?: unknown; error?: string }>) => {
        const p = pending.get(e.data?.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.ok) p.resolve(e.data.value);
        else p.reject(new Error(e.data.error || 'Erreur du Worker de clé'));
    };
    w.onerror = () => {
        failAll(new Error('Worker de clé arrêté'));
        w.terminate();
        if (worker === w) worker = null;
    };
    worker = w;
    return w;
}

function call<T>(req: KemKeyRequest, transfer: Transferable[] = []): Promise<T> {
    const w = ensureWorker();
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        w.postMessage({ id, req }, transfer);
    });
}

/** Ouvre les graines scellées sous l'AK ; rend les clés publiques recalculées (à comparer à celles servies, §4.4). */
export const unlock = (
    ak: CryptoKey,
    userId: string,
    sealed: { kem?: SealedSeed; signPq?: SealedSeed; msgPq?: { sealed: SealedSeed; deviceId: string }; archive?: string }
): Promise<UnlockResult> => call({ op: 'unlock', ak, userId, ...sealed });

/** Rescelle la graine chargée de `slot` sous une autre AK (rotation d'AK, D35). */
export const reseal = (ak: CryptoKey, userId: string, slot: SeedSlot, deviceId?: string): Promise<SealedSeed> =>
    call({ op: 'reseal', ak, userId, slot, deviceId });

/** Rescelle l'archive d'identité ouverte au déverrouillage sous une autre AK (D35). */
export const sealArchive = (ak: CryptoKey, userId: string): Promise<string> => call({ op: 'sealArchive', ak, userId });

/** Tire une graine dans le Worker, la scelle sous l'AK et rend `{ publicKey, ciphertext, iv }`. */
export const generate = (ak: CryptoKey, userId: string, slot: SeedSlot, deviceId?: string): Promise<GenerateResult> =>
    call({ op: 'generate', ak, userId, slot, deviceId });

/** Rotation d'identité (D32) : tire l'identité suivante à côté de l'actuelle. `rsa` : clés RSA à archiver (compte v4). */
export const prepareNext = (hasArchive: boolean, rsa: Uint8Array[] = []): Promise<NextIdentity> => call({ op: 'prepareNext', hasArchive, rsa });
/** Scelle l'identité suivante et son archive sous la nouvelle AK. */
export const sealNext = (ak: CryptoKey, userId: string): Promise<SealedNext> => call({ op: 'sealNext', ak, userId });
/** Met l'identité suivante en service (acceptée par le serveur) ; la clé de messages est à régénérer. */
export const commitNext = (): Promise<void> => call({ op: 'commitNext' });
export const dropNext = (): Promise<void> => call({ op: 'dropNext' });

/** Ouvre un scellé pq1 lié à (ctx, version) avec la graine courante puis les graines archivées. */
export const open = (sealed: string, ctx: SealContext, version: number): Promise<Uint8Array> => call({ op: 'open', sealed, ctx, version });

/** Scellé pq1 binaire (octets kem_ct ‖ iv ‖ gcm_ct). */
export const openBytes = (bytes: Uint8Array, ctx: SealContext, version: number): Promise<Uint8Array> => call({ op: 'openBytes', bytes, ctx, version });

/** Signe `message` pour `domain` (synco-e5-…) avec la clé d'identité (ML-DSA-87) ou de messages (ML-DSA-44). */
export const sign = (key: SignKey, message: Uint8Array, domain: string): Promise<Uint8Array> => call({ op: 'sign', key, message, domain });

/** Remet les graines à zéro puis termine le Worker (verrouillage). */
export async function wipe(): Promise<void> {
    const w = worker;
    if (!w) return;
    try {
        await call<void>({ op: 'wipe' });
    } finally {
        w.terminate();
        if (worker === w) worker = null;
        failAll(new Error('Worker de clé verrouillé'));
    }
}
