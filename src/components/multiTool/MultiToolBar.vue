<template>
  <!-- Multi-outil : maintenir Maj fait monter cette barre du bas de l'écran (services/multiTool/shiftHold.ts).
       Mêmes actions que les boutons rapides de l'accueil (OrgHome.vue), en icônes seules. -->
  <Transition name="mt">
    <div
      v-if="open && actions.length"
      ref="barEl"
      class="mt-bar br-bar"
      role="toolbar"
      aria-label="Actions rapides"
    >
      <button
        v-for="(a, i) in actions"
        :key="a.id"
        type="button"
        class="mt-btn"
        :style="{ '--mt-i': i }"
        :title="a.label"
        :aria-label="a.label"
        @click="run(a)"
      >
        <i :class="['bi', a.icon]" aria-hidden="true"></i>
      </button>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * Monté une fois dans App.vue, après le PIN (comme le dock et les tableaux blancs). Seulement dans une org ouverte ; sans
 * clavier physique Maj n'existe pas, donc pas de condition de taille d'écran (fenêtre de bureau étroite comprise). Chaque bouton suit l'activation de son module (tableau blanc compris).
 */
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { openedOrg, todoEnabled, agendaEnabled, aiEnabled, whiteboardEnabled } from '@/assets/var';
import { useTaskPanels } from '@/composables/useTaskPanels';
import { useEventPanels } from '@/composables/useEventPanels';
import { askSyncoHome } from '@/composables/useAskSynco';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import { createShiftHold } from '@/services/multiTool/shiftHold';

interface Action { id: string; label: string; icon: string; run(orgId: string): void }

const { openDraft } = useTaskPanels();
const { openEventDraft } = useEventPanels();
const { openWhiteboard } = useWhiteboardLauncher();

const orgId = computed(() => openedOrg.value?.id ?? null);

const actions = computed<Action[]>(() => [
  todoEnabled.value && { id: 'task', label: 'Nouvelle tâche', icon: 'bi-list-check', run: () => openDraft() },
  agendaEnabled.value && { id: 'event', label: 'Nouvel évènement', icon: 'bi-calendar-plus', run: (id: string) => openEventDraft(id) },
  aiEnabled.value && { id: 'ai', label: "Demander à l'IA (Ctrl+J)", icon: 'bi-robot', run: () => { askSyncoHome(); } },
  whiteboardEnabled.value && { id: 'whiteboard', label: 'Tableau blanc (Ctrl+Maj+B)', icon: 'bi-easel', run: (id: string) => { void openWhiteboard({ orgId: id }); } },
].filter((a): a is Action => !!a));

const open = ref(false);
const barEl = useTemplateRef<HTMLElement>('barEl');
const enabled = () => !!orgId.value;

const hold = createShiftHold({
  onShow: () => { if (enabled()) open.value = true; },
  onHide: () => { open.value = false; },
});

function run(a: Action): void {
  const id = orgId.value;
  hold.dismiss();
  if (id) a.run(id);
}

// Org quittée pendant que la barre est montrée.
watch(orgId, () => { if (!enabled()) hold.reset(); });

const onKeydown = (e: KeyboardEvent) => hold.keydown(e, e.target);
const onKeyup = (e: KeyboardEvent) => hold.keyup(e);
const onPointerdown = (e: PointerEvent) => hold.pointerdown(!!barEl.value && barEl.value.contains(e.target as Node));
const onReset = () => hold.reset();
const onVisibility = () => { if (document.hidden) hold.reset(); };

onMounted(() => {
  // Phase de capture : un composant qui arrête la propagation (stopPropagation) ne nous cache pas le relâchement de Maj.
  window.addEventListener('keydown', onKeydown, true);
  window.addEventListener('keyup', onKeyup, true);
  window.addEventListener('pointerdown', onPointerdown, true);
  window.addEventListener('blur', onReset);
  document.addEventListener('visibilitychange', onVisibility);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true);
  window.removeEventListener('keyup', onKeyup, true);
  window.removeEventListener('pointerdown', onPointerdown, true);
  window.removeEventListener('blur', onReset);
  document.removeEventListener('visibilitychange', onVisibility);
  hold.reset();
});
</script>

<style scoped>
/* Centrée en bas, au-dessus de la colonne bas-droite (z 1500) mais sous les Popup (z 2000). */
.mt-bar {
  position: fixed;
  left: 50%;
  bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
  z-index: 1600;
  height: auto;
  padding: 0.3rem;
  gap: 0.3rem;
  translate: -50% 0;
}

.mt-btn {
  width: 2.6rem;
  height: 2.6rem;
  display: grid;
  place-items: center;
  border-radius: 0.65rem;
  color: var(--text2);
  font-size: 1.1rem;
  transition: background-color 0.15s, color 0.15s, transform 0.1s;
}
.mt-btn:hover {
  background: rgba(var(--primary-rgb), 0.12);
  color: var(--primary);
}
.mt-btn:active { transform: scale(0.9); }
.mt-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }

/* Monte depuis le bord bas de l'écran ; les icônes suivent l'une après l'autre. */
.mt-enter-active { transition: opacity 0.18s ease, transform 0.32s cubic-bezier(0.32, 0.72, 0, 1); }
.mt-leave-active { transition: opacity 0.14s ease, transform 0.18s ease-in; }
.mt-enter-from, .mt-leave-to { opacity: 0; transform: translateY(calc(100% + 1.5rem)); }

.mt-enter-active .mt-btn { animation: mt-icon 0.3s cubic-bezier(0.32, 0.72, 0, 1) both; animation-delay: calc(0.06s + var(--mt-i) * 0.035s); }
@keyframes mt-icon {
  from { opacity: 0; transform: translateY(8px); }
}

@media (prefers-reduced-motion: reduce) {
  .mt-enter-active, .mt-leave-active { transition: opacity 0.15s ease; }
  .mt-enter-from, .mt-leave-to { transform: none; }
  .mt-enter-active .mt-btn { animation: none; }
}
:global(html.motion-off) .mt-enter-active,
:global(html.motion-off) .mt-leave-active { transition: none; }
:global(html.motion-off) .mt-enter-active .mt-btn { animation: none; }
</style>
