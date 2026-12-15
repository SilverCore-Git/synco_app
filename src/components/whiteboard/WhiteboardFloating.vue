<template>
  <!-- Rabattre : la fenêtre se range vers le coin bas-droit (wb-min) ; elle reste montée (v-show), Excalidraw garde sa
       scène et rien n'est rechargé au retour. Ouvrir / fermer : wb-pop. -->
  <Transition :name="minimizing ? 'wb-min' : 'wb-pop'">
  <div
    v-if="controller"
    v-show="!minimized"
    class="wb-floating br-card flex flex-col"
    :class="{ 'is-max': maximized, 'is-moving': moving, 'is-animating': animating }"
    :style="frameStyle"
    role="dialog"
    aria-label="Tableau blanc"
  >
    <!-- Le contenu est rogné ici (coins arrondis), pas la fenêtre : les poignées des coins restent attrapables. -->
    <div class="wb-inner">
    <PersonalBoard :controller="controller" movable @dragstart="startMove">
      <template #actions>
        <button type="button" class="br-btn" title="Ouvrir dans une fenêtre séparée" aria-label="Détacher dans une fenêtre séparée" @click="detach"><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></button>
        <button type="button" class="br-btn" title="Réduire en bas à droite" aria-label="Réduire le tableau blanc" @click="minimizeWhiteboard"><i class="bi bi-dash-lg" aria-hidden="true"></i></button>
        <button type="button" class="br-btn" :title="maximized ? 'Taille normale' : 'Agrandir'" :aria-label="maximized ? 'Taille normale' : 'Agrandir'" @click="toggleMaximized">
          <i class="bi" :class="maximized ? 'bi-arrows-angle-contract' : 'bi-arrows-angle-expand'" aria-hidden="true"></i>
        </button>
        <button type="button" class="br-btn" title="Fermer" aria-label="Fermer le tableau blanc" @click="close"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
      </template>
    </PersonalBoard>
    </div>
    <!-- Redimensionnement par les quatre bords et les quatre coins ; le coin bas-droit est marqué. -->
    <template v-if="!maximized">
      <div v-for="d in EDGES" :key="d" class="rz" :class="`rz-${d}`" aria-hidden="true" @pointerdown.prevent="startResize(d, $event)"></div>
      <div class="rz-mark" aria-hidden="true"></div>
    </template>
  </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * Fenêtre flottante du navigateur : déplaçable par sa barre, redimensionnable par son coin, position et taille
 * gardées sur l'appareil. Un contrôleur local par org ; il enregistre à la fermeture, au changement d'org et avant
 * de détacher le tableau dans une fenêtre séparée.
 */
import { computed, onUnmounted, reactive, ref, shallowRef, watch } from 'vue';
import PersonalBoard from './PersonalBoard.vue';
import { createLocalBoardController, type LocalBoardController } from '@/services/whiteboard/boardController';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import { useToast } from '@/composables/useToast';

const { floating, minimized, barInfo, detachWhiteboard, closeFloatingWhiteboard, minimizeWhiteboard } = useWhiteboardLauncher();
// Le nom de la transition suit le dernier geste : rabattre ou rouvrir depuis la barre → wb-min, sinon wb-pop.
const minimizing = ref(false);
watch(minimized, () => { minimizing.value = true; });
watch(floating, (now, before) => { if (!now || !before) minimizing.value = false; });
const toast = useToast();

const GEO_KEY = 'synco:whiteboard:floating';
const MIN_W = 480;
const MIN_H = 360;
const MARGIN = 12;

const controller = shallowRef<LocalBoardController | null>(null);
const maximized = ref(false);
/** Agrandir / taille normale : la géométrie glisse de l'une à l'autre (jamais pendant un déplacement à la souris). */
const animating = ref(false);
const viewport = reactive({ w: window.innerWidth, h: window.innerHeight });
const frameStyle = computed(() => {
  const g = maximized.value
    ? { x: MARGIN, y: MARGIN, w: viewport.w - 2 * MARGIN, h: viewport.h - 2 * MARGIN }
    : geo;
  return { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` };
});
let animTimer: ReturnType<typeof setTimeout> | undefined;
const toggleMaximized = () => {
  animating.value = true;
  maximized.value = !maximized.value;
  clearTimeout(animTimer);
  animTimer = setTimeout(() => { animating.value = false; }, 320);
};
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

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
let drag: { kind: 'move' | Edge; sx: number; sy: number; g: typeof geo } | null = null;

/** Nouvelle géométrie pour un bord tiré : le bord opposé reste en place, la taille minimale est respectée. */
const resized = (g: typeof geo, d: Edge, dx: number, dy: number) => {
  const minW = Math.min(MIN_W, window.innerWidth - 2 * MARGIN);
  const minH = Math.min(MIN_H, window.innerHeight - 2 * MARGIN);
  let { x, y, w, h } = g;
  if (d.includes('e')) w = Math.max(minW, Math.min(g.w + dx, window.innerWidth - MARGIN - g.x));
  if (d.includes('s')) h = Math.max(minH, Math.min(g.h + dy, window.innerHeight - MARGIN - g.y));
  if (d.includes('w')) { const nx = Math.max(MARGIN, Math.min(g.x + dx, g.x + g.w - minW)); w = g.w + (g.x - nx); x = nx; }
  if (d.includes('n')) { const ny = Math.max(MARGIN, Math.min(g.y + dy, g.y + g.h - minH)); h = g.h + (g.y - ny); y = ny; }
  return { x, y, w, h };
};
const onMove = (e: PointerEvent) => {
  if (!drag) return;
  const dx = e.clientX - drag.sx;
  const dy = e.clientY - drag.sy;
  Object.assign(geo, drag.kind === 'move'
    ? clampGeo({ ...drag.g, x: drag.g.x + dx, y: drag.g.y + dy })
    : resized(drag.g, drag.kind, dx, dy));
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
const begin = (kind: 'move' | Edge, e: PointerEvent) => {
  if (maximized.value) return;
  drag = { kind, sx: e.clientX, sy: e.clientY, g: { ...geo } };
  moving.value = true;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
};
const startMove = (e: PointerEvent) => { e.preventDefault(); begin('move', e); };
const startResize = (d: Edge, e: PointerEvent) => begin(d, e);
const onWindowResize = () => {
  viewport.w = window.innerWidth;
  viewport.h = window.innerHeight;
  Object.assign(geo, clampGeo({ ...geo }));
};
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

// Barre de la colonne bas-droite : titre et état du tableau courant.
const STATUS_LABEL: Record<string, string> = { saving: 'Enregistrement…', pending: 'Modifié', offline: 'Hors ligne', error: 'Non enregistré', loading: 'Ouverture…' };
watch(() => controller.value && { title: controller.value.state.title, status: controller.value.state.status }, (v) => {
  barInfo.value = v ? { title: v.title || 'Tableau blanc', status: STATUS_LABEL[v.status] ?? '' } : null;
}, { immediate: true, deep: true });
// Rabattu : la scène en cours part tout de suite (la fenêtre n'est plus sous les yeux).
watch(minimized, (m) => { if (m) void controller.value?.flush(); });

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
.wb-floating { position: fixed; z-index: 2400; min-width: 0; overflow: visible; }
.wb-inner { flex: 1; min-height: 0; display: flex; border-radius: inherit; overflow: hidden; }
/* Agrandir / taille normale. */
.wb-floating.is-animating { transition: left 0.3s cubic-bezier(0.32, 0.72, 0, 1), top 0.3s cubic-bezier(0.32, 0.72, 0, 1), width 0.3s cubic-bezier(0.32, 0.72, 0, 1), height 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
/* Ouverture et fermeture : la fenêtre grandit depuis 96 % en apparaissant, et repart de même. */
.wb-pop-enter-active { transition: opacity 0.22s ease, transform 0.28s cubic-bezier(0.32, 0.72, 0, 1); }
.wb-pop-leave-active { transition: opacity 0.16s ease, transform 0.2s ease; }
.wb-pop-enter-from, .wb-pop-leave-to { opacity: 0; transform: scale(0.96) translateY(8px); }
/* Rabattre / rouvrir : vers le coin bas-droit, là où la barre apparaît. */
.wb-min-enter-active, .wb-min-leave-active { transform-origin: 100% 100%; transition: opacity 0.24s ease, transform 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
.wb-min-enter-from, .wb-min-leave-to { opacity: 0; transform: translate(12vw, 18vh) scale(0.35); }
@media (prefers-reduced-motion: reduce) {
  .wb-floating.is-animating { transition: none; }
  .wb-pop-enter-active, .wb-pop-leave-active, .wb-min-enter-active, .wb-min-leave-active { transition: opacity 0.15s ease; }
  .wb-pop-enter-from, .wb-pop-leave-to, .wb-min-enter-from, .wb-min-leave-to { transform: none; }
}
/* Animations coupées dans Paramètres › Apparence (App.vue pose html.motion-off). */
:global(html.motion-off) .wb-floating.is-animating, :global(html.motion-off) .wb-pop-enter-active, :global(html.motion-off) .wb-pop-leave-active,
:global(html.motion-off) .wb-min-enter-active, :global(html.motion-off) .wb-min-leave-active { transition: none; }
.wb-floating.is-moving { user-select: none; }
.rz { position: absolute; z-index: 100; touch-action: none; }
/* Les poignées débordent de 4px hors du cadre : on les attrape sans viser au pixel près. */
.rz-n, .rz-s { left: 14px; right: 14px; height: 8px; cursor: ns-resize; }
.rz-e, .rz-w { top: 14px; bottom: 14px; width: 8px; cursor: ew-resize; }
.rz-n { top: -4px; } .rz-s { bottom: -4px; } .rz-e { right: -4px; } .rz-w { left: -4px; }
.rz-ne, .rz-nw, .rz-se, .rz-sw { width: 18px; height: 18px; }
.rz-ne { top: -4px; right: -4px; cursor: nesw-resize; } .rz-sw { bottom: -4px; left: -4px; cursor: nesw-resize; }
.rz-nw { top: -4px; left: -4px; cursor: nwse-resize; } .rz-se { bottom: -4px; right: -4px; cursor: nwse-resize; }
/* Repère du coin bas-droit : deux traits en biais, sous la zone de saisie (qui reste .rz-se). */
.rz-mark { position: absolute; right: 5px; bottom: 5px; width: 10px; height: 10px; pointer-events: none; z-index: 99; opacity: 0.55;
  background: linear-gradient(135deg, transparent 45%, var(--text2) 45% 52%, transparent 52% 70%, var(--text2) 70% 77%, transparent 77%); }
@media (max-width: 640px) {
  .wb-floating { inset: 8px !important; width: auto !important; height: auto !important; }
  .rz, .rz-mark { display: none; }
}
</style>
