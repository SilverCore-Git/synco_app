import { ref } from 'vue';

/**
 * État commun des formulaires de création (organisation, espace, salon, catégorie, dossier, fichier).
 *
 * - un seul envoi à la fois : un double clic ou Entrée répétée ne crée pas deux fois ;
 * - l'erreur reste affichée dans le formulaire au lieu d'un toast qui disparaît, et la saisie n'est pas
 *   effacée : c'est à l'appelant de vider son formulaire, seulement après un succès.
 *
 * La fonction d'envoi lève une `Error` dont le message est montré tel quel ; `apiErrorMessage` aide à le
 * tirer d'une réponse refusée par l'API.
 */
export function useCreateForm() {
    const submitting = ref(false);
    const error = ref<string | null>(null);

    async function run<T>(send: () => Promise<T>): Promise<T | undefined> {
        if (submitting.value) return undefined;
        submitting.value = true;
        error.value = null;
        try {
            return await send();
        } catch (e) {
            error.value = e instanceof Error && e.message ? e.message : 'Une erreur est survenue, réessayez.';
            return undefined;
        } finally {
            submitting.value = false;
        }
    }

    function reset() {
        submitting.value = false;
        error.value = null;
    }

    return { submitting, error, run, reset };
}

/** Message lisible d'une réponse refusée : le champ `error` de l'API s'il est une phrase, sinon `fallback`. */
export async function apiErrorMessage(res: Response, fallback: string): Promise<string> {
    try {
        const body = await res.json();
        if (typeof body?.error === 'string' && body.error.trim()) return body.error;
    } catch { /* corps vide ou non JSON */ }
    return fallback;
}
