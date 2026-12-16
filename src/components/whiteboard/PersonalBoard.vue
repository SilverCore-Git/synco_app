<template>
  <div class="personal-board flex flex-col min-h-0 h-full w-full bg-(--bg)" data-no-agent-shortcut>
    <header
      class="board-header flex items-center gap-1.5 pl-1 pr-2 py-1.5 border-b border-(--border-color) shrink-0 select-none"
      :class="{ 'is-movable': movable }"
      :data-tauri-drag-region="windowBar ? 'deep' : undefined"
      @pointerdown="onHeaderPointer"
    >
      <!-- Poignée : la barre entière déplace la fenêtre, l'icône le montre. -->
      <span v-if="movable" class="grip" title="Déplacer la fenêtre" aria-hidden="true">
        <i class="bi bi-grip-vertical"></i>
      </span>
      <button type="button" class="br-btn" :title="sidebarOpen ? 'Masquer la liste' : 'Mes tableaux'" :aria-label="sidebarOpen ? 'Masquer la liste des tableaux' : 'Afficher la liste des tableaux'" :aria-expanded="sidebarOpen" @click="sidebarOpen = !sidebarOpen">
        <i class="bi bi-layout-sidebar" aria-hidden="true"></i>
      </button>
      <i class="bi bi-easel text-(--primary) ml-1" aria-hidden="true"></i>

      <form v-if="renamingId === state.currentId && state.currentId" class="flex-1 min-w-0" @submit.prevent="commitRename">
        <input
          ref="titleInput"
          v-model="renameText"
          class="title-input w-full text-xs font-semibold"
          maxlength="200"
          aria-label="Nom du tableau"
          @blur="commitRename"
          @keydown.esc.stop.prevent="renamingId = null"
        />
      </form>
      <h2
        v-else
        class="flex-1 min-w-0 truncate text-xs font-semibold text-(--text)"
        :class="{ 'cursor-text': !movable && !windowBar }"
        :title="state.title ? (windowBar ? state.title : `${state.title} (double-cliquez pour renommer)`) : ''"
        @dblclick="!windowBar && startRename(state.currentId)"
      >
        {{ state.title || 'Tableau blanc' }}
      </h2>

      <span class="save-state" :class="`is-${state.status}`" :title="state.error ?? undefined" role="status" aria-live="polite">
        <i v-if="statusIcon" class="bi" :class="statusIcon" aria-hidden="true"></i>{{ statusLabel }}
      </span>

      <slot name="actions" />
    </header>

    <div class="flex-1 min-h-0 flex">
      <!-- Même glissement que la liste des salons (style.css, threads-bar) : la place se replie, la liste glisse. -->
      <Transition name="threads-bar">
      <aside v-if="sidebarOpen" class="board-list w-60 shrink-0 flex flex-col min-h-0 border-r border-(--border-color) bg-(--bg)" aria-label="Mes tableaux blancs">
        <div class="px-3 pt-3 pb-2 flex flex-col gap-2 shrink-0">
          <button type="button" class="default w-full flex items-center justify-start! gap-2 text-sm!" :disabled="state.status === 'loading'" @click="controller.newBoard()">
            <i class="bi bi-plus-lg" aria-hidden="true"></i>
            <span>Nouveau tableau</span>
          </button>
          <label v-if="state.boards.length > 8" class="search">
            <i class="bi bi-search text-(--text2)" aria-hidden="true"></i>
            <input v-model="query" type="search" class="flex-1 min-w-0 bg-transparent outline-none text-sm" placeholder="Rechercher" aria-label="Rechercher un tableau par son nom" />
          </label>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
          <h3 class="px-2 pb-1.5 text-xs font-bold text-(--text2)">
            {{ query.trim() ? `${visible.length} résultat${visible.length > 1 ? 's' : ''}` : 'Récents' }}
          </h3>
          <ul v-if="visible.length" class="space-y-1">
            <li v-for="b in visible" :key="b.id" class="row group" :class="{ 'is-current': b.id === state.currentId }">
              <form v-if="renamingId === b.id && b.id !== state.currentId" class="flex-1 px-1" @submit.prevent="commitRename">
                <input ref="rowInput" v-model="renameText" class="title-input w-full text-sm" maxlength="200" aria-label="Nom du tableau" @blur="commitRename" @keydown.esc.stop.prevent="renamingId = null" />
              </form>
              <button v-else type="button" class="tab w-full flex items-center justify-between" :aria-current="b.id === state.currentId ? 'true' : undefined" @click="controller.open(b.id)" @dblclick="startRename(b.id)">
                <span class="truncate pr-2 flex-1 text-sm text-left">{{ b.title }}</span>
                <time class="shrink-0 text-[11px] text-(--text2) tabular-nums group-hover:hidden group-focus-within:hidden">{{ when(b.updatedAt) }}</time>
              </button>
              <div class="row-actions">
                <button type="button" class="br-btn" title="Renommer" :aria-label="`Renommer ${b.title}`" @click="startRename(b.id)"><i class="bi bi-pencil" aria-hidden="true"></i></button>
                <button type="button" class="br-btn hover:text-red-500!" title="Supprimer" :aria-label="`Supprimer ${b.title}`" @click="toDelete = b"><i class="bi bi-trash3" aria-hidden="true"></i></button>
              </div>
            </li>
          </ul>
          <p v-else-if="state.status !== 'loading'" class="px-3 py-8 text-center text-sm text-(--text2)">
            {{ query.trim() ? `Aucun tableau ne s'appelle « ${query.trim()} ».` : 'Aucun tableau pour l’instant.' }}
          </p>
        </div>
      </aside>
      </Transition>

      <main class="relative flex-1 min-w-0 min-h-0">
        <div v-if="initial" class="absolute inset-0" @pointerdown.capture="touched = true" @keydown.capture="touched = true">
          <ExcalidrawHost
            :key="mountKey"
            :initial-data="initial"
            :theme="theme"
            :name="state.title"
            :read-only="readOnly"
            @ready="onReady"
            @change="onChange"
          />
        </div>

        <div v-if="state.status === 'loading'" class="absolute inset-0 flex items-center justify-center bg-(--bg)/60 z-10" aria-label="Chargement du tableau">
          <div class="w-8 h-8 rounded-full border-2 border-(--primary) border-t-transparent animate-spin"></div>
        </div>
        <div v-else-if="!initial && state.error" class="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center z-10">
          <i class="bi bi-lock text-4xl text-(--text2)" aria-hidden="true"></i>
          <p class="max-w-sm text-sm text-(--text)">{{ state.error }}</p>
        </div>
      </main>
    </div>

    <ConfirmDelete
      :show="!!toDelete"
      :item-name="toDelete?.title ?? ''"
      item-type="ce tableau"
      title="Supprimer ce tableau blanc ?"
      @confirm="confirmDelete"
      @cancel="toDelete = null"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * Tableau blanc personnel : Excalidraw au centre, liste des tableaux à gauche (comme le choix des conversations du dock
 * Synco AI). Ne sait rien du réseau ni du chiffrement : tout passe par le `BoardController`, local dans l'app, distant
 * dans la fenêtre détachée.
 *
 * Ce que l'éditeur fait : monter chaque scène reçue (`restore`), signaler la scène modifiée 600 ms après la dernière
 * modification de l'utilisateur (`serializeAsJSON`, format « local » d'Excalidraw), fusionner la version enregistrée
 * ailleurs quand le contrôleur la lui passe, puis TOUJOURS signaler la scène fusionnée.
 */
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import ExcalidrawHost from './ExcalidrawHost.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { loadExcalidraw, type ExcalidrawRuntime } from './excalidrawLoader';
import { parseBoard } from '@/services/whiteboard/boardFile';
import type { BoardController, BoardListItem } from '@/services/whiteboard/boardController';

