import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';

// Lieu où une catégorie est en cours de création (« home » ou « space:<id> »), partagé entre les menus qui la
// demandent (ThreadBarDropDown, ThreadDropDown) et la barre des salons qui affiche la ligne de saisie.
const pendingScope = ref<string | null>(null);

/**
 * Création d'une catégorie « en place » : un menu appelle `start()`, la barre des salons affiche une ligne de
 * saisie à la fin des catégories du lieu courant (accueil ou espace) tant que `isCreating` est vrai.
 */
export function useCategoryCreation() {
    const route = useRoute();
    const isHome = computed(() => route.name === 'OrgHome' || route.name === 'OrgThreadHome');
    const scope = computed(() => (isHome.value ? 'home' : `space:${String(route.params.spaceId ?? '')}`));

    return {
        isCreating: computed(() => pendingScope.value === scope.value),
        start: () => { pendingScope.value = scope.value; },
        stop: () => { pendingScope.value = null; },
    };
}
