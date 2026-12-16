<template>
  <!-- Gardé monté après la première ouverture : la fenêtre s'anime aussi à la fermeture (Transition interne). -->
  <WhiteboardFloating v-if="everOpened" />
</template>

<script setup lang="ts">
/**
 * Monté une fois dans App.vue, après le PIN (comme le dock Synco AI) : raccourci Ctrl/Cmd+Maj+B dans l'org ouverte,
 * fenêtre flottante du navigateur, thème propagé aux fenêtres détachées, et fin des fenêtres détachées quand la fenêtre
 * principale se ferme (plus rien ne les enregistrerait).
 */
import { defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { openedOrg, whiteboardEnabled } from '@/assets/var';
import useTheme from '@/composables/useTheme';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import { whiteboardShortcutAction } from '@/services/whiteboard/shortcut';
import { endAllDetached, setDetachedTheme } from '@/whiteboardWindow/detachedBridge';

// Chargé à la première ouverture seulement (Excalidraw et React restent hors du paquet principal).
const WhiteboardFloating = defineAsyncComponent(() => import('./WhiteboardFloating.vue'));

const { floating, openWhiteboard, closeWhiteboardsOf, whiteboardModuleOnFor } = useWhiteboardLauncher();
// Module éteint (réglages enregistrés ici ou ailleurs, panel admin) : aucune fenêtre de tableau ne reste affichée,
// ni celle de l'org ouverte ni la fenêtre flottante d'une autre org.
watch(() => openedOrg.value && !whiteboardEnabled.value ? openedOrg.value.id : null, (orgId) => { if (orgId) closeWhiteboardsOf(orgId); }, { immediate: true });
watch(() => floating.value && !whiteboardModuleOnFor(floating.value.orgId) ? floating.value.orgId : null, (orgId) => { if (orgId) closeWhiteboardsOf(orgId); }, { immediate: true });
const everOpened = ref(false);
watch(floating, (f) => { if (f) everOpened.value = true; }, { immediate: true });
const { resolvedTheme } = useTheme();
watch(resolvedTheme, (t) => setDetachedTheme(t), { immediate: true });

const onKeydown = (e: KeyboardEvent) => {
  if (whiteboardShortcutAction(e, e.target) !== 'open') return;
  const orgId = openedOrg.value?.id;
  // Module éteint : la touche garde son rôle habituel (barre des marque-pages du navigateur).
  if (!orgId || !whiteboardEnabled.value) return;
  e.preventDefault();
  void openWhiteboard({ orgId });
};

const onUnload = () => endAllDetached();

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('pagehide', onUnload);
});
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('pagehide', onUnload);
});
</script>
