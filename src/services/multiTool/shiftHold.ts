/**
 * Multi-outil : maintenir Maj seule fait monter une barre d'actions rapides (MultiToolBar.vue), la relâcher la range.
 *
 * Maj sert aussi à taper une majuscule, à étendre une sélection ou à faire un Maj+clic : la barre n'apparaît donc
 * qu'après un court maintien sans autre touche ni clic, et jamais quand la saisie se fait dans un champ, un éditeur
 * ou un tableau blanc (Maj y contraint le tracé). Toute autre touche ou un clic hors de la barre l'annule jusqu'au
 * prochain appui sur Maj.
 */
export interface ShiftKeyLike {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    isComposing?: boolean;
    repeat?: boolean;
}

interface TargetLike {
    closest?(selector: string): unknown;
    isContentEditable?: boolean;
    tagName?: string;
    type?: string;
}

export const HOLD_MS = 300;

/** Zones où Maj appartient à la saisie ou à l'outil sous le curseur. */
const OWNED = '.cm-editor, .monaco-editor, .ProseMirror, .excalidraw, select, [data-no-agent-shortcut]';
/** Champs de type bouton : Maj n'y tape rien. */
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image']);

export function isTypingTarget(target: unknown): boolean {
    const t = (target && typeof target === 'object' ? target : null) as TargetLike | null;
    if (!t) return false;
    if (t.isContentEditable) return true;
    const tag = t.tagName?.toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') return !NON_TEXT_INPUTS.has(String(t.type ?? 'text').toLowerCase());
    return typeof t.closest === 'function' && !!t.closest(OWNED);
}

export interface ShiftHoldOptions {
    onShow(): void;
    onHide(): void;
    holdMs?: number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (id: unknown) => void;
}

export interface ShiftHold {
    keydown(e: ShiftKeyLike, target: unknown): void;
    keyup(e: Pick<ShiftKeyLike, 'key'>): void;
    /** Clic n'importe où : dans la barre, on la laisse agir ; ailleurs, c'est un Maj+clic, on s'efface. */
    pointerdown(insideBar: boolean): void;
    /** Action lancée depuis la barre : elle se range et ne revient qu'au prochain appui sur Maj. */
    dismiss(): void;
    /** Fenêtre quittée ou onglet masqué : le relâchement de Maj peut ne jamais arriver, on repart de zéro. */
    reset(): void;
    readonly visible: boolean;
}

export function createShiftHold(opts: ShiftHoldOptions): ShiftHold {
    const holdMs = opts.holdMs ?? HOLD_MS;
    const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = opts.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
    let timer: unknown = null;
    let visible = false;
    /** Maj encore enfoncée mais le geste a été utilisé pour autre chose : rien jusqu'au prochain appui. */
    let spoiled = false;
    let shiftDown = false;

    const cancel = () => {
        if (timer !== null) { clearTimer(timer); timer = null; }
        if (visible) { visible = false; opts.onHide(); }
    };

    return {
        keydown(e, target) {
            if (e.key !== 'Shift') {
                // Majuscule, Maj+flèche, raccourci : Maj servait à autre chose.
                if (shiftDown) spoiled = true;
                cancel();
                return;
            }
            shiftDown = true;
            if (e.repeat || visible || timer !== null || spoiled) return;
            if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || isTypingTarget(target)) { spoiled = true; return; }
            timer = setTimer(() => {
                timer = null;
                visible = true;
                opts.onShow();
            }, holdMs);
        },
        keyup(e) {
            if (e.key !== 'Shift') return;
            shiftDown = false;
            spoiled = false;
            cancel();
        },
        pointerdown(insideBar) {
            if (insideBar) return;
            if (timer !== null || visible) spoiled = true;
            cancel();
        },
        dismiss() {
            spoiled = true;
            cancel();
        },
        reset() {
            shiftDown = false;
            spoiled = false;
            cancel();
        },
        get visible() { return visible; },
    };
}
