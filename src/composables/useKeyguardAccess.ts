import { useToast } from '@/composables/useToast';
import { KeyguardAccessError } from '@/assets/e2eeV4/keyguardAuth';
import { keyguardAccessReady, requestKeyguardAccess } from '@/assets/e2eeV4/keyguardLogin';

/**
 * Accès au keyguard avant d'utiliser le code PIN de récupération. Il peut demander de confirmer son identité
 * dans une fenêtre du navigateur : `openKeyguardAccess` s'appelle dès le clic, avant toute autre attente.
 * `false` : refusé ou abandonné, l'utilisateur est prévenu.
 */
export function useKeyguardAccess() {
    const toast = useToast();
    async function openKeyguardAccess(): Promise<boolean> {
        if (keyguardAccessReady()) return true;
        try {
            const access = requestKeyguardAccess();
            toast.show('Confirmez votre identité dans le navigateur.', 'info');
            await access;
            return true;
        } catch (e) {
            toast.show(e instanceof KeyguardAccessError ? e.message : 'Le service de récupération ne répond pas.', 'error', 8000);
            return false;
        }
    }
    return { openKeyguardAccess };
}
