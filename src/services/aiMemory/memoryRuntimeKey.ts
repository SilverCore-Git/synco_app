import { defaultMemoryDeps } from './memoryDefaults';
import { forgetOrgMemoryOnDevice, openMemoryKeyBytesWith } from './memoryService';

/**
 * `MK` pour la délégation au runtime (`kind` `memory`, `ref` = userId, 03 §2) : ouverture locale vérifiée
 * (enveloppe de CETTE org et de SOI), seulement si l'interrupteur « Utiliser ma mémoire » est actif. `null` sinon : l'entrée
 * n'est pas déposée et le runtime n'a pas de mémoire (il fonctionne sans, 15 §4.4).
 */
export async function openMemoryKeyBytes(orgId: string, ref: string, version: number): Promise<Uint8Array | null> {
    return openMemoryKeyBytesWith(defaultMemoryDeps(), orgId, ref, version).catch(() => null);
}

/** Départ ou expulsion de l'org : la mémoire de cette org est oubliée sur l'appareil (indice de version, épingles `aimem:`). */
export function forgetOrgMemory(orgId: string): Promise<void> {
    return forgetOrgMemoryOnDevice(defaultMemoryDeps(), orgId).catch(() => undefined);
}
