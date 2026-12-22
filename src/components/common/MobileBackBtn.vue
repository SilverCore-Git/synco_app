<template>
    <button v-if="isLittleScreen || alwaysVisible" @click="handleClick" class="mr-3">
        <i class="bi bi-arrow-left text-2xl text-(--text)" />
    </button>
</template>

<script setup lang="ts">
import { isLittleScreen } from '@/assets/var';
import { useRouter, useRoute } from 'vue-router';
import type { RouteLocationRaw } from 'vue-router';
import { markBackNavigation } from '@/assets/navDirection';

// Par défaut, la flèche ne « revient » pas en arrière : sur mobile elle masque
// la vue courante (showView=0) pour révéler les barres de l'organisation.
//
// `to` (+ `alwaysVisible`) signale une vraie sous-route (ex: tâches archivées) :
// là, et seulement là, la flèche revient en arrière vers son parent, y compris
// sur desktop.
const props = defineProps<{
    to?: RouteLocationRaw;
    alwaysVisible?: boolean;
}>();

const router = useRouter();
const route = useRoute();

// `history.state.back` (posé par Vue Router) vaut null quand on est arrivé
// directement sur la sous-route (lien direct, refresh), et peut pointer hors de
// l'organisation : dépiler ferait alors sortir de l'org. Dans ces cas on pousse
// la destination `to` plutôt que de faire un `router.back()`.
const isBackInsideOrg = (): boolean => {

    const back = window.history.state?.back;
    if (typeof back !== 'string') return false;

    const orgId = route.params.orgId;
    if (typeof orgId !== 'string' || !orgId) return false;

    return back === `/${orgId}` || back.startsWith(`/${orgId}/`) || back.startsWith(`/${orgId}?`);

};

const handleClick = () => {
    if (props.to) {
        // Sous-menu : retour au parent.
        if (isBackInsideOrg()) {
            router.back();
        } else {
            markBackNavigation();
            router.push(props.to);
        }
        return;
    }

    // Vue principale : on masque seulement le panneau (showView=0), sans
    // dépiler l'historique. L'animation part quand même vers la droite.
    markBackNavigation();
    router.push({ query: { ...route.query, showView: '0' } });
};
</script>
