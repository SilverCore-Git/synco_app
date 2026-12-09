<template>
  <section
    class="agent-panel flex flex-col min-h-0 h-full w-full"
    :class="`is-${variant}`"
    :aria-label="`Synco AI : ${title}`"
    @keydown.esc.stop.prevent="dock.minimize(entry.key)"
  >
    <!-- En-tête : titre, régime, état, puis agrandir / réduire / fermer -->
    <header class="flex items-center gap-1.5 pl-4 pr-2 py-2 border-b border-(--border-color) shrink-0">
      <span class="agent-mark" aria-hidden="true"><i class="bi bi-stars"></i></span>
      <h2 class="flex-1 min-w-0 truncate text-sm font-bold text-(--text)" :title="title">{{ title }}</h2>
      <span v-if="entry.sessionId" class="regime-pill" :class="{ 'is-runtime': isRuntime }" :title="isRuntime ? 'Cette conversation tourne sur le runtime de votre organisation' : 'Cette conversation tourne avec le moteur de cet appareil'">
        <i class="bi" :class="isRuntime ? 'bi-hdd-network' : 'bi-laptop'"></i>{{ isRuntime ? 'Runtime' : 'Appareil' }}
      </span>
      <template v-if="variant === 'dock'">
        <button type="button" class="br-btn" title="Agrandir" aria-label="Agrandir" @click="dock.expand(entry.key)"><i class="bi bi-arrows-angle-expand"></i></button>
        <button type="button" class="br-btn" title="Réduire (Échap)" aria-label="Réduire" @click="dock.minimize(entry.key)"><i class="bi bi-dash-lg"></i></button>
        <button type="button" class="br-btn" title="Fermer" aria-label="Fermer" @click="dock.close(entry.key)"><i class="bi bi-x-lg"></i></button>
      </template>
      <template v-else-if="variant === 'window'">
        <button type="button" class="br-btn" title="Ouvrir la page complète" aria-label="Ouvrir la page complète" @click="openFullPage"><i class="bi bi-box-arrow-up-right"></i></button>
        <button type="button" class="br-btn" title="Réduire dans le dock" aria-label="Réduire dans le dock" @click="dock.restoreOpen(entry.key)"><i class="bi bi-arrows-angle-contract"></i></button>
        <button type="button" class="br-btn" title="Fermer" aria-label="Fermer" @click="dock.close(entry.key)"><i class="bi bi-x-lg"></i></button>
      </template>
      <template v-else>
        <button type="button" class="br-btn" title="Réduire" aria-label="Réduire" @click="dock.minimize(entry.key)"><i class="bi bi-chevron-down"></i></button>
        <button type="button" class="br-btn" title="Fermer" aria-label="Fermer" @click="dock.close(entry.key)"><i class="bi bi-x-lg"></i></button>
      </template>
    </header>

    <div v-if="fullPageOpen" class="m-auto max-w-[16rem] px-4 text-center text-sm text-(--text2)" role="status">
      <i class="bi bi-window-stack text-2xl text-(--primary)"></i>
      <p class="mt-2">Synco AI est ouvert dans la page complète : la conversation se poursuit là-bas.</p>
    </div>

    <ConversationPicker
      v-else-if="showPicker"
      :context="entry.context"
      @pick="(id, t) => dock.resumeIn(entry.key, id, t)"
      @new="dock.startFresh(entry.key)"
    />

    <div v-else-if="!ready" class="flex-1 px-4 py-4 flex flex-col gap-3" aria-busy="true" aria-label="Chargement de la conversation">
      <div class="h-10 w-3/4 self-end rounded-2xl bg-(--text)/8 animate-pulse"></div>
      <div class="h-4 w-2/3 rounded bg-(--text)/8 animate-pulse"></div>
      <div class="h-4 w-1/2 rounded bg-(--text)/8 animate-pulse"></div>
    </div>

    <AgentConversation
      v-else
      ref="conv"
      class="flex-1"
      :org-id="entry.orgId"
      :variant="variant"
      :context="entry.context"
      :initial-prompt="entry.prompt"
      :bind-session="bindDraft"
      @context-used="entry.context = null"
      @clear-context="entry.context = null"
    >
      <template #empty="{ send, disabled }">
        <div class="dock-welcome flex-1 flex flex-col justify-end gap-4">
          <div>
            <span class="welcome-mark" aria-hidden="true"><i class="bi bi-stars"></i></span>
            <h3 class="mt-3 text-xl font-extrabold tracking-tight text-(--text) leading-tight">Que puis-je faire pour vous ?</h3>
            <p v-if="entry.context && chip" class="mt-1 text-xs text-(--text2)">{{ chip.note }}</p>
          </div>
          <ul class="flex flex-col gap-2">
            <li v-for="(s, i) in suggestions" :key="s.label" class="sugg-wrap" :style="{ '--i': i }">
              <button type="button" class="suggestion" :disabled="disabled" @click="send(s.prompt)">
                <span>{{ s.label }}</span><i class="bi bi-arrow-right sugg-go" aria-hidden="true"></i>
              </button>
            </li>
          </ul>
          <button v-if="!entry.sessionId && hasSessions" type="button" class="resume-link" @click="dock.showChooser(entry.key)">
            <i class="bi bi-clock-history"></i>{{ entry.context ? 'Ajouter à une conversation existante' : 'Reprendre une conversation' }}
          </button>
        </div>
      </template>
    </AgentConversation>
  </section>
