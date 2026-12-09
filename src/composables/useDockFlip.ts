import type { Ref } from 'vue';

/**
 * Animations des docks bas-droite (FLIP), sur le modèle du dock des tâches (TaskPanelDock) : on mesure chaque
 * élément avant que Vue ne mette le DOM à jour, puis après, et on anime l'écart.
 *
 *  - même forme, autre place  → glissement ;
 *  - barre ↔ panneau, ou panneau agrandi / remis à sa taille → une forme se déforme de l'une à l'autre ;
 *  - nouveau                  → entrée depuis le bas ;
 *  - disparu                  → sa forme s'efface sur place, vers le bas.
 *
 * Les éléments portent `data-dock-key` (identité) et `data-kind` (`bar` ou `panel`). L'appelant ne lance
 * `capture` / `play` que si les animations sont permises (`useMotion().animationsEnabled`).
 */

export const DOCK_DURATION = 340;
export const DOCK_EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

export interface DockSnapshot { rect: DOMRect; kind: string; radius: string }

export function useDockFlip(root: Ref<HTMLElement | null>, zIndex = 1501) {
    const elements = (): HTMLElement[] => Array.from(root.value?.querySelectorAll<HTMLElement>('[data-dock-key]') ?? []);

    function capture(): Map<string, DockSnapshot> {
        const map = new Map<string, DockSnapshot>();
        for (const el of elements()) {
            map.set(el.dataset.dockKey!, { rect: el.getBoundingClientRect(), kind: el.dataset.kind!, radius: getComputedStyle(el).borderRadius });
        }
        return map;
    }

    /** Boîte aux couleurs du dock qui passe d'un rectangle à l'autre, pendant que le vrai élément reste masqué. */
    function morph(from: DockSnapshot, to: DOMRect, toRadius: string): Promise<void> {
        const ghost = document.createElement('div');
        Object.assign(ghost.style, {
            position: 'fixed', left: '0', top: '0', background: 'var(--bg)', border: '1px solid var(--border-color)',
            boxShadow: '0 18px 50px rgba(0, 0, 0, 0.35)', zIndex: String(zIndex), pointerEvents: 'none',
        });
        document.body.appendChild(ghost);
        const frame = (r: DOMRect, radius: string) => ({ width: `${r.width}px`, height: `${r.height}px`, transform: `translate(${r.left}px, ${r.top}px)`, borderRadius: radius });
        return ghost.animate([frame(from.rect, from.radius), frame(to, toRadius)], { duration: DOCK_DURATION, easing: DOCK_EASE })
            .finished.then(() => ghost.remove(), () => ghost.remove());
    }

    function fadeOut(prev: DockSnapshot): void {
        const ghost = document.createElement('div');
        Object.assign(ghost.style, {
            position: 'fixed', left: `${prev.rect.left}px`, top: `${prev.rect.top}px`, width: `${prev.rect.width}px`, height: `${prev.rect.height}px`,
            borderRadius: prev.radius, background: 'var(--bg)', border: '1px solid var(--border-color)', zIndex: String(zIndex - 2),
            pointerEvents: 'none', transformOrigin: 'bottom right',
        });
        document.body.appendChild(ghost);
        ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(16px) scale(0.96)' }], { duration: 220, easing: 'ease-in' })
            .finished.then(() => ghost.remove(), () => ghost.remove());
    }

    function play(before: Map<string, DockSnapshot>): void {
        const present = new Set(elements().map(el => el.dataset.dockKey));
        // Un panneau qui disparaît pendant qu'un autre apparaît (brouillon devenu conversation, autre
        // conversation ouverte à sa place) : l'un se déforme en l'autre.
        let replaced = [...before].find(([key, snap]) => snap.kind === 'panel' && !present.has(key));

        for (const el of elements()) {
            const key = el.dataset.dockKey!;
            const kind = el.dataset.kind!;
            let prev = before.get(key);
            if (!prev && kind === 'panel' && replaced) {
                prev = replaced[1];
                before.delete(replaced[0]);
                replaced = undefined;
            }
            const rect = el.getBoundingClientRect();
            if (!prev) {
                el.style.transformOrigin = 'bottom right';
                el.animate(
                    kind === 'panel'
                        ? [{ opacity: 0, transform: 'translateY(24px) scale(0.94)' }, { opacity: 1, transform: 'none' }]
                        : [{ opacity: 0, transform: 'translateY(10px) scale(0.96)' }, { opacity: 1, transform: 'none' }],
                    { duration: DOCK_DURATION, easing: DOCK_EASE },
                );
            } else if (prev.kind !== kind || Math.abs(prev.rect.width - rect.width) > 2 || Math.abs(prev.rect.height - rect.height) > 2) {
                el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: DOCK_DURATION });
                void morph(prev, rect, getComputedStyle(el).borderRadius).then(() => {
                    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
                });
            } else {
                const dx = prev.rect.left - rect.left;
                const dy = prev.rect.top - rect.top;
                if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: DOCK_DURATION, easing: DOCK_EASE });
            }
        }
        for (const [key, prev] of before) if (!present.has(key)) fadeOut(prev);
    }

    return { capture, play };
}
