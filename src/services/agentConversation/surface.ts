import { computed, ref, type ComputedRef } from 'vue';

/**
 * Surface active d'une conversation Synco AI (L23, PC169). La page `OrgAI.vue` et le dock (panneau, fenêtre agrandie,
 * feuille mobile) montent le même composant `AgentConversation.vue`, qui lit l'état global de la conversation active
 * (`activeSessionId`, `aiSessionMessages`). Une seule surface peut donc être ACTIVE à la fois : elle seule ouvre le flux
 * du runtime, écrit et décide. Les autres affichent un renvoi vers la surface active.
 *
 * Règle : la page complète gagne toujours (dernière montée) ; sans page, le dernier panneau du dock monté gagne (passer
 * du panneau à la fenêtre agrandie monte la fenêtre avant que le panneau ne disparaisse).
 */

export type SurfaceKind = 'page' | 'dock';

interface Holder { id: number; kind: SurfaceKind }

const holders = ref<Holder[]>([]);
let seq = 0;

export const activeSurfaceId = computed<number | null>(() => {
    const pages = holders.value.filter(h => h.kind === 'page');
    const pool = pages.length ? pages : holders.value;
    return pool.length ? pool[pool.length - 1]!.id : null;
});

/** Vrai quand la page complète est affichée : le dock renvoie alors vers elle. */
export const pageSurfaceOpen = computed(() => holders.value.some(h => h.kind === 'page'));

export interface SurfaceHandle { id: number; kind: SurfaceKind; active: ComputedRef<boolean>; release(): void }

export function acquireSurface(kind: SurfaceKind): SurfaceHandle {
    const id = ++seq;
    holders.value = [...holders.value, { id, kind }];
    return {
        id,
        kind,
        active: computed(() => activeSurfaceId.value === id),
        release() { holders.value = holders.value.filter(h => h.id !== id); },
    };
}

/**
 * Tour local ou serveur en cours (boucle d'agent de cet onglet). Partagé entre les surfaces : quand la page prend la
 * main pendant un tour lancé dans le dock, la surface qui l'a lancé le termine (auto-exécutions comprises), et la page
 * le montre en cours avec son bouton « Annuler ».
 */
export const agentTurnRunning = ref(false);

/** Pour les tests. */
export function __resetSurfaces(): void { holders.value = []; seq = 0; agentTurnRunning.value = false; }
