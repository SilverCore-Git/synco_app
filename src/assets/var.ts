import type { User, Org } from "@/types/types";
import { computed, ref } from "vue";


const organizations = ref<any[]>([]);
const openedOrg = ref<Org | null>(null);
const user = ref<User | null>(null);
const isLoaded = ref<boolean>(false);
// Initialisé synchronement sur la vraie media query plutôt que sur `false` :
// OrgLayout.vue ne corrige cette valeur que dans son onMounted, après une
// série d'appels async (fetchPermissions, sockets, peer...) — le temps que ça
// arrive, ce ref servait déjà à choisir les classes CSS du panneau de contenu
// (plein écran mobile vs colonne desktop), donc sur mobile la SpaceBar/
// ThreadsBar restaient visibles quelques instants juste après le déverrouillage.
const isLittleScreen = ref<boolean>(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 1024px)').matches
        : false
);
// Hauteur réelle (px) de la UserCard flottante (OrgLayout.vue) mesurée via
// ResizeObserver — elle varie selon que le cadre d'appel vocal est affiché.
// Les listes scrollables (ThreadsBar...) l'utilisent pour réserver exactement
// la place qu'il faut en bas plutôt qu'une marge fixe devinée.
const userCardHeight = ref<number>(0);
const member = computed(() => {
    return openedOrg.value?.members?.find(m => m.userId == user.value?.id);
});

const todoEnabled = computed(() => {
    if (!openedOrg.value) return false;
    return openedOrg.value.activeModules?.todo || false;
});

const filesEnabled = computed(() => {
    if (!openedOrg.value) return false;
    return openedOrg.value.activeModules?.files !== false; // defaults to true
});

const aiEnabled = computed(() => {
    if (!openedOrg.value) return false;
    return openedOrg.value.activeModules?.ai === true;
});

const agendaEnabled = computed(() => {
    if (!openedOrg.value) return false;
    return openedOrg.value.activeModules?.agenda || false;
});

// Module « Tableau blanc » : tableaux personnels (accueil, Spacebar, Ctrl+Maj+B, fenêtres). Les fichiers .excalidraw
// des espaces n'en dépendent pas.
// Comme Tâches et Agenda : inclus par l'administrateur (features) ET allumé par l'organisation (activeModules).
export const isWhiteboardModuleOn = (org: Pick<Org, 'features' | 'activeModules'> | null | undefined): boolean =>
    !!org?.features?.includes('whiteboard') && !!org.activeModules?.whiteboard;

const whiteboardEnabled = computed(() => isWhiteboardModuleOn(openedOrg.value));

// Module « Office » (bêta) : ouverture et co-édition des documents Word, Excel et PowerPoint dans la visionneuse.
// Disponible (features), allumé explicitement (activeModules.office === true) et module Fichiers actif, comme
// isOfficeModuleOn côté API (synco_api/src/middleware/officeModule.ts). Éteint, ces documents se téléchargent.
export const isOfficeModuleOn = (org: Pick<Org, 'features' | 'activeModules'> | null | undefined): boolean =>
    !!org?.features?.includes('office') && org.activeModules?.office === true
    && !!org.features.includes('files') && org.activeModules?.files !== false;

const officeEnabled = computed(() => isOfficeModuleOn(openedOrg.value));


export { organizations, openedOrg, isLoaded, user, member, isLittleScreen, todoEnabled, filesEnabled, aiEnabled, agendaEnabled, whiteboardEnabled, officeEnabled, userCardHeight };