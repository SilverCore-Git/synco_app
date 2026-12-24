<template>

    <div class="space-y-10 max-w-3xl">

        <div>
            <h3 class="text-2xl font-black text-(--text) mb-1">Apparence</h3>
            <p class="text-sm text-(--text2)">Le thème, les animations et ce que Synco montre de vous à l'écran.</p>
        </div>

        <!-- THÈME : chaque carte dessine Synco dans ce thème, avec ses vraies couleurs. -->
        <section class="space-y-4" aria-labelledby="appearance-theme">
            <div class="flex items-baseline justify-between gap-4 flex-wrap">
                <h4 id="appearance-theme" class="text-base font-bold text-(--text)">Thème</h4>
                <p class="text-sm text-(--text2)">
                    Affiché en ce moment : <span class="text-(--text) font-semibold">{{ resolvedTheme === 'dark' ? 'sombre' : 'clair' }}</span>
                </p>
            </div>

            <div role="radiogroup" aria-labelledby="appearance-theme" class="grid grid-cols-3 gap-2 sm:gap-4">
                <button
                    v-for="option in themeOptions"
                    :key="option.value"
                    type="button"
                    role="radio"
                    :aria-checked="theme === option.value"
                    class="theme-card"
                    :class="{ selected: theme === option.value }"
                    @click="theme = option.value"
                >
                    <span class="theme-preview" :class="`preview-${option.value}`" aria-hidden="true">
                        <ThemeMiniPreview
                            v-for="half in option.halves"
                            :key="half"
                            class="preview-half"
                            :class="half"
                            :palette="half === 'dark' ? `dark-${darkPalette}` : `light-${lightPalette}`"
                        />
                    </span>

                    <span class="flex items-center justify-between gap-2 w-full px-1">
                        <span class="text-left">
                            <span class="block font-bold text-(--text)">{{ option.label }}</span>
                            <span class="hidden sm:block text-xs text-(--text2) mt-0.5">{{ option.hint }}</span>
                        </span>
                        <span class="check" aria-hidden="true">
                            <i class="bi bi-check-lg" />
                        </span>
                    </span>
                </button>
            </div>

            <!-- PALETTES : une par thème, choisies indépendamment. -->
            <div v-for="group in paletteGroups" :key="group.theme" class="space-y-3 pt-2">
                <div class="flex items-baseline justify-between gap-4 flex-wrap">
                    <h5 :id="`appearance-palette-${group.theme}`" class="text-sm font-bold text-(--text)">{{ group.title }}</h5>
                    <p v-if="resolvedTheme === group.theme" class="text-xs text-(--text2)">Utilisée en ce moment</p>
                </div>
                <div role="radiogroup" :aria-labelledby="`appearance-palette-${group.theme}`" class="grid grid-cols-3 sm:grid-cols-5 gap-2 sm:gap-3">
                    <button
                        v-for="p in group.options"
                        :key="p.id"
                        type="button"
                        role="radio"
                        :aria-checked="group.current === p.id"
                        class="palette-card"
                        :class="{ selected: group.current === p.id }"
                        @click="group.select(p.id)"
                    >
                        <span class="palette-preview">
                            <ThemeMiniPreview :palette="`${group.theme}-${p.id}`" />
                        </span>
                        <span class="flex items-center justify-between gap-1 w-full px-0.5">
                            <span class="text-left min-w-0">
                                <span class="block text-sm font-bold text-(--text) truncate">
                                    {{ p.label }}<span v-if="p.id === group.defaultId" class="font-normal text-(--text2)"> · par défaut</span>
                                </span>
                                <span class="block text-xs text-(--text2) truncate">{{ p.hint }}</span>
                            </span>
                            <span class="check small" aria-hidden="true">
                                <i class="bi bi-check-lg" />
                            </span>
                        </span>
                    </button>
                </div>
            </div>
        </section>

        <!-- AFFICHAGE -->
        <section class="space-y-4" aria-labelledby="appearance-display">
            <h4 id="appearance-display" class="text-base font-bold text-(--text)">Affichage</h4>

            <div class="settings-panel">
                <SettingToggleRow
                    :model-value="animations !== false"
                    @update:model-value="animations = $event"
                    icon="bi bi-stars"
                    title="Animations"
                    description="Ouverture, réduction et fermeture fluides des fenêtres et des menus."
                    :disabled="systemReduced"
                >
                    <template v-if="systemReduced" #extra>
                        <p class="text-sm text-amber-500 flex items-start gap-2">
                            <i class="bi bi-info-circle-fill mt-0.5" aria-hidden="true" />
                            Votre système demande de réduire les animations : elles restent coupées tant que ce réglage y est actif.
                        </p>
                    </template>
                </SettingToggleRow>

                <SettingToggleRow
                    v-model="privacyMode"
                    icon="bi bi-incognito"
                    title="Mode confidentialité"
                    description="Ne montre que l'initiale des noms, pratique pour partager son écran."
                >
                    <template #extra>
                        <div class="privacy-preview" aria-live="polite">
                            <img :src="user?.avatarUrl || defaultAvatar(displayName)" alt="" class="w-7 h-7 rounded-full object-cover shrink-0" />
                            <span class="font-bold text-(--text) shrink-0">{{ privacyMode ? initialOf(displayName) : displayName }}</span>
                            <span class="text-xs text-(--text2)">{{ privacyMode ? 'tel que les autres noms apparaissent maintenant' : 'activez pour voir le rendu' }}</span>
                        </div>
                    </template>
                </SettingToggleRow>
            </div>
        </section>

        <!-- INTÉGRATIONS (application de bureau seulement) -->
        <section v-if="discordPresenceAvailable" class="space-y-4" aria-labelledby="appearance-integrations">
            <h4 id="appearance-integrations" class="text-base font-bold text-(--text)">Intégrations</h4>
            <div class="settings-panel">
                <SettingToggleRow
                    v-model="discordPresence"
                    icon="bi bi-discord"
                    title="Statut Discord"
                    description="Affiche « Sur Synco » ou « En appel vocal » sur votre profil Discord, sans jamais nommer l'organisation ni le salon."
                />
            </div>
        </section>

        <!-- AVANCÉ -->
        <section class="space-y-4" aria-labelledby="appearance-advanced">
            <h4 id="appearance-advanced" class="text-base font-bold text-(--text)">Avancé</h4>
            <div class="settings-panel">
                <SettingToggleRow
                    v-model="devMode"
                    icon="bi bi-code-slash"
                    title="Mode développeur"
                    description="Affiche les identifiants techniques et les options avancées dans les menus."
                />
            </div>
        </section>

    </div>

