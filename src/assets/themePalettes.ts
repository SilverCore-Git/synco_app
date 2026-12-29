// Thèmes de couleur (Réglages > Apparence). Chaque thème a une version sombre et une
// version claire ; le mode sombre/clair/auto se choisit à part (useTheme). Les couleurs
// vivent dans style.css ; ici, seulement la liste des thèmes et leur pose sur <html>
// (data-palette).
//
// Le dernier choix est recopié dans localStorage : la fenêtre principale l'applique
// avant que les réglages du compte ne soient chargés (pas de saut de couleur), et les
// fenêtres annexes (appel entrant, tableau blanc détaché), qui partagent l'origine,
// le suivent en direct via l'événement `storage`.

export type Palette = 'pierre' | 'sauge' | 'ardoise' | 'brume' | 'classique';

export interface PaletteOption {
    id: Palette;
    label: string;
    hint: string;
}

export const DEFAULT_PALETTE: Palette = 'pierre';

export const PALETTES: readonly PaletteOption[] = [
    { id: 'pierre', label: 'Pierre', hint: 'Gris neutres' },
    { id: 'sauge', label: 'Sauge', hint: 'Gris teintés de vert' },
    { id: 'ardoise', label: 'Ardoise', hint: 'Gris-bleu froid' },
    { id: 'brume', label: 'Brume', hint: 'Contrastes doux' },
    { id: 'classique', label: 'Classique', hint: 'Noir pur et blanc pur' },
];

export const isPalette = (v: unknown): v is Palette =>
    typeof v === 'string' && PALETTES.some((p) => p.id === v);

const STORAGE_KEY = 'synco.palette';

function readStored(): Palette {
    let raw: string | null = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch { raw = null; }
    return isPalette(raw) ? raw : DEFAULT_PALETTE;
}

function setAttribute(palette: Palette): void {
    document.documentElement.dataset.palette = palette;
}

/** Pose le thème et retient le choix pour le prochain démarrage et les fenêtres annexes. */
export function applyPalette(palette: Palette): void {
    setAttribute(palette);
    try { localStorage.setItem(STORAGE_KEY, palette); } catch { /* stockage indisponible */ }
}

/** Applique le dernier choix connu, puis suit ceux faits dans une autre fenêtre. */
export function followStoredPalette(): void {
    setAttribute(readStored());
    window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) setAttribute(readStored());
    });
}
