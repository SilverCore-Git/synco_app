import { computed, ref } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import {
    DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, isDarkPalette, isLightPalette,
    type DarkPalette, type LightPalette,
} from '@/assets/themePalettes';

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
 * `darkPalette` / `lightPalette` : palette de chaque thème (Graphite / Pierre par défaut).
 *   Sans défaut persisté : tant que l'utilisateur n'a rien choisi, il suit le défaut du moment.
 * `palettesLoaded` : vrai une fois les deux réglages lus sur le compte.
 */
export default function useTheme() {
    const { Item: theme } = useSettingsItem('theme', 'dark');
    const resolvedTheme = computed<'light' | 'dark'>(() => {
        const t = theme.value;
        if (t === 'auto') return systemDark.value ? 'dark' : 'light';
        // Sombre par défaut, y compris tant que le réglage n'est pas encore chargé (avant connexion).
        return t === 'light' ? 'light' : 'dark';
    });
    const { Item: darkRaw, isLoaded: darkLoaded } = useSettingsItem('darkPalette', undefined);
    const { Item: lightRaw, isLoaded: lightLoaded } = useSettingsItem('lightPalette', undefined);
    const darkPalette = computed<DarkPalette>({
        get: () => isDarkPalette(darkRaw.value) ? darkRaw.value : DEFAULT_DARK_PALETTE,
        set: (v) => { darkRaw.value = v; },
    });
    const lightPalette = computed<LightPalette>({
        get: () => isLightPalette(lightRaw.value) ? lightRaw.value : DEFAULT_LIGHT_PALETTE,
        set: (v) => { lightRaw.value = v; },
    });
    const palettesLoaded = computed(() => darkLoaded.value && lightLoaded.value);
    return { theme, resolvedTheme, darkPalette, lightPalette, palettesLoaded };
}