</template>

<script setup lang="ts">

import { computed } from 'vue';
import useTheme, { type ThemeSetting } from '@/composables/useTheme';
import useMotion from '@/composables/useMotion';
import useSettingsItem from '@/composables/useSettingsItem';
import { discordPresenceAvailable, useDiscordPresenceSetting } from '@/composables/useDiscordPresence';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { user } from '@/assets/var';
import SettingToggleRow from './SettingToggleRow.vue';
import ThemeMiniPreview from './ThemeMiniPreview.vue';
import {
    DARK_PALETTES, LIGHT_PALETTES, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE,
    isDarkPalette, isLightPalette, type PaletteOption,
} from '@/assets/themePalettes';

const { theme, resolvedTheme, darkPalette, lightPalette } = useTheme();
const { animations, systemReduced } = useMotion();
const { Item: devMode } = useSettingsItem('devMode', false);
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const discordPresence = useDiscordPresenceSetting();

const themeOptions: { value: ThemeSetting; label: string; hint: string; halves: string[] }[] = [
    { value: 'auto', label: 'Auto', hint: 'Suit le réglage du système', halves: ['dark', 'light'] },
    { value: 'dark', label: 'Sombre', hint: 'Pour le soir et les pièces sombres', halves: ['dark'] },
    { value: 'light', label: 'Clair', hint: 'Lisible en plein jour', halves: ['light'] },
];

