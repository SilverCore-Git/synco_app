// Palettes de couleur des thèmes sombre et clair (Réglages > Apparence).
// Les couleurs vivent dans style.css ; ici, seulement la liste des palettes et leur
// pose sur <html> (data-dark-palette / data-light-palette).
//
// Le dernier choix est recopié dans localStorage : la fenêtre principale l'applique
// avant que les réglages du compte ne soient chargés (pas de saut de couleur), et les
// fenêtres annexes (appel entrant, tableau blanc détaché), qui partagent l'origine,
// le suivent en direct via l'événement `storage`.

export type DarkPalette = 'graphite' | 'sapin' | 'ardoise' | 'brume' | 'noir';
export type LightPalette = 'pierre' | 'sauge' | 'nuage' | 'lichen' | 'blanc';

export interface PaletteOption<T extends string> {
    id: T;
    label: string;
    hint: string;
}

export const DEFAULT_DARK_PALETTE: DarkPalette = 'graphite';
export const DEFAULT_LIGHT_PALETTE: LightPalette = 'pierre';

export const DARK_PALETTES: readonly PaletteOption<DarkPalette>[] = [
    { id: 'graphite', label: 'Graphite', hint: 'Gris neutres' },
    { id: 'sapin', label: 'Sapin', hint: 'Gris teintés de vert' },
    { id: 'ardoise', label: 'Ardoise', hint: 'Bleu-gris lumineux' },
    { id: 'brume', label: 'Brume', hint: 'Gris moyen, le plus clair' },
    { id: 'noir', label: 'Noir', hint: 'Noir pur, écrans OLED' },
];

export const LIGHT_PALETTES: readonly PaletteOption<LightPalette>[] = [
    { id: 'pierre', label: 'Pierre', hint: 'Gris neutres' },
    { id: 'sauge', label: 'Sauge', hint: 'Teinte sauge' },
    { id: 'nuage', label: 'Nuage', hint: 'Gris-bleu froid' },
    { id: 'lichen', label: 'Lichen', hint: 'Le plus soutenu' },
    { id: 'blanc', label: 'Blanc', hint: 'Cartes blanc pur' },
];

export const isDarkPalette = (v: unknown): v is DarkPalette =>
    typeof v === 'string' && DARK_PALETTES.some((p) => p.id === v);
export const isLightPalette = (v: unknown): v is LightPalette =>
    typeof v === 'string' && LIGHT_PALETTES.some((p) => p.id === v);

const STORAGE_KEY = 'synco.palettes';

function readStored(): { dark: DarkPalette; light: LightPalette } {
    let raw: unknown = null;
    try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'); } catch { raw = null; }
    const obj = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
    return {
        dark: isDarkPalette(obj.dark) ? obj.dark : DEFAULT_DARK_PALETTE,
        light: isLightPalette(obj.light) ? obj.light : DEFAULT_LIGHT_PALETTE,
    };
}

function setAttributes(dark: DarkPalette, light: LightPalette): void {
    const root = document.documentElement;
    root.dataset.darkPalette = dark;
    root.dataset.lightPalette = light;
}

/** Pose les palettes et retient le choix pour le prochain démarrage et les fenêtres annexes. */
export function applyPalettes(dark: DarkPalette, light: LightPalette): void {
    setAttributes(dark, light);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ dark, light })); } catch { /* stockage indisponible */ }
}

/** Applique le dernier choix connu, puis suit ceux faits dans une autre fenêtre. */
export function followStoredPalettes(): void {
    const { dark, light } = readStored();
    setAttributes(dark, light);
    window.addEventListener('storage', (e) => {
        if (e.key !== STORAGE_KEY) return;
        const next = readStored();
        setAttributes(next.dark, next.light);
    });
}
