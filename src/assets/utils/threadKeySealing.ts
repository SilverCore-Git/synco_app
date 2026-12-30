import { generateThreadKey, encryptThreadKeyForMember, E2EEUnloked } from './crypto';
import { preloadIdentityChains, resolveRecipientKey } from './keyTrust';

/** Destinataire d'une clé de salon : un utilisateur et sa clé publique (JWK sérialisée). */
export interface KeyRecipient {
    id: string;
    publicKey?: string | null;
}

/** Une clé publique utilisable est une JWK sérialisée ; Keycloak a pu en laisser d'autres formes. */
export const hasUsableKey = (r?: KeyRecipient | null): boolean =>
    typeof r?.publicKey === 'string' && r.publicKey.trim().startsWith('{');

/**
 * Ce qui empêche l'utilisateur courant de chiffrer pour un nouveau salon, ou null s'il le peut.
 * Message prêt à afficher.
 */
export function ownE2eeProblem(me: KeyRecipient | null | undefined): string | null {
    if (!hasUsableKey(me)) return "Votre clé publique de chiffrement E2EE n'est pas configurée.";
    if (!E2EEUnloked.value) return "Votre session E2EE n'est pas déverrouillée. Veuillez entrer votre code PIN.";
    if (!E2EEUnloked.value) return "Votre clé privée n'est pas chargée. Veuillez recharger la page ou réinitialiser votre PIN.";
    return null;
}

/**
 * Génère la clé d'un nouveau salon et la scelle pour chaque destinataire (création de salon, salon vocal
 * ancien à chiffrer après coup). Le scellé est lié à `thread:<threadId>` en version 1 (D5, D19) : l'id du
 * salon est tiré par le client avant la création.
 *
 * Un destinataire sans clé utilisable, ou dont la clé a changé depuis qu'elle a été épinglée (audit FC1),
 * ne reçoit rien : il est rendu dans `skipped` pour que l'interface le signale au lieu de l'ignorer.
 */
export async function sealNewThreadKey(threadId: string, recipients: KeyRecipient[]): Promise<{ threadKey: CryptoKey; keys: Array<{ userId: string; encryptedKey: string }>; skipped: string[] }> {
    const threadKey = await generateThreadKey();
    const seal = { ctx: `thread:${threadId}`, version: 1 } as const;
    const keys: Array<{ userId: string; encryptedKey: string }> = [];
    const skipped: string[] = [];
    const seen = new Set<string>();
    await preloadIdentityChains(recipients);
    for (const r of recipients) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        if (!hasUsableKey(r)) { skipped.push(r.id); continue; }
        let trusted: string;
        try { trusted = await resolveRecipientKey(r.id, r.publicKey!); }
        catch { skipped.push(r.id); continue; }
        keys.push({ userId: r.id, encryptedKey: await encryptThreadKeyForMember(threadKey, trusted, seal) });
    }
    return { threadKey, keys, skipped };
}

/** Identifiant d'un nouveau salon, tiré par le client (D19) : UUID v4 en minuscules, vérifié par l'API. */
export const newThreadId = (): string => crypto.randomUUID().toLowerCase();