const props = withDefaults(defineProps<{
  controller: BoardController;
  theme?: 'light' | 'dark';
  readOnly?: boolean;
  /** La barre du haut déplace le panneau flottant dans l'app (glisser maison) : poignée et curseur. */
  movable?: boolean;
  /**
   * Fenêtre Tauri détachée : la barre du haut est la barre de titre native (data-tauri-drag-region), sans poignée ni
   * curseur de saisie. Double-clic = agrandir/restaurer, comme la barre de la fenêtre principale ; le renommage passe
   * par la liste des tableaux.
   */
  windowBar?: boolean;
}>(), { readOnly: false, movable: false, windowBar: false });

const emit = defineEmits<{ dragstart: [e: PointerEvent] }>();

const state = props.controller.state;
const REPORT_DELAY_MS = 600;

const sidebarOpen = ref(true);
const query = ref('');
const renamingId = ref<string | null>(null);
const renameText = ref('');
const titleInput = ref<HTMLInputElement | null>(null);
const rowInput = ref<HTMLInputElement[] | HTMLInputElement | null>(null);
const toDelete = ref<BoardListItem | null>(null);

const initial = shallowRef<ExcalidrawInitialDataState | null>(null);
const mountKey = ref(0);
const touched = ref(false);
let rt: ExcalidrawRuntime | null = null;
let api: ExcalidrawImperativeAPI | null = null;
let boardId: string | null = null;
let savedFingerprint = '';
let currentFingerprint = '';
let reportTimer: ReturnType<typeof setTimeout> | null = null;

