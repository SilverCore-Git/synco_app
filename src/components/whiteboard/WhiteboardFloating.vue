<template>
  <div
    v-if="controller"
    class="wb-floating br-card flex flex-col"
    :class="{ 'is-max': maximized, 'is-moving': moving }"
    :style="maximized ? undefined : { left: `${geo.x}px`, top: `${geo.y}px`, width: `${geo.w}px`, height: `${geo.h}px` }"
    role="dialog"
    aria-label="Tableau blanc"
  >
    <PersonalBoard :controller="controller" @dragstart="startMove">
      <template #actions>
        <button type="button" class="br-btn" title="Ouvrir dans une fenêtre séparée" aria-label="Détacher dans une fenêtre séparée" @click="detach"><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></button>
        <button type="button" class="br-btn" :title="maximized ? 'Taille normale' : 'Agrandir'" :aria-label="maximized ? 'Taille normale' : 'Agrandir'" @click="maximized = !maximized">
          <i class="bi" :class="maximized ? 'bi-arrows-angle-contract' : 'bi-arrows-angle-expand'" aria-hidden="true"></i>
        </button>
        <button type="button" class="br-btn" title="Fermer" aria-label="Fermer le tableau blanc" @click="close"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
      </template>
    </PersonalBoard>
    <div v-if="!maximized" class="resize-handle" aria-hidden="true" @pointerdown.prevent="startResize"></div>
  </div>
</template>

<script setup lang="ts">
/**
 * Fenêtre flottante du navigateur : déplaçable par sa barre, redimensionnable par son coin, position et taille
 * gardées sur l'appareil. Un contrôleur local par org ; il enregistre à la fermeture, au changement d'org et avant
 * de détacher le tableau dans une fenêtre séparée.
 */
import { onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import PersonalBoard from './PersonalBoard.vue';
import { createLocalBoardController, type LocalBoardController } from '@/services/whiteboard/boardController';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import { useToast } from '@/composables/useToast';

const { floating, detachWhiteboard, closeFloatingWhiteboard } = useWhiteboardLauncher();
const toast = useToast();

const GEO_KEY = 'synco:whiteboard:floating';
const MIN_W = 480;
const MIN_H = 360;
const MARGIN = 12;

const controller = shallowRef<LocalBoardController | null>(null);
const maximized = ref(false);
const moving = ref(false);

const clampGeo = (g: { x: number; y: number; w: number; h: number }) => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.max(Math.min(g.w, vw - 2 * MARGIN), Math.min(MIN_W, vw - 2 * MARGIN));
  const h = Math.max(Math.min(g.h, vh - 2 * MARGIN), Math.min(MIN_H, vh - 2 * MARGIN));
  return { w, h, x: Math.min(Math.max(g.x, MARGIN), vw - w - MARGIN), y: Math.min(Math.max(g.y, MARGIN), vh - h - MARGIN) };
};

const initialGeo = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(GEO_KEY) ?? 'null') as { x: number; y: number; w: number; h: number } | null;
    if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite)) return clampGeo(saved);
  } catch { /* stockage indisponible */ }
  const w = Math.min(1100, window.innerWidth - 4 * MARGIN);
  const h = Math.min(720, window.innerHeight - 8 * MARGIN);
  return clampGeo({ w, h, x: (window.innerWidth - w) / 2, y: (window.innerHeight - h) / 2 });
};

const geo = reactive(initialGeo());
const persist = () => {
  try { localStorage.setItem(GEO_KEY, JSON.stringify({ x: geo.x, y: geo.y, w: geo.w, h: geo.h })); } catch { /* idem */ }
};

let drag: { kind: 'move' | 'resize'; sx: number; sy: number; g: typeof geo } | null = null;
const onMove = (e: PointerEvent) => {
  if (!drag) return;
  const dx = e.clientX - drag.sx;
  const dy = e.clientY - drag.sy;
  Object.assign(geo, clampGeo(drag.kind === 'move'
    ? { ...drag.g, x: drag.g.x + dx, y: drag.g.y + dy }
    : { ...drag.g, w: drag.g.w + dx, h: drag.g.h + dy }));
};
const onUp = () => {
  if (!drag) return;
  drag = null;
  moving.value = false;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onUp);
  persist();
};
const begin = (kind: 'move' | 'resize', e: PointerEvent) => {
  if (maximized.value) return;
  drag = { kind, sx: e.clientX, sy: e.clientY, g: { ...geo } };
  moving.value = true;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
};
const startMove = (e: PointerEvent) => { e.preventDefault(); begin('move', e); };
const startResize = (e: PointerEvent) => begin('resize', e);
const onWindowResize = () => Object.assign(geo, clampGeo({ ...geo }));
window.addEventListener('resize', onWindowResize);

// Une demande d'ouverture : même org → autre tableau éventuel ; autre org → nouveau contrôleur (l'ancien enregistre).
watch(floating, async (req, prev) => {
  if (!req) {
    const c = controller.value;
    controller.value = null;
    await c?.dispose();
    return;
  }
  if (controller.value && prev && prev.orgId === req.orgId) {
    if (req.boardId) await controller.value.open(req.boardId);
    return;
  }
  const old = controller.value;
  controller.value = null;
  await old?.dispose();
  const c = createLocalBoardController(req.orgId);
  controller.value = c;
  await c.init(req.boardId);
}, { immediate: true });

const close = () => closeFloatingWhiteboard();

const detach = async () => {
  const req = floating.value;
  const c = controller.value;
  if (!req || !c) return;
  // window.open part tout de suite (geste de l'utilisateur, sinon bloqué) ; le tableau courant est enregistré ensuite,
  // la fenêtre détachée fusionne si elle l'a lu avant.
  const flushed = c.flush();
  const ok = await detachWhiteboard(req.orgId, c.state.currentId);
  if (!ok) {
    toast.show('Le navigateur a bloqué la fenêtre. Autorisez les fenêtres pop-up pour Synco, ou gardez le tableau ici.', 'error');
    return;
  }
  await flushed;
};

const onPageHide = () => { void controller.value?.flush(); };
window.addEventListener('pagehide', onPageHide);

onUnmounted(() => {
  onUp();
  window.removeEventListener('resize', onWindowResize);
  window.removeEventListener('pagehide', onPageHide);
  void controller.value?.dispose();
});
</script>

<style scoped>
.wb-floating { position: fixed; z-index: 2400; min-width: 0; }
.wb-floating.is-max { inset: 12px; }
.wb-floating.is-moving { user-select: none; }
.resize-handle { position: absolute; right: 0; bottom: 0; width: 1rem; height: 1rem; cursor: nwse-resize; touch-action: none; }
@media (max-width: 640px) {
  .wb-floating { inset: 8px !important; width: auto !important; height: auto !important; }
  .resize-handle { display: none; }
}
</style>
