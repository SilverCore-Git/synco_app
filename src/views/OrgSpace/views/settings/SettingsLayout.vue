<template>

    <div v-if="canOpenSettings" class="flex flex-col h-full bg-(--bg) relative overflow-hidden w-full">
        
        <header 
            class="min-h-14 flex items-center px-4 border-b border-(--border-color) bg-(--bg2) backdrop-blur-md z-10"
        >

            <div class="flex items-center gap-2">

                <MobileBackBtn />

                <!-- L'en-tête reste en place d'un onglet à l'autre : seuls l'icône et le titre se relaient -->
                <Transition name="title-swap" mode="out-in">
                    <div :key="setting?.route" class="flex items-center gap-2">
                        <i class="bi text-2xl text-(--text2)" :class="setting?.icon" />
                        <h2 class="font-bold text-(--text) tracking-wide lowercase">
                            {{ setting?.name }}
                        </h2>
                    </div>
                </Transition>
                
            </div>

            <div class="ml-auto flex items-center gap-4 text-(--text2)">
                <UsersBarToggle />
            </div>

        </header>

        <!-- flex-1 min-h-0 (et non h-full) : sous l'en-tête, h-full dépassait de sa hauteur vers le bas.
             overflow-clip : chaque page défile dans son propre <main> ; le cadre ne défile jamais, même sous un
             focus ou un scrollIntoView (sinon double défilement et vide sous la page). -->
        <main class="flex-1 min-h-0 w-full overflow-clip bg-(--bg3) relative">
            <RouterView v-slot="{ Component }">
                <Transition :name="isLittleScreen ? mobilePageTransition : 'view-swap'">
                    <component :is="Component" :key="route.name" />
                </Transition>
            </RouterView>
        </main>

    </div>

</template>

<script lang="ts" setup>

import { computed, inject, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { settingOfRoute, settingsViews, STATS_SETTINGS_ROUTE, type settingsView } from './settings';
import { useSettingsAccess, ORG_SETTINGS_PERMISSIONS } from '@/composables/useSettingsAccess';
import { usePermissions } from '@/composables/usePermissions';
import { openedOrg, isLittleScreen } from '@/assets/var';
import MobileBackBtn from '@/components/common/MobileBackBtn.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';

const route = useRoute();
// Petit écran : transition choisie par OrgLayout selon que le panneau reste ouvert, s'ouvre ou se ferme.
const mobilePageTransition = inject<Ref<string>>('mobilePageTransition', ref(''));
const router = useRouter();

const orgId = computed(() => openedOrg.value?.id);
const { canAny, can } = usePermissions(orgId);
const { canOpenSettings, canSeeStats, statsScopes } = useSettingsAccess(orgId);
const canSeeView = (view: settingsView) => (view.route === STATS_SETTINGS_ROUTE ? canSeeStats.value : can(view.permission));


// Une sous-page (Synco AI › Runtime) garde l'icône de son entrée et ajoute son nom au titre.
const setting = computed(() => {
    const found = settingOfRoute(route.name);
    if (!found) return undefined;
    return { ...found.view, route: String(route.name), name: found.child ? `${found.view.name} · ${found.child.name}` : found.view.name };
})

// Rejoué à chaque onglet : SettingsLayout n'est plus recréé en changeant d'onglet (clé de vue d'OrgLayout).
watch([() => route.name, canOpenSettings], () => {
    // En quittant les paramètres, la route change avant le démontage : rien à vérifier.
    if (!route.matched.some(r => r.name === 'OrgSettings')) return;
    // Sans onglet de réglage, seules les statistiques peuvent ouvrir les paramètres : attendre leurs portées.
    if (!canAny(ORG_SETTINGS_PERMISSIONS) && !statsScopes.value) return;
    if (!canOpenSettings.value) return router.push({ name: 'OrgHome' });

    if (route.name === 'OrgSettings') {
        const firstAllowedSetting = settingsViews.find(canSeeView);
        if (!firstAllowedSetting) return router.push({ name: 'OrgHome' });
        router.push({ name: firstAllowedSetting.route, query: route.query });
    } else {
        if (setting.value && !canSeeView(setting.value)) {
            const firstAllowedSetting = settingsViews.find(canSeeView);
            if (firstAllowedSetting) router.push({ name: firstAllowedSetting.route, query: route.query });
            else router.push({ name: 'OrgHome' });
        }
    }
}, { immediate: true });

</script>