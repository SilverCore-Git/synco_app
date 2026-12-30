<template>
  <div class="relative w-full h-full overflow-hidden text-left">
    <!-- Racine React : Vue n'y rend jamais rien, React en est seul maître. -->
    <div ref="mountEl" class="absolute inset-0" />

    <div v-if="status === 'loading'" class="absolute inset-0 flex items-center justify-center bg-(--bg)/50 z-10">
      <div class="w-8 h-8 rounded-full border-2 border-(--primary) border-t-transparent animate-spin"></div>
    </div>

    <div v-else-if="status === 'error'" class="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center z-10">
      <i class="bi bi-exclamation-triangle text-5xl text-(--text2)" />
      <p class="text-(--text2)">Le tableau blanc n'a pas pu être chargé.</p>
      <button @click="mount" class="default gap-2">
        <i class="bi bi-arrow-clockwise" />
        Réessayer
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
// Îlot React : Excalidraw n'a pas de version Vue, on le monte avec createRoot + createElement (pas de JSX,
// donc pas de plugin React). Le parent doit avoir une hauteur définie : Excalidraw prend 100 % du conteneur.
import { onMounted, onUnmounted, ref, watch } from 'vue';
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps, AppState, BinaryFiles } from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import useTheme from '@/composables/useTheme';
import { loadExcalidraw, type ExcalidrawRuntime } from './excalidrawLoader';
import { followThemedCanvas } from './themedCanvas';

const props = withDefaults(defineProps<{
  /** Scène de départ : lue au premier montage seulement (ensuite, passer par l'API `updateScene`). */
  initialData?: ExcalidrawInitialDataState | null;
  readOnly?: boolean;
  /** Thème imposé ; par défaut celui de l'app. */
  theme?: 'light' | 'dark';
  /** Nom proposé à l'export en image. */
  name?: string;
  /** Session collaborative en cours (désactive des actions locales d'Excalidraw). */
  collaborating?: boolean;
}>(), { initialData: null, readOnly: false, collaborating: false });

const emit = defineEmits<{
  change: [elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles];
  ready: [api: ExcalidrawImperativeAPI];
  pointer: [payload: Parameters<NonNullable<ExcalidrawProps['onPointerUpdate']>>[0]];
}>();

const { resolvedTheme } = useTheme();
const mountEl = ref<HTMLDivElement | null>(null);
const status = ref<'loading' | 'ready' | 'error'>('loading');

let rt: ExcalidrawRuntime | null = null;
let root: ReturnType<ExcalidrawRuntime['createRoot']> | null = null;
let stopThemedCanvas: (() => void) | null = null;
let disposed = false;

// Constant : un nouvel objet à chaque rendu ferait re-rendre Excalidraw pour rien.
// Ni ouverture ni enregistrement de fichier local : le fichier vit dans Synco (chiffré).
const UI_OPTIONS: ExcalidrawProps['UIOptions'] = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    toggleTheme: null,
    export: { saveFileToDisk: true },
  },
};

const onChange: ExcalidrawProps['onChange'] = (elements, appState, files) => emit('change', elements, appState, files);
const onPointerUpdate: ExcalidrawProps['onPointerUpdate'] = (payload) => emit('pointer', payload);
const onApi = (api: ExcalidrawImperativeAPI) => {
  status.value = 'ready';
  emit('ready', api);
};

const render = () => {
  if (!rt || !root) return;
  const { excalidraw, createElement } = rt;
  const excalidrawProps: ExcalidrawProps = {
    initialData: props.initialData,
    viewModeEnabled: props.readOnly,
    theme: props.theme ?? resolvedTheme.value,
    langCode: 'fr-FR',
    name: props.name,
    isCollaborating: props.collaborating,
    UIOptions: UI_OPTIONS,
    // Pas d'IA d'Excalidraw (texte → diagramme) : elle appelle un service tiers.
    aiEnabled: false,
    // Pas d'intégration de sites tiers (YouTube, Figma…) : ça leur révélerait qui regarde le tableau.
    validateEmbeddable: () => false,
    onChange,
    onPointerUpdate,
    excalidrawAPI: onApi,
  };
  root.render(createElement(excalidraw.Excalidraw, excalidrawProps, ...chrome(rt)));
};

// Menu et écran d'accueil sans les liens d'Excalidraw (GitHub, X, Discord) ni son logo :
// le tableau fait partie de Synco. Les entrées gardées n'agissent que localement.
const chrome = ({ excalidraw, createElement }: ExcalidrawRuntime) => {
  const { MainMenu, WelcomeScreen } = excalidraw;
  const item = MainMenu.DefaultItems;
  return [
    createElement(MainMenu, { key: 'menu' },
      createElement(item.SaveAsImage, { key: 'image' }),
      createElement(item.Export, { key: 'export' }),
      createElement(item.SearchMenu, { key: 'search' }),
      createElement(item.Help, { key: 'help' }),
      props.readOnly ? null : createElement(item.ClearCanvas, { key: 'clear' }),
      createElement(MainMenu.Separator, { key: 'sep' }),
      createElement(item.ChangeCanvasBackground, { key: 'bg' }),
    ),
    createElement(WelcomeScreen, { key: 'welcome' },
      createElement(WelcomeScreen.Hints.MenuHint),
      createElement(WelcomeScreen.Hints.ToolbarHint),
      createElement(WelcomeScreen.Hints.HelpHint),
    ),
  ];
};

const mount = async () => {
  status.value = 'loading';
  try {
    rt = await loadExcalidraw();
  } catch (err) {
    console.error('[ExcalidrawHost] chargement', err);
    if (!disposed) status.value = 'error';
    return;
  }
  if (disposed || !mountEl.value) return;
  stopThemedCanvas ??= followThemedCanvas(mountEl.value);
  root ??= rt.createRoot(mountEl.value);
  render();
};

watch(() => [props.readOnly, props.theme, resolvedTheme.value, props.name, props.collaborating], render);

onMounted(mount);

onUnmounted(() => {
  disposed = true;
  stopThemedCanvas?.();
  root?.unmount();
  root = null;
});
</script>

<style>
/* Les modales d'Excalidraw (aide, export…) sont téléportées dans <body> avec z-index 1000 : elles passeraient
   sous les fenêtres de l'app (FileViewer : 2500). On les place juste au-dessus, sous les popups de
   confirmation (2600). Sélecteur plus spécifique que celui d'Excalidraw, quel que soit l'ordre des CSS. */
body > .excalidraw.excalidraw-modal-container {
  z-index: 2550;
}
</style>

<!-- Couleurs et surfaces de Synco (clair et sombre) : chargé avec le tableau seulement. -->
<style src="./excalidrawTheme.css"></style>