</template>

<script setup lang="ts">
/**
 * Panneau du dock (L23) : en-tête du dock autour de la conversation complète `AgentConversation.vue`, partagée avec
 * la page. Un brouillon ouvert depuis un outil commence par le choix « reprendre ou commencer » (ConversationPicker).
 */
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AgentConversation from '@/components/ai/AgentConversation.vue';
import ConversationPicker from './ConversationPicker.vue';
import { activeSessionId, activeSessionIsRuntime, chatSessions, loadSession, newSession } from '@/services/AIService';
import { contextChip, contextSuggestions, GENERIC_SUGGESTIONS } from '@/services/agentDock/context';
import { useAgentDock, type AgentDockEntry } from '@/composables/useAgentDock';
import { panelReady, panelSyncAction, type PanelView } from '@/services/agentDock/panelSync';

const props = defineProps<{ entry: AgentDockEntry; variant: 'dock' | 'window' | 'sheet' }>();

const dock = useAgentDock();
const { fullPageOpen } = dock;
const router = useRouter();
const conv = ref<InstanceType<typeof AgentConversation> | null>(null);

/** La fenêtre agrandie a déjà sa liste à gauche : le choix n'y est pas répété. */
const showPicker = computed(() => !props.entry.sessionId && props.entry.choose && props.variant !== 'window');
const session = computed(() => chatSessions.value.find((s: { id: string }) => s.id === props.entry.sessionId));
const title = computed(() => (showPicker.value ? 'Synco AI' : (session.value?.title as string | undefined) || props.entry.title));
watch(() => session.value?.title as string | undefined, t => { if (t) dock.setTitle(props.entry.key, t); });
const hasSessions = computed(() => chatSessions.value.length > 0);


const loading = ref(false);
const view = (): PanelView => ({ sessionId: props.entry.sessionId, full: fullPageOpen.value, picking: showPicker.value, active: activeSessionId.value });
/** Le panneau n'affiche que sa conversation (un brouillon : une page blanche) ; rien tant que la page complète est ouverte. */
const ready = computed(() => panelReady({ ...view(), loading: loading.value }));
const isRuntime = computed(() => ready.value && !!props.entry.sessionId && activeSessionIsRuntime.value);

// Rend active la conversation de l'entrée (ou une page blanche pour un brouillon) quand le panneau peut l'afficher.
watch([() => props.entry.sessionId, fullPageOpen, showPicker, activeSessionId], async ([sessionId, full, picking, active], old) => {
  const action = panelSyncAction({ sessionId, full, picking, active }, old && old[1] !== undefined && old[3] !== undefined ? { active: old[3], full: old[1] } : undefined);
  if (action === 'reset') newSession();
  else if (action === 'fork') dock.forkToDraft(props.entry.key);
  else if (action === 'load' && sessionId) {
    loading.value = true;
    try { await loadSession(sessionId); } finally { loading.value = false; }
  }
}, { immediate: true });

