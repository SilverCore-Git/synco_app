/**
 * Clé d'API collée dans le chat (synco_ai_runtime/docs/plan/15 §13.4, PC148) : avant tout envoi d'un message à l'IA,
 * dans tous les régimes, l'app cherche un jeton qui ressemble à une clé. Si elle en trouve un, le message n'est PAS
 * envoyé, la zone de saisie est masquée (la clé y est remplacée) et la carte de saisie sécurisée est proposée. Pas de
 * « envoyer quand même ».
 *
 * Règles (vecteur `secret-paste-cases.json`, mêmes que `plan/config.rs` de synco-e2ee et `orgConfig.ts` de l'API) :
 * un jeton = suite maximale de `[A-Za-z0-9_-]` ; secret si préfixe connu et ≥ 20 caractères, ou ≥ 32 caractères avec
 * majuscule, minuscule et chiffre et une entropie de Shannon ≥ 4,0 bits par caractère.
 */

export const SECRET_PREFIXES = ['sk-', 'AIza', 'xai-', 'gsk_', 'hf_', 'ghp_', 'gho_', 'github_pat_', 'glpat-', 'xoxb-', 'xoxp-', 'AKIA'] as const;
export const PREFIXED_MIN_LENGTH = 20;
export const ENTROPY_MIN_LENGTH = 32;
export const ENTROPY_MIN_BITS = 4.0;

/** Ce qui remplace une clé dans la zone de saisie (jamais la clé, même tronquée). */
export const SECRET_MASK = '[clé retirée]';

const TOKEN = /[A-Za-z0-9_-]+/g;

function entropyBits(token: string): number {
    const counts = new Map<string, number>();
    for (const c of token) counts.set(c, (counts.get(c) ?? 0) + 1);
    let bits = 0;
    for (const n of counts.values()) {
        const p = n / token.length;
        bits -= p * Math.log2(p);
    }
    return bits;
}

/** Un jeton ressemble-t-il à une clé d'API ? */
export function tokenIsSecret(token: string): boolean {
    if (SECRET_PREFIXES.some(p => token.startsWith(p)) && token.length >= PREFIXED_MIN_LENGTH) return true;
    if (token.length < ENTROPY_MIN_LENGTH) return false;
    return /[A-Z]/.test(token) && /[a-z]/.test(token) && /[0-9]/.test(token) && entropyBits(token) >= ENTROPY_MIN_BITS;
}

/** Le texte contient-il une clé ? */
export const looksLikeSecret = (text: string): boolean => (text.match(TOKEN) ?? []).some(tokenIsSecret);

/** Le texte avec chaque clé remplacée par `SECRET_MASK` (le reste du message est gardé). */
export const maskSecrets = (text: string): string => text.replace(TOKEN, t => (tokenIsSecret(t) ? SECRET_MASK : t));

/** Ce que fait l'app quand une clé est trouvée : proposer la carte sécurisée (injectable pour les tests). */
export type SecretPasteNotifier = () => void;

// Montée à la demande : la carte (et Vue) ne se chargent pas sous `bun test` ni tant qu'aucune clé n'est collée.
const openCard: SecretPasteNotifier = () => {
    void import('@/components/ai/secretKeyHost').then(m => m.openPastedSecretNotice()).catch(() => { /* rien n'est parti */ });
};
let notifier: SecretPasteNotifier = openCard;

/** Point d'injection des tests (`undefined` : retour à la carte réelle). */
export function setSecretPasteNotifier(n: SecretPasteNotifier | undefined): void {
    notifier = n ?? openCard;
}

/**
 * Garde des composeurs, appelée EN TÊTE de la fonction d'envoi. Rend `true` si le message contient une clé : l'appelant
 * n'envoie rien. `mask` reçoit le texte masqué pour remplacer le contenu de la zone de saisie (la clé ne doit pas
 * rester affichée ni dans un brouillon).
 */
export function guardSecretPaste(text: string, mask?: (masked: string) => void): boolean {
    if (!looksLikeSecret(text)) return false;
    mask?.(maskSecrets(text));
    notifier();
    return true;
}
