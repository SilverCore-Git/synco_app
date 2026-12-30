import { sessionIdentitySigner } from './crypto';
import { signKeyEnvelope } from './keyEnvelope';
import { registerKeyCache } from './keyCaches';
import { noteCurrentVersion, pinOrCheckKey, wasAcceptedByHand } from './keyPinning';
import sfetch from './sfetch';

/**
 * Un appareil qui connaît une clé de salon, d'espace ou de MP la garantit aux autres : il signe son enveloppe, et l'API la pose
 * sur les copies qui n'en ont pas de vérifiable (synco_api, keyEnvelopeService.ts). C'est ce qui rend l'écriture à un
 * appareil neuf, en lecture seule tant que l'origine de la clé n'est pas prouvée.
 *
 * À n'appeler qu'avec une clé utilisable en écriture ici (KeyStanding.writable) ou tout juste créée. Au mieux, en
 * arrière-plan, une fois par session et par version : un échec sera repris à la session suivante.
 */
const attested = new Set<string>();

/**
 * Clé tirée sur cet appareil pour un salon ou un espace qui vient d'être créé : elle est connue ici, donc épinglée, et sa
 * première enveloppe est signée (l'id d'un salon n'existe qu'après la réponse de création).
 */
export async function adoptCreatedKey(kind: 'thread' | 'space', ref: string, key: CryptoKey, unsigned = true): Promise<void> {
    const ctx = `${kind}:${ref}` as const;
    await pinOrCheckKey(key, ctx, 1);
    await noteCurrentVersion(ctx, 1);
    if (unsigned) await attestKey(kind, ref, key, 1);
}

registerKeyCache(() => attested.clear());

const envelopePath = (kind: 'thread' | 'space' | 'dm', ref: string) =>
    (kind === 'dm' ? `/api/dm/${encodeURIComponent(ref)}/key/envelope` : `/api/${kind}s/${encodeURIComponent(ref)}/key-envelope`);

/** `ref` d'un MP : l'autre participant. */
export async function attestKey(kind: 'thread' | 'space' | 'dm', ref: string, key: CryptoKey | ArrayBuffer, version: number): Promise<boolean> {
    const ctx = `${kind}:${ref}` as const;
    const slot = `${ctx}@${version}`;
    if (attested.has(slot) || !sessionIdentitySigner()) return false;
    attested.add(slot);
    try {
        // Clé acceptée à la main après une alerte : l'utilisateur s'engage pour lui, pas pour les autres.
        if (await wasAcceptedByHand(ctx, version)) return false;
        const envelope = await signKeyEnvelope(key, ctx, version);
        const res = await sfetch(envelopePath(kind, ref), { method: 'POST', body: JSON.stringify({ version, ...envelope }) });
        if (!res.ok) attested.delete(slot);
        return res.ok;
    } catch {
        attested.delete(slot);
        return false;
    }
}
