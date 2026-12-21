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

import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';
import type { Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { settingsIcon, settingsNodeOf, settingsTrail } from './settings';
import { useSettingsNav, ORG_SETTINGS_PERMISSIONS } from '@/composables/useSettingsAccess';
import { usePermissions } from '@/composables/usePermissions';
import { openedOrg, isLittleScreen } from '@/assets/var';
import MobileBackBtn from '@/components/common/MobileBackBtn.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';
import useMotion from '@/composables/useMotion';

const route = useRoute();

// Animations coupées (Paramètres utilisateur › Apparence, ou le système) : plus aucune animation tant que les
// paramètres de l'organisation sont affichés. Sur <html>, pour toucher aussi ce qui est téléporté dans <body>
// (menus, Popup, ConfirmDelete, barre d'enregistrement). Règle dans style.css (.settings-motionless).
const { animationsEnabled } = useMotion();
watch(animationsEnabled, on => document.documentElement.classList.toggle('settings-motionless', !on), { immediate: true });
onBeforeUnmount(() => document.documentElement.classList.remove('settings-motionless'));
// Petit écran : transition choisie par OrgLayout selon que le panneau reste ouvert, s'ouvre ou se ferme.
const mobilePageTransition = inject<Ref<string>>('mobilePageTransition', ref(''));
const router = useRouter();

const orgId = computed(() => openedOrg.value?.id);
const { canAny, isLoaded } = usePermissions(orgId);
const { canOpenSettings, statsScopes, canSeeRoute, firstRoute, ctx: settingsCtx } = useSettingsNav(orgId);

// En-tête : l'icône de la section et le chemin dans le registre (ex. « Synco AI · Runtime »).
const setting = computed(() => {
    const node = settingsNodeOf(route.name);
    if (!node) return undefined;
    return { route: String(route.name), icon: settingsIcon(node, settingsCtx.value), name: settingsTrail(node).join(' · ') };
})

// Rejoué à chaque page : SettingsLayout n'est plus recréé en changeant de page (clé de vue d'OrgLayout).
watch([() => route.name, canOpenSettings, firstRoute, () => isLoaded(), statsScopes], () => {
    // En quittant les paramètres, la route change avant le démontage : rien à vérifier.
    if (!route.matched.some(r => r.name === 'OrgSettings')) return;
    // Au lancement, attendre les permissions de l'organisation : avant, can() répond « non » à tout, la page ouverte
    // paraissait interdite et l'on partait sur la première page visible (les statistiques, dont les portées arrivaient
    // parfois avant les permissions).
    if (!openedOrg.value || !isLoaded()) return;
    // Sans page de réglage, seules les statistiques peuvent ouvrir les paramètres : attendre leurs portées. De même
    // pour une page de statistiques ouverte au lancement.
    if (!statsScopes.value && (!canAny(ORG_SETTINGS_PERMISSIONS) || settingsNodeOf(route.name)?.permission === 'stats')) return;
    if (!canOpenSettings.value) return router.push({ name: 'OrgHome' });

    if (route.name === 'OrgSettings' || !canSeeRoute(route.name)) {
        if (firstRoute.value) router.push({ name: firstRoute.value, query: route.query });
        else router.push({ name: 'OrgHome' });
    }
}, { immediate: true });

</script>