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
import { openDetached } from '@/whiteboardWindow/detachedBridge';

export interface FloatingWhiteboard {
    orgId: string;
    boardId: string | null;
    /** Change à chaque demande d'ouverture (ramener au premier plan, autre tableau). */
    token: number;
}

const floating = ref<FloatingWhiteboard | null>(null);
let token = 0;

async function openWhiteboard(opts: { orgId: string; boardId?: string | null }): Promise<void> {
    const boardId = opts.boardId ?? null;
    if (isDesktopApp() && (await openDetached(opts.orgId, boardId))) return;
    floating.value = { orgId: opts.orgId, boardId, token: ++token };
}

/** Depuis la fenêtre flottante (déjà enregistrée) : rouvre le tableau dans une fenêtre du navigateur. */
async function detachWhiteboard(orgId: string, boardId: string | null): Promise<boolean> {
    const ok = await openDetached(orgId, boardId);
    if (ok) floating.value = null;
    return ok;
}

function closeFloatingWhiteboard(): void {
    floating.value = null;
}

export default function useWhiteboardLauncher() {
    return { floating, openWhiteboard, detachWhiteboard, closeFloatingWhiteboard };
}
