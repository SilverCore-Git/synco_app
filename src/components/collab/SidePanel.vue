<template>
    <aside class="w-80 shrink-0 h-full overflow-hidden border-l border-(--text)/5 bg-(--bg) text-sm" :aria-label="label" @keydown.esc.stop="emit('close')">
      <!-- Largeur fixe à l'intérieur (pas de commentaire à la racine : les Transition des parents l'exigent) : quand la
           largeur du panneau s'anime, son contenu glisse depuis la droite. -->
      <div class="w-80 h-full flex flex-col">
        <div class="flex items-start gap-0.5 px-2 py-2.5 shrink-0">
            <!-- Tous les libellés restent visibles : au-delà d'une ligne, les onglets passent à la suivante. -->
            <div class="flex flex-wrap items-center gap-0.5 min-w-0" role="tablist" :aria-label="label">
                <button
                    v-for="t in tabs"
                    :key="t.id"
                    type="button"
                    role="tab"
                    class="shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors"
                    :class="mode === t.id ? 'bg-(--primary)/10 text-(--primary)' : 'text-(--text2) hover:bg-(--text)/5 hover:text-(--text)'"
                    :aria-selected="mode === t.id"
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
            <button type="button" class="ml-auto shrink-0 p-1.5 rounded-lg text-(--text2) hover:bg-(--text)/5 hover:text-(--text)" title="Fermer" aria-label="Fermer le panneau" @click="emit('close')">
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
export interface SidePanelTab<Id extends string = string> {
    id: Id;
    label: string;
    icon: string;
    /** Petit compteur à côté du libellé (masqué à 0 ou absent). */
    badge?: number;
}

defineProps<{
    tabs: readonly SidePanelTab[];
    mode: string;
    label: string;
}>();

const emit = defineEmits<{
    (e: 'update:mode', mode: string): void;
    (e: 'close'): void;
}>();
</script>

