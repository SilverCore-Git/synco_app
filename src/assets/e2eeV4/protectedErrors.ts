import { VaultError } from '../deviceVault/types';
import { IdentityCheckUnavailableError, IdentityMismatchError, V4ApiError } from './session';
import { PinRecoveryFailure } from './pinRecovery';

/**
 * Message d'une opération protégée par le verrou de l'appareil qui a échoué (Paramètres › Appareils, migration v5).
 * `message` est nul quand il n'y a rien à dire (l'utilisateur a annulé) ; `lock` : la session doit être verrouillée.
 */
export function explainProtectedError(e: unknown, fallback: string): { message: string | null; lock: boolean } {
    const say = (message: string | null, lock = false) => ({ message, lock });
    if (e instanceof VaultError) {
        if (e.code === 'cancelled') return say(null);
        if (e.code === 'wrong-pin') return say(e.retryAfterSeconds ? `Code PIN incorrect. Réessayez dans ${e.retryAfterSeconds} s.` : 'Code PIN incorrect.');
        if (e.code === 'locked') return say(`Trop d'essais. Réessayez dans ${e.retryAfterSeconds ?? 30} s.`);
        if (e.code === 'wiped') return say("Trop d'essais : les clés de cet appareil ont été effacées. Reconnectez-le.", true);
        return say(e.message && e.message !== e.code ? e.message : fallback);
    }
    if (e instanceof PinRecoveryFailure) {
        return say(e.reason === 'wrong-pin' ? `Code PIN de récupération incorrect (${e.attemptsLeft} essai(s) restant(s)). Rien n'a été modifié.` : `${e.message} Rien n'a été modifié.`);
    }
    if (e instanceof IdentityMismatchError) return say(`Alerte de sécurité : ${e.message} Le chiffrement a été verrouillé.`, true);
    if (e instanceof IdentityCheckUnavailableError || e instanceof V4ApiError) return say(e.message);
    console.error('[E2EE]', e);
    return say(fallback);
}
