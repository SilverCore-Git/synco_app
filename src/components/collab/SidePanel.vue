<template>
    <aside class="w-80 shrink-0 h-full overflow-hidden border-l border-(--text)/5 bg-(--bg) text-sm" :aria-label="label" @keydown.esc.stop="emit('close')">
      <!-- Largeur fixe à l'intérieur (pas de commentaire à la racine : les Transition des parents l'exigent) : quand la
           largeur du panneau s'anime, son contenu glisse depuis la droite. -->
      <div class="w-80 h-full flex flex-col">
        <div class="flex items-center gap-0.5 px-2 py-2.5 shrink-0">
            <!-- Une seule ligne, tous les libellés visibles : ce qui dépasse défile (molette, glisser, clavier). -->
            <div
                ref="strip"
                class="side-panel-tabs flex-1 flex flex-nowrap items-center gap-0.5 min-w-0 overflow-x-auto overscroll-x-contain"
                :class="{ 'fade-start': canStart, 'fade-end': canEnd }"
                role="tablist"
                :aria-label="label"
                @wheel="onWheel"
                @scroll.passive="measure"
            >
                <button
                    v-for="t in tabs"
                    :key="t.id"
                    type="button"
                    role="tab"
                    class="shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
                    :class="mode === t.id ? 'bg-(--primary)/10 text-(--primary)' : 'text-(--text2) hover:bg-(--text)/5 hover:text-(--text)'"
                    :aria-selected="mode === t.id"
                    :data-tab="t.id"
                    @click="emit('update:mode', t.id)"
                >
                    <i class="bi" :class="t.icon" aria-hidden="true" />{{ t.label }}
                    <span
                        v-if="t.badge"
                        class="min-w-4 px-1 rounded-full text-[0.625rem] leading-4 tabular-nums text-center"
                        :class="mode === t.id ? 'bg-(--primary)/20' : 'bg-(--text)/10'"
                    >{{ t.badge }}</span>
                </button>
            </div>
            <button type="button" class="shrink-0 p-1.5 rounded-lg text-(--text2) hover:bg-(--text)/5 hover:text-(--text)" title="Fermer" aria-label="Fermer le panneau" @click="emit('close')">
                <i class="bi bi-x-lg" aria-hidden="true" />
            </button>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto px-3 pb-6" role="tabpanel">
            <slot :name="mode" />
        </div>
      </div>
    </aside>
</template>

<script setup lang="ts">
/**
 * Barre latérale des fichiers en collaboration : des onglets propres au type de fichier (plan, annotations,
 * signatures, statistiques…), « Présents » en dernier partout. Chaque onglet est un emplacement nommé d'après
 * son identifiant.
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

export interface SidePanelTab<Id extends string = string> {
    id: Id;
    label: string;
    icon: string;
    /** Petit compteur à côté du libellé (masqué à 0 ou absent). */
    badge?: number;
}

const props = defineProps<{
    tabs: readonly SidePanelTab[];
    mode: string;
    label: string;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: string): void;
    (e: 'close'): void;
}>();

// L'onglet ouvert reste en vue quand il change (ouverture sur le dernier onglet, « En direct » → Présents).
const strip = ref<HTMLElement | null>(null);
const revealActive = () => {
    const tab = strip.value?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(props.mode)}"]`);
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};
watch(() => props.mode, () => void nextTick(revealActive));

// Fondu sur le bord où des onglets sont cachés : la barre de défilement est masquée.
const canStart = ref(false);
const canEnd = ref(false);
const measure = () => {
    const el = strip.value;
    if (!el) return;
    canStart.value = el.scrollLeft > 1;
    canEnd.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
};
watch(() => props.tabs.length, () => void nextTick(measure));
let resize: ResizeObserver | null = null;
onMounted(() => {
    revealActive();
    measure();
    if (strip.value) {
        resize = new ResizeObserver(measure);
        resize.observe(strip.value);
    }
});
onBeforeUnmount(() => resize?.disconnect());

/** Molette verticale : défilement horizontal de la rangée d'onglets. */
const onWheel = (e: WheelEvent) => {
    const el = strip.value;
    if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
};
</script>

<style scoped>
/* Défile sans barre visible : la rangée reste sur une ligne, à la hauteur des onglets. */
.side-panel-tabs { scrollbar-width: none; }
.side-panel-tabs::-webkit-scrollbar { display: none; }
.side-panel-tabs.fade-end { mask-image: linear-gradient(to right, #000 calc(100% - 1.5rem), transparent); }
.side-panel-tabs.fade-start { mask-image: linear-gradient(to right, transparent, #000 1.5rem); }
.side-panel-tabs.fade-start.fade-end { mask-image: linear-gradient(to right, transparent, #000 1.5rem, #000 calc(100% - 1.5rem), transparent); }
</style>
