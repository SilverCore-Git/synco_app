/**
 * Avertissement « chiffré avec une ancienne clé du salon » (synco_ai_runtime/docs/plan/14 §6, PC120).
 *
 * L'API refuse toute écriture sous une version retirée ; si un lecteur en voit une malgré tout (API compromise et
 * ex-membre qui connaît l'ancienne clé), le message est signalé : sa version (`keyVersion`, absente = 1) est inférieure à
 * celle d'un message ANTÉRIEUR (date de création) de la même page. Un message modifié est rechiffré sous la version
 * courante au moment de la modification : il ne relève pas la référence (sa version ne date pas de sa création), mais il
 * est lui-même contrôlé.
 */

export interface KeyVersionedMessage {
    id: string;
    keyVersion?: number | null;
    createdAt: string | Date;
    edited?: boolean | null;
    isWebhook?: boolean | null;
}

const versionOf = (m: KeyVersionedMessage): number =>
    typeof m.keyVersion === 'number' && Number.isSafeInteger(m.keyVersion) && m.keyVersion >= 1 ? m.keyVersion : 1;

/** Identifiants des messages écrits sous une version plus ancienne qu'un message antérieur de la page. */
export function findStaleKeyMessages(msgs: readonly KeyVersionedMessage[]): Set<string> {
    const stale = new Set<string>();
    const ordered = [...msgs]
        .filter((m) => !m.isWebhook)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    let highest = 1;
    for (const m of ordered) {
        const v = versionOf(m);
        if (v < highest) stale.add(m.id);
        if (!m.edited && v > highest) highest = v;
    }
    return stale;
}
