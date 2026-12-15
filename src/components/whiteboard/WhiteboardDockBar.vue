<template>
  <!-- Tableau blanc rabattu : une barre dans la colonne bas-droite, comme une tâche ou un évènement réduits. -->
  <Transition name="wb-bar">
    <div v-if="floating && minimized && barInfo" class="wb-bar br-bar touch-pan-y">
      <button type="button" class="flex-1 min-w-0 h-full flex items-center gap-2 pl-3 text-left" :title="`Déplier : ${barInfo.title}`" @click="restoreWhiteboard">
        <i class="bi bi-easel text-(--primary)" aria-hidden="true"></i>
        <span class="flex-1 min-w-0 truncate text-sm font-semibold text-(--text)">{{ barInfo.title }}</span>
        <span v-if="barInfo.status" class="text-[11px] whitespace-nowrap text-(--text2)">{{ barInfo.status }}</span>
      </button>
      <button type="button" class="br-btn mr-1" :aria-label="`Fermer : ${barInfo.title}`" title="Fermer" @click="closeFloatingWhiteboard">
        <i class="bi bi-x-lg" aria-hidden="true"></i>
      </button>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';

const { floating, minimized, barInfo, restoreWhiteboard, closeFloatingWhiteboard } = useWhiteboardLauncher();
</script>

<style scoped>
.wb-bar { width: var(--br-width, 25rem); max-width: 100%; flex-shrink: 0; }
.wb-bar button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
/* Arrive après le repli de la fenêtre (même coin), repart quand elle se rouvre. */
.wb-bar-enter-active { transition: opacity 0.2s ease 0.12s, transform 0.28s cubic-bezier(0.32, 0.72, 0, 1) 0.12s; }
.wb-bar-leave-active { transition: opacity 0.14s ease, transform 0.18s ease; }
.wb-bar-enter-from, .wb-bar-leave-to { opacity: 0; transform: translateY(10px) scale(0.97); }
@media (prefers-reduced-motion: reduce) {
  .wb-bar-enter-active, .wb-bar-leave-active { transition: opacity 0.15s ease; }
  .wb-bar-enter-from, .wb-bar-leave-to { transform: none; }
}
:global(html.motion-off) .wb-bar-enter-active, :global(html.motion-off) .wb-bar-leave-active { transition: none; }
</style>