interface PaletteGroup {
    theme: 'dark' | 'light';
    title: string;
    options: readonly PaletteOption<string>[];
    current: string;
    defaultId: string;
    select: (id: string) => void;
}
const paletteGroups = computed<PaletteGroup[]>(() => [
    {
        theme: 'dark', title: 'Palette du thème sombre', options: DARK_PALETTES,
        current: darkPalette.value, defaultId: DEFAULT_DARK_PALETTE,
        select: (id) => { if (isDarkPalette(id)) darkPalette.value = id; },
    },
    {
        theme: 'light', title: 'Palette du thème clair', options: LIGHT_PALETTES,
        current: lightPalette.value, defaultId: DEFAULT_LIGHT_PALETTE,
        select: (id) => { if (isLightPalette(id)) lightPalette.value = id; },
    },
]);

const displayName = computed(() => user.value?.name || `${user.value?.firstName ?? ''} ${user.value?.lastName ?? ''}`.trim() || 'Vous');
const initialOf = (name: string) => name.charAt(0).toUpperCase();

</script>

<style scoped>

.settings-panel {
    background: var(--bg2);
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    overflow: hidden;
}

/* --- Cartes de thème --- */
.theme-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 10px 10px 14px;
    border-radius: 1rem;
    border: 2px solid var(--border-color);
    background: var(--bg2);
    cursor: pointer;
    transition: border-color .2s ease, transform .2s ease;
}
.theme-card:hover {
    border-color: color-mix(in srgb, var(--text) 25%, transparent);
    transform: translateY(-2px);
}
.theme-card:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
.theme-card.selected {
    border-color: var(--primary);
}

.check {
    flex: none;
    width: 22px;
    height: 22px;
    border-radius: 999px;
    display: grid;
    place-items: center;
    font-size: 14px;
    border: 2px solid var(--border-color);
    color: transparent;
    transition: all .2s ease;
}
.theme-card.selected .check {
    background: var(--primary);
    border-color: var(--primary);
    color: #fff;
}

/* Vignette : une mini fenêtre Synco (rail des orgs, liste des salons, discussion). */
.theme-preview {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10;
    border-radius: .65rem;
    overflow: hidden;
    border: 1px solid var(--border-color);
}
/* Auto : la diagonale coupe la même fenêtre en sombre et en clair. */
.preview-auto .preview-half.light {
    clip-path: polygon(62% 0, 100% 0, 100% 100%, 38% 100%);
}

/* --- Palettes --- */
.palette-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 6px 6px 8px;
    border-radius: .85rem;
    border: 2px solid var(--border-color);
    background: var(--bg2);
    cursor: pointer;
    min-width: 0;
    transition: border-color .2s ease, transform .2s ease;
}
.palette-card:hover {
    border-color: color-mix(in srgb, var(--text) 25%, transparent);
    transform: translateY(-2px);
}
.palette-card:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
.palette-card.selected { border-color: var(--primary); }
.palette-card.selected .check {
    background: var(--primary);
    border-color: var(--primary);
    color: #fff;
}
.palette-preview {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10;
    border-radius: .5rem;
    overflow: hidden;
    border: 1px solid var(--border-color);
}
.check.small { width: 18px; height: 18px; font-size: 12px; }

/* --- Aperçu du mode confidentialité --- */
.privacy-preview {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: .75rem;
    background: var(--bg);
    border: 1px solid var(--border-color);
    max-width: 100%;
    width: fit-content;
}

@media (max-width: 640px) {
    .theme-card { padding: 6px 6px 10px; gap: 8px; border-radius: .85rem; }
    .check { width: 18px; height: 18px; font-size: 12px; }
}

:global(html.motion-off) .theme-card,
:global(html.motion-off) .palette-card,
:global(html.motion-off) .check {
    transition: none;
}
:global(html.motion-off) .theme-card:hover,
:global(html.motion-off) .palette-card:hover {
    transform: none;
}

</style>
