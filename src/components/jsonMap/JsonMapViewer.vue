<template>
  <div class="json-map flex flex-col w-full h-full min-h-0 text-left text-(--text)">
    <!-- Barre d'outils -->
    <div class="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-(--border-color)">
      <div v-if="parsed.ok" class="flex items-center rounded-lg border border-(--border-color) p-0.5 text-sm" role="group" aria-label="Disposition">
        <button
          v-for="l in LAYOUTS"
          :key="l.id"
          type="button"
          class="flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors"
          :class="layout === l.id ? 'bg-(--text)/10 text-(--text)' : 'text-(--text2) hover:text-(--text)'"
          :aria-pressed="layout === l.id"
          :title="l.label"
          @click="layout = l.id"
        >
          <i :class="l.icon" /><span class="hidden lg:inline">{{ l.label }}</span>
        </button>
      </div>
      <p v-if="parsed.ok" class="mr-auto text-xs text-(--text2) tabular-nums" role="status">
        {{ parsed.nodes.toLocaleString('fr-FR') }} nœuds
        <span v-if="parsed.truncated" class="text-(--text)" title="Les plus grosses branches sont résumées : tout le contenu reste visible dans la vue Texte.">
          · affichage limité
        </span>
      </p>
      <span v-else class="mr-auto" />
      <template v-if="parsed.ok">
        <button type="button" class="default h-9 px-3 rounded-lg gap-2 !text-sm" title="Tout déplier" @click="mm?.expandAll()">
          <i class="bi bi-arrows-expand" /><span class="hidden lg:inline">Déplier</span>
        </button>
        <button type="button" class="default h-9 px-3 rounded-lg gap-2 !text-sm" title="Revenir au repli de départ" @click="resetFolds">
          <i class="bi bi-arrows-collapse" /><span class="hidden lg:inline">Replier</span>
        </button>
        <button type="button" class="default h-9 w-9 rounded-lg !text-sm" title="Zoom arrière" aria-label="Zoom arrière" @click="mm?.zoomOut()">
          <i class="bi bi-dash-lg" />
        </button>
        <button type="button" class="default h-9 w-9 rounded-lg !text-sm" title="Zoom avant" aria-label="Zoom avant" @click="mm?.zoomIn()">
          <i class="bi bi-plus-lg" />
        </button>
        <button type="button" class="default h-9 px-3 rounded-lg gap-2 !text-sm" title="Ajuster à la fenêtre" @click="mm?.fit()">
          <i class="bi bi-fullscreen" /><span class="hidden lg:inline">Ajuster</span>
        </button>
      </template>
    </div>

    <!-- JSON illisible -->
    <div v-if="!parsed.ok" class="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
      <i class="bi bi-braces text-5xl text-(--text2)" />
      <p class="font-semibold">Ce fichier n'est pas un JSON valide.</p>
      <p class="text-sm text-(--text2) max-w-lg break-words">
        <template v-if="parsed.line">Ligne {{ parsed.line }}, colonne {{ parsed.column }} : </template>{{ parsed.error }}
      </p>
      <button type="button" class="default mt-2 gap-2" @click="emit('show-text')">
        <i class="bi bi-code-slash" />Corriger dans la vue Texte
      </button>
    </div>

    <!-- Carte -->
    <div v-show="parsed.ok" class="relative flex-1 min-h-0 bg-(--bg)">
      <svg ref="svgEl" class="block w-full h-full" role="img" :aria-label="`Carte mentale de ${filename}`" />
      <p class="pointer-events-none absolute bottom-2 left-4 text-xs text-(--text2) hidden md:block">
        Clic sur un rond : replier ou déplier · Ctrl+clic : toute la branche · molette : zoom
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
// Carte mentale d'un fichier JSON (markmap, MIT), en lecture : la modification se fait dans la vue Texte.
// Les libellés sont du texte dessiné en SVG (jamais du HTML), voir services/jsonMap/jsonTree.ts.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { Layout, Theme } from '@markmap/core';
import { cardsTheme, classicTheme, orgChartLayout, treeLayout, twoSidedLayout } from '@markmap/render';
import { Markmap } from '@markmap/view';
import { initialFoldLevel, parseJsonForMap } from '@/services/jsonMap/jsonTree';

const props = defineProps<{ text: string; filename: string }>();
const emit = defineEmits<{ 'show-text': [] }>();

type LayoutId = 'mindmap' | 'tree' | 'org';
const LAYOUTS = [
  { id: 'mindmap', label: 'Carte mentale', icon: 'bi bi-diagram-3' },
  { id: 'tree', label: 'Arbre', icon: 'bi bi-list-nested' },
  { id: 'org', label: 'Organigramme', icon: 'bi bi-diagram-2' },
] as const;
const LAYOUT_OF: Record<LayoutId, { layout: Layout; theme: Theme }> = {
  mindmap: { layout: twoSidedLayout, theme: classicTheme },
  tree: { layout: treeLayout, theme: cardsTheme },
  org: { layout: orgChartLayout, theme: cardsTheme },
};

// Couleurs de fond et de texte prises dans style.css : la carte suit le thème et la palette de Synco.
// Les couleurs de branches et du code restent celles de markmap (variante claire ou sombre).
const SYNCO_TOKENS: Record<string, string> = {
  'mm-text': 'var(--text)',
  'mm-bg': 'var(--bg)',
  'mm-card-bg': 'var(--bg2)',
  'mm-toggle-bg': 'var(--bg)',
};
const withSyncoColors = (theme: Theme): Theme => ({
  ...theme,
  tokens: { ...theme.tokens, ...SYNCO_TOKENS },
  darkTokens: theme.darkTokens && { ...theme.darkTokens, ...SYNCO_TOKENS },
});

const layout = ref<LayoutId>('mindmap');
const svgEl = ref<SVGSVGElement | null>(null);
const mm = shallowRef<Markmap | null>(null);
const isDark = ref(document.body.classList.contains('dark'));

const parsed = computed(() => parseJsonForMap(props.text, props.filename));
const foldLevel = computed(() => (parsed.value.ok ? initialFoldLevel(parsed.value.root) : 1));

const viewOptions = () => ({
  ...LAYOUT_OF[layout.value],
  theme: withSyncoColors(LAYOUT_OF[layout.value].theme),
  colorScheme: isDark.value ? 'dark' as const : 'light' as const,
  foldLevel: foldLevel.value,
  wrapWidth: 320,
  fitMaxScale: 1.5,
});

const resetFolds = () => {
  mm.value?.foldToLevel(foldLevel.value);
  mm.value?.fit();
};

// Le mode clair/sombre est posé sur <body> par App.vue.
const bodyObserver = new MutationObserver(() => { isDark.value = document.body.classList.contains('dark'); });

onMounted(() => {
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  if (!svgEl.value) return;
  mm.value = Markmap.create(svgEl.value, parsed.value.ok ? parsed.value.root : undefined, viewOptions());
  mm.value.fit();
});

watch(parsed, (p) => {
  if (!mm.value || !p.ok) return;
  mm.value.setTree(p.root);
});
watch([layout, isDark], () => {
  if (!mm.value) return;
  mm.value.setOptions(viewOptions());
  mm.value.fit();
});

onBeforeUnmount(() => {
  bodyObserver.disconnect();
  mm.value?.destroy();
  mm.value = null;
});
</script>
