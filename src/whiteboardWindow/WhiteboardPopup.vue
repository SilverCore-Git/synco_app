<template>
  <div class="h-screen w-screen overflow-hidden bg-(--bg) text-(--text)">
    <PersonalBoard
      v-if="controller"
      :controller="controller"
      :theme="controller.theme.value"
      :movable="desktop"
      @dragstart="startDragging"
      :read-only="controller.ended.value"
    >
      <template v-if="desktop" #actions>
        <button type="button" class="br-btn" title="Réduire" aria-label="Réduire la fenêtre" @click="win('minimize')"><i class="bi bi-dash-lg" aria-hidden="true"></i></button>
        <button type="button" class="br-btn" title="Agrandir" aria-label="Agrandir la fenêtre" @click="win('toggleMaximize')"><i class="bi bi-square" aria-hidden="true"></i></button>
        <button type="button" class="br-btn hover:text-red-500!" title="Fermer" aria-label="Fermer la fenêtre" @click="closeWindow"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
      </template>
    </PersonalBoard>

    <!-- Fenêtre Tauri sans cadre : bords et coins redimensionnent par le système (startResizeDragging). -->
    <template v-if="desktop">
      <div v-for="(dir, k) in EDGES" :key="k" class="rz" :class="`rz-${k}`" aria-hidden="true" @pointerdown.prevent="resize(dir)"></div>
    </template>

    <div v-else class="h-full flex flex-col items-center justify-center gap-3 p-8 text-center">
      <i class="bi bi-easel text-4xl text-(--primary)" aria-hidden="true"></i>
      <p class="max-w-sm text-sm">{{ orphanMessage }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Fenêtre de tableau blanc détachée. Tout ce qui touche au réseau et aux clés se fait dans la fenêtre principale :
 * ici, le contrôleur distant (remoteController.ts) relaie la liste, les scènes et les commandes.
 */
import { onMounted, onUnmounted, shallowRef, watch } from 'vue';
import isDesktopApp from '@/assets/isDesktopApp';
import PersonalBoard from '@/components/whiteboard/PersonalBoard.vue';
import { createRemoteBoardController, type RemoteBoardController } from './remoteController';
import { popupPortBrowser, popupPortTauri } from './ports';

const desktop = isDesktopApp();
const EDGES = { n: 'North', s: 'South', e: 'East', w: 'West', ne: 'NorthEast', nw: 'NorthWest', se: 'SouthEast', sw: 'SouthWest' } as const;
type Dir = (typeof EDGES)[keyof typeof EDGES];
async function resize(dir: Dir) {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startResizeDragging(dir).catch(() => undefined);
}
const controller = shallowRef<RemoteBoardController | null>(null);
const orphanMessage = 'Ce tableau blanc s’ouvre depuis Synco : bouton « Tableau blanc » de l’accueil, ou Ctrl+Maj+B.';
let openerPoll: number | undefined;
let unlistenResized: (() => void) | undefined;

const applyTheme = (theme: 'light' | 'dark') => {
  document.body.classList.toggle('dark', theme === 'dark');
  document.body.classList.toggle('light', theme === 'light');
};

async function win(action: 'minimize' | 'toggleMaximize' | 'close') {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow()[action]();
}

/** Barre du haut tirée (après le seuil de PersonalBoard) : le système déplace la fenêtre sans cadre. */
async function startDragging() {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().startDragging().catch(() => undefined);
}

function closeWindow() {
  controller.value?.closing();
  if (desktop) void win('close');
  else window.close();
}

const onBeforeUnload = () => controller.value?.closing();

onMounted(async () => {
  const theme = window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  applyTheme(theme);
  let port;
  if (desktop) {
    port = await popupPortTauri();
  } else {
    const opener = window.opener as Window | null;
    // Ouverte à la main (adresse collée, onglet restauré) : rien à afficher sans la fenêtre principale.
    if (!opener || opener.closed) return;
    try {
      if (opener.location.origin !== location.origin) return;
    } catch {
      return;
    }
    port = popupPortBrowser(opener);
    openerPoll = window.setInterval(() => {
      if (opener.closed && controller.value && !controller.value.ended.value) {
        controller.value.ended.value = true;
        controller.value.state.status = 'error';
        controller.value.state.error = 'La fenêtre principale de Synco a été fermée : ce tableau n’est plus enregistré. Rouvrez-le depuis Synco.';
      }
    }, 2000);
  }
  const c = createRemoteBoardController(port, theme);
  controller.value = c;
  watch(() => c.theme.value, applyTheme, { immediate: true });
  watch(() => c.state.title, (t) => { document.title = t ? `${t} · Tableau blanc` : 'Tableau blanc'; }, { immediate: true });
  window.addEventListener('beforeunload', onBeforeUnload);
  if (desktop) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const appWindow = getCurrentWindow();
    // Fermeture par le système : la dernière scène part avant que la fenêtre ne disparaisse.
    await appWindow.onCloseRequested(() => { controller.value?.closing(); });
    // Agrandie ou plein écran : angles droits, comme la fenêtre principale (topBar.vue).
    const syncMaximized = async () => {
      const m = (await appWindow.isMaximized()) || (await appWindow.isFullscreen());
      document.documentElement.classList.toggle('window-maximized', m);
    };
    await syncMaximized();
    unlistenResized = await appWindow.onResized(() => { void syncMaximized(); });
  }
});

onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload);
  if (openerPoll) window.clearInterval(openerPoll);
  unlistenResized?.();
  controller.value?.dispose();
});
</script>

<style scoped>
.rz { position: fixed; z-index: 50; }
.rz-n, .rz-s { left: 12px; right: 12px; height: 5px; cursor: ns-resize; }
.rz-e, .rz-w { top: 12px; bottom: 12px; width: 5px; cursor: ew-resize; }
.rz-n { top: 0; } .rz-s { bottom: 0; } .rz-e { right: 0; } .rz-w { left: 0; }
.rz-ne, .rz-nw, .rz-se, .rz-sw { width: 12px; height: 12px; }
.rz-ne { top: 0; right: 0; cursor: nesw-resize; } .rz-sw { bottom: 0; left: 0; cursor: nesw-resize; }
.rz-nw { top: 0; left: 0; cursor: nwse-resize; } .rz-se { bottom: 0; right: 0; cursor: nwse-resize; }
</style>