const visible = computed(() => {
  const q = query.value.trim().toLocaleLowerCase('fr');
  return q ? state.boards.filter((b) => b.title.toLocaleLowerCase('fr').includes(q)) : state.boards;
});

const statusLabel = computed(() => ({
  loading: 'Ouverture…',
  idle: '',
  pending: 'Modifié',
  saving: 'Enregistrement…',
  saved: 'Enregistré',
  offline: 'Hors ligne',
  error: 'Non enregistré',
}[state.status]));
const statusIcon = computed(() => ({
  loading: '', idle: '', pending: '', saving: '', saved: 'bi-check2', offline: 'bi-wifi-off', error: 'bi-exclamation-circle',
}[state.status]));

const fmtTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return Date.now() - d.getTime() < 86_400_000 ? fmtTime.format(d) : fmtDay.format(d);
}

const fingerprintOf = (elements: readonly OrderedExcalidrawElement[], appState: Pick<AppState, 'viewBackgroundColor'>, files: BinaryFiles) =>
  `${rt!.excalidraw.hashElementsVersion(elements)}|${appState.viewBackgroundColor}|${Object.keys(files).length}`;

type Restored = ReturnType<ExcalidrawRuntime['excalidraw']['restore']>;
const restoreJson = (json: string): Restored =>
  rt!.excalidraw.restore(parseBoard(new TextEncoder().encode(json)) as unknown as Parameters<ExcalidrawRuntime['excalidraw']['restore']>[0], null, null, { repairBindings: true });

const serialize = (): string | null => {
  if (!api || !rt) return null;
  return rt.excalidraw.serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), 'local');
};

const report = () => {
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = null;
  const json = serialize();
  if (!json || !boardId) return;
  savedFingerprint = currentFingerprint;
  props.controller.sceneChanged(boardId, json);
};

// Nouvelle scène (ouverture, nouveau tableau, autre tableau) : remontée complète de l'îlot.
watch(() => props.controller.scene.value, async (scene) => {
  if (!scene) return;
  // Changements pas encore signalés de l'ancien tableau : le contrôleur les a déjà tirés (flush) avant d'ouvrir.
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = null;
  rt ??= await loadExcalidraw();
  let restored: Restored;
  try {
    restored = restoreJson(scene.json);
  } catch {
    restored = restoreJson('{"type":"excalidraw","elements":[]}');
  }
  const { viewBackgroundColor, gridSize, gridStep, gridModeEnabled } = restored.appState;
  boardId = scene.boardId;
  api = null;
  touched.value = false;
  savedFingerprint = currentFingerprint = fingerprintOf(restored.elements, restored.appState, restored.files);
  initial.value = {
    elements: restored.elements,
    appState: { viewBackgroundColor, gridSize, gridStep, gridModeEnabled },
    files: restored.files,
    scrollToContent: true,
  };
  mountKey.value = scene.token;
}, { immediate: true });

const onReady = (a: ExcalidrawImperativeAPI) => { api = a; };

const onChange = (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
  if (!rt || props.readOnly) return;
  const fp = fingerprintOf(elements, appState, files);
  if (fp === currentFingerprint) return;
  currentFingerprint = fp;
  // Avant tout geste de l'utilisateur, les changements viennent d'Excalidraw (polices chargées, textes remesurés).
  if (!touched.value) {
    savedFingerprint = fp;
    return;
  }
  if (fp === savedFingerprint) return;
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = setTimeout(report, REPORT_DELAY_MS);
};

