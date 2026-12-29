import { computed, ref } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import { DEFAULT_PALETTE, isPalette, type Palette } from '@/assets/themePalettes';

export type ThemeSetting = 'auto' | 'light' | 'dark';

// Thème de l'OS (prefers-color-scheme), suivi en direct : un changement du réglage système
// (ou le passage automatique jour/nuit) est répercuté sans recharger l'app.
const mql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
const systemDark = ref<boolean>(mql ? mql.matches : true);
mql?.addEventListener('change', (e) => { systemDark.value = e.matches; });

/**
 * `theme`         : réglage choisi par l'utilisateur ('auto' | 'light' | 'dark'), persisté.
 * `resolvedTheme` : thème réellement appliqué ('light' | 'dark'), 'auto' suivant l'OS.
 * `palette`       : thème de couleur (Pierre par défaut), décliné en sombre et en clair.
 *   Sans défaut persisté : tant que l'utilisateur n'a rien choisi, il suit le défaut du moment.
 * `paletteLoaded` : vrai une fois le réglage lu sur le compte.
 */
export default function useTheme() {
    const { Item: theme } = useSettingsItem('theme', 'dark');
    const resolvedTheme = computed<'light' | 'dark'>(() => {
        const t = theme.value;
        if (t === 'auto') return systemDark.value ? 'dark' : 'light';
        // Sombre par défaut, y compris tant que le réglage n'est pas encore chargé (avant connexion).
        return t === 'light' ? 'light' : 'dark';
    });
    const { Item: paletteRaw, isLoaded: paletteLoaded } = useSettingsItem('palette', undefined);
    const palette = computed<Palette>({
        get: () => isPalette(paletteRaw.value) ? paletteRaw.value : DEFAULT_PALETTE,
        set: (v) => { paletteRaw.value = v; },
    });
    return { theme, resolvedTheme, palette, paletteLoaded };
}
