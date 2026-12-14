/**
 * « Téléportation » vers un réglage trouvé par la recherche des paramètres : ouvrir sa page, attendre que son bloc
 * `data-setting` soit rendu (changement de route, transition, données chargées), le faire défiler au centre et le
 * surligner un instant.
 */

import { isNavigationFailure, NavigationFailureType, type RouteLocationNormalizedLoaded, type Router } from 'vue-router';
import type { SettingsSearchEntry } from './settingsSearch';

const WAIT_MS = 3000;
const FLASH_CLASS = 'setting-flash';

/** Le bloc visible de l'ancre, hors page en train de sortir (pendant la transition, les deux pages coexistent). */
function findAnchor(anchor: string): HTMLElement | null {
    const candidates = document.querySelectorAll<HTMLElement>(`[data-setting="${CSS.escape(anchor)}"]`);
    for (const el of candidates) {
        if (el.closest('[class*="-leave-active"]')) continue;
        if (!el.getClientRects().length) continue;
        return el;
    }
    return null;
}

function waitForAnchor(anchor: string): Promise<HTMLElement | null> {
    const start = performance.now();
    return new Promise(resolve => {
        const tick = () => {
            const el = findAnchor(anchor);
            if (el) return resolve(el);
            if (performance.now() - start > WAIT_MS) return resolve(null);
            requestAnimationFrame(tick);
        };
        tick();
    });
}

function flash(el: HTMLElement) {
    el.classList.remove(FLASH_CLASS);
    void el.offsetWidth; // relance l'animation si on saute deux fois au même endroit
    el.classList.add(FLASH_CLASS);
    const done = () => el.classList.remove(FLASH_CLASS);
    el.addEventListener('animationend', done, { once: true });
    setTimeout(done, 2500); // animations coupées (classe motion-off) : pas d'animationend
}

/**
 * Ouvre la page du réglage puis l'amène à l'écran. Renvoie false si la navigation a été refusée
 * (modifications non enregistrées sur la page courante…) : on ne saute alors nulle part.
 */
async function revealSetting(
    entry: SettingsSearchEntry,
    router: Router,
    route: RouteLocationNormalizedLoaded,
    { smooth }: { smooth: boolean },
): Promise<boolean> {
    const failure = await router.push({ name: entry.route, query: { ...route.query, showView: '1' } });
    if (failure && !isNavigationFailure(failure, NavigationFailureType.duplicated)) return false;
    if (!entry.anchor) return true;

    const el = await waitForAnchor(entry.anchor);
    if (!el) return true; // bloc absent (chargement en échec, réservé au mode développeur…) : la page suffit

    el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    flash(el);
    return true;
}

export { revealSetting };