const offMerge = props.controller.onMerge((id, json) => {
  if (id !== boardId || !api || !rt) return;
  try {
    const remote = restoreJson(json);
    const merged = rt.excalidraw.reconcileElements(api.getSceneElementsIncludingDeleted(), remote.elements as RemoteExcalidrawElement[], api.getAppState());
    api.updateScene({ elements: merged, captureUpdate: rt.excalidraw.CaptureUpdateAction.NEVER });
    const files = Object.values(remote.files);
    if (files.length) api.addFiles(files);
  } catch (e) {
    console.error('[PersonalBoard] fusion', e);
  }
  // Contrat du contrôleur : la scène fusionnée est toujours renvoyée.
  currentFingerprint = fingerprintOf(api.getSceneElements(), api.getAppState(), api.getFiles());
  report();
});

props.controller.setPull(() => {
  if (!boardId || currentFingerprint === savedFingerprint) return null;
  const json = serialize();
  if (!json) return null;
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = null;
  savedFingerprint = currentFingerprint;
  return { boardId, json };
});

const startRename = async (id: string | null) => {
  if (!id) return;
  renamingId.value = id;
  renameText.value = state.boards.find((b) => b.id === id)?.title ?? state.title;
  await nextTick();
  const el = id === state.currentId ? titleInput.value : Array.isArray(rowInput.value) ? rowInput.value[0] : rowInput.value;
  el?.focus();
  el?.select();
};

const commitRename = () => {
  const id = renamingId.value;
  renamingId.value = null;
  if (!id) return;
  const before = state.boards.find((b) => b.id === id)?.title ?? '';
  if (renameText.value.trim() && renameText.value.trim() !== before) void props.controller.rename(id, renameText.value);
};

const confirmDelete = () => {
  const b = toDelete.value;
  toDelete.value = null;
  if (b) void props.controller.remove(b.id);
};

/**
 * Toute la barre déplace la fenêtre, titre compris, sauf ses boutons et le champ de renommage. Le déplacement ne part
 * qu'après 3 px de mouvement : un clic ou un double-clic (renommer) sur le titre reste un clic. `dragstart` reçoit
 * l'évènement d'appui (point de départ exact).
 */
const DRAG_THRESHOLD = 3;
const onHeaderPointer = (down: PointerEvent) => {
  if (!props.movable || down.button !== 0 || (down.target as HTMLElement).closest('button, input, a, form')) return;
  const move = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_THRESHOLD) return;
    stop();
    emit('dragstart', down);
  };
  const stop = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
};

onUnmounted(() => {
  offMerge();
  props.controller.setPull(null);
  if (reportTimer) clearTimeout(reportTimer);
});
</script>

<style scoped>
.search { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.75rem; border-radius: 0.75rem; background: var(--bg2); border: 1px solid var(--border-color); transition: border-color 0.15s; }
.search:focus-within { border-color: color-mix(in srgb, var(--primary) 50%, transparent); }
.search input { appearance: none; border: 0; outline: none; box-shadow: none; }
.row { position: relative; display: flex; align-items: center; }
.row.is-current > .tab { background: color-mix(in srgb, var(--primary) 12%, transparent); color: var(--text); }
.row-actions { position: absolute; right: 0.25rem; top: 50%; transform: translateY(-50%); display: none; gap: 0.1rem; }
.row:hover .row-actions, .row:focus-within .row-actions { display: flex; }
.title-input { padding: 0.2rem 0.45rem; border-radius: 0.45rem; background: var(--bg2); border: 1px solid color-mix(in srgb, var(--primary) 50%, transparent); color: var(--text); outline: none; }
.board-header.is-movable { cursor: grab; }
.board-header.is-movable:active { cursor: grabbing; }
.board-header.is-movable :is(input, form) { cursor: text; }
.board-header.is-movable button { cursor: pointer; }
.grip { display: grid; place-items: center; width: 1.1rem; height: 1.9rem; color: var(--text2); font-size: 0.95rem; transition: color 0.15s; }
.board-header.is-movable:hover .grip { color: var(--text); }
.save-state { display: inline-flex; align-items: center; gap: 0.3rem; flex-shrink: 0; font-size: 0.72rem; color: var(--text2); padding-inline: 0.35rem; }
.save-state.is-offline, .save-state.is-error { color: #d97706; }
button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
