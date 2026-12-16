/**
 * Ouvrir un tableau blanc personnel (bouton de l'accueil, Ctrl/Cmd+Maj+B).
 *
 * - App de bureau (Tauri) : une fenêtre native séparée (whiteboardWindow/detachedBridge.ts).
 * - Navigateur : une fenêtre flottante déplaçable dans l'app (WhiteboardFloating.vue), avec un bouton « Détacher »
 *   qui l'ouvre dans une vraie fenêtre du navigateur.
 * Si la fenêtre native ou détachée ne peut pas s'ouvrir, la fenêtre flottante prend le relais.
 */
import { ref } from 'vue';
import isDesktopApp from '@/assets/isDesktopApp';
import { closeDetached, openDetached } from '@/whiteboardWindow/detachedBridge';
import { isWhiteboardModuleOn, openedOrg, organizations } from '@/assets/var';

export interface FloatingWhiteboard {
    orgId: string;
    boardId: string | null;
    /** Change à chaque demande d'ouverture (ramener au premier plan, autre tableau). */
    token: number;
}

const floating = ref<FloatingWhiteboard | null>(null);
/** Rabattu : la fenêtre se range en barre dans la colonne bas-droite (comme les tâches), le tableau reste chargé. */
const minimized = ref(false);
/** Ce que la barre affiche ; tenu à jour par la fenêtre flottante. */
const barInfo = ref<{ title: string; status: string } | null>(null);
let token = 0;

/** Module « Tableau blanc » allumé pour cette org (org ouverte, sinon liste des organisations de l'utilisateur). */
function whiteboardModuleOnFor(orgId: string): boolean {
    const org = openedOrg.value?.id === orgId ? openedOrg.value : organizations.value.find((o: { id: string }) => o.id === orgId);
    return isWhiteboardModuleOn(org);
}

async function openWhiteboard(opts: { orgId: string; boardId?: string | null }): Promise<void> {
    // Verrou unique de toutes les entrées (accueil, Spacebar, multi-outil, Ctrl+Maj+B) : module éteint, rien ne s'ouvre.
    if (!whiteboardModuleOnFor(opts.orgId)) return;
    const boardId = opts.boardId ?? null;
    if (isDesktopApp() && (await openDetached(opts.orgId, boardId))) return;
    minimized.value = false;
    floating.value = { orgId: opts.orgId, boardId, token: ++token };
}

function minimizeWhiteboard(): void {
    if (floating.value) minimized.value = true;
}

function restoreWhiteboard(): void {
    minimized.value = false;
}

/** Depuis la fenêtre flottante (déjà enregistrée) : rouvre le tableau dans une fenêtre du navigateur. */
async function detachWhiteboard(orgId: string, boardId: string | null): Promise<boolean> {
    if (!whiteboardModuleOnFor(orgId)) return false;
    const ok = await openDetached(orgId, boardId);
    if (ok) {
        minimized.value = false;
        floating.value = null;
    }
    return ok;
}

function closeFloatingWhiteboard(): void {
    minimized.value = false;
    floating.value = null;
}

/** Module « Tableau blanc » éteint pour l'org : ferme sa fenêtre flottante et sa fenêtre détachée. Rend vrai si une était ouverte. */
function closeWhiteboardsOf(orgId: string): boolean {
    let closed = closeDetached(orgId);
    if (floating.value?.orgId === orgId) {
        closeFloatingWhiteboard();
        closed = true;
    }
    return closed;
}

export default function useWhiteboardLauncher() {
    return { floating, minimized, barInfo, openWhiteboard, detachWhiteboard, closeFloatingWhiteboard, minimizeWhiteboard, restoreWhiteboard, closeWhiteboardsOf, whiteboardModuleOnFor };
}