const chip = computed(() => (props.entry.context ? contextChip(props.entry.context) : null));
const suggestions = computed(() => (props.entry.context ? contextSuggestions(props.entry.context.kind) : GENERIC_SUGGESTIONS));

/** Seul le tour lancé par ce panneau lie le brouillon (appelé même si le panneau a été démonté entre-temps). */
const entryKey = props.entry.key;
const bindDraft = (id: string, t: string) => dock.bindSession(entryKey, id, t || undefined);

/** « Ouvrir la page complète » : la conversation active devient celle de la page, le dock se replie. */
function openFullPage(): void {
  const text = conv.value?.draftText() ?? '';
  if (text) dock.setPendingPrompt(text);
  else if (!props.entry.sessionId && props.entry.prompt) dock.setPendingPrompt(props.entry.prompt);
  dock.minimize(props.entry.key);
  void router.push({ name: 'OrgAI', params: { orgId: props.entry.orgId } });
}
</script>

<style scoped>
.agent-mark { display: grid; place-items: center; width: 1.75rem; height: 1.75rem; border-radius: 0.6rem; background: var(--primary); color: #fff; font-size: 0.85rem; flex-shrink: 0; transform: rotate(-6deg); }
.regime-pill { display: inline-flex; align-items: center; gap: 0.3rem; height: 1.4rem; padding: 0 0.5rem; border-radius: 999px; font-size: 0.7rem; font-weight: 600; color: var(--text2); background: color-mix(in srgb, var(--text) 7%, transparent); white-space: nowrap; }
.regime-pill.is-runtime { color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
/* Suggestions : lignes de liste au rayon des cartes (0,8 rem), la flèche avance au survol. */
.suggestion { width: 100%; display: flex; align-items: center; gap: 0.6rem; padding: 0.65rem 0.85rem; border-radius: 0.8rem; text-align: left; font-size: 0.8rem; font-weight: 600; color: var(--text); background: var(--bg2); border: 1px solid var(--border-color); transition: border-color 0.15s, background-color 0.15s; }
.suggestion > span { flex: 1; min-width: 0; }
.sugg-go { color: var(--text2); font-size: 0.8rem; transition: transform 0.15s, color 0.15s; }
.suggestion:hover:not(:disabled) { border-color: color-mix(in srgb, var(--primary) 55%, transparent); background: color-mix(in srgb, var(--primary) 7%, transparent); }
.suggestion:hover:not(:disabled) .sugg-go { color: var(--primary); transform: translateX(3px); }
.suggestion:disabled { opacity: 0.5; cursor: not-allowed; }
.welcome-mark { display: grid; place-items: center; width: 2.6rem; height: 2.6rem; border-radius: 0.9rem; font-size: 1.15rem; color: #fff; background: var(--primary); box-shadow: 0 10px 24px color-mix(in srgb, var(--primary) 30%, transparent); transform: rotate(-6deg); }
.sugg-wrap { animation: sugg-in 0.26s ease-out both; animation-delay: calc(var(--i) * 60ms); }
/* Même gabarit que les contrôles du composeur (2 rem, rayon 0,6 rem). */
.resume-link { align-self: flex-start; display: inline-flex; align-items: center; gap: 0.45rem; height: 2rem; padding: 0 0.65rem; border-radius: 0.6rem; font-size: 0.78rem; font-weight: 600; color: var(--text2); transition: background-color 0.15s, color 0.15s; }
.resume-link:hover { color: var(--text); background: color-mix(in srgb, var(--text) 9%, transparent); }
@keyframes sugg-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .sugg-wrap { animation: none; } .sugg-go { transition: none; } .suggestion:hover:not(:disabled) .sugg-go { transform: none; } }
:is(button, textarea, a):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
