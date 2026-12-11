import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';

/**
 * Modifications non enregistrées : tant que `dirty` est vrai, on ne quitte pas la page (navigation dans l'app,
 * fermeture ou rechargement de l'onglet). La sortie bloquée incrémente `attention`, que `SaveUpdateOverlay`
 * traduit en secousse : l'utilisateur voit pourquoi rien ne s'est passé, et choisit Annuler ou Enregistrer.
 *
 * À appeler dans un composant rendu sous <RouterView> (la garde de route s'y rattache).
 */
export function useUnsavedChanges(dirty: Ref<boolean> | (() => boolean)) {
    const isDirty = () => (typeof dirty === 'function' ? dirty() : dirty.value);
    const attention = ref(0);

    onBeforeRouteLeave(() => {
        if (!isDirty()) return true;
        attention.value++;
        return false;
    });

    // Le navigateur affiche alors sa propre confirmation (texte imposé par lui).
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
        if (!isDirty()) return;
        attention.value++;
        e.preventDefault();
        e.returnValue = '';
    };
    onMounted(() => window.addEventListener('beforeunload', onBeforeUnload));
    onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload));

    return { attention };
}
