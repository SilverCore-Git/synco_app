<template>
  <section
    class="agent-panel flex flex-col min-h-0 h-full w-full"
    :class="`is-${variant}`"
    :aria-label="`Synco AI : ${title}`"
    @keydown.esc.stop.prevent="dock.minimize(entry.key)"
  >
    <!-- En-tête : titre, régime, état, puis agrandir / réduire / fermer -->
    <header class="flex items-center gap-1.5 pl-4 pr-2 py-2 border-b border-(--border-color) shrink-0">
      <i class="bi bi-robot text-(--primary)" aria-hidden="true"></i>
      <h2 class="flex-1 min-w-0 truncate text-xs font-semibold text-(--text)" :title="title">{{ title }}</h2>
      <span v-if="entry.sessionId" class="regime-pill" :class="{ 'is-runtime': isRuntime }" :title="isRuntime ? 'Cette conversation tourne sur le runtime de votre organisation' : 'Cette conversation tourne avec le moteur de cet appareil'">
        <i class="bi" :class="isRuntime ? 'bi-hdd-network' : 'bi-laptop'"></i>{{ isRuntime ? 'Runtime' : 'Appareil' }}
      </span>
      <!-- Mode développeur (Apparence) : la conversation en JSON, appels d'outils compris. -->
      <button v-if="exportJson" type="button" class="br-btn" title="Exporter la conversation en JSON (mode développeur)" aria-label="Exporter la conversation en JSON" @click="exportJson()"><i class="bi bi-filetype-json"></i></button>
      <!-- Nouvelle conversation : la courante passe en barre réduite, un brouillon s'ouvre à sa place. -->
      <button v-if="entry.sessionId || entry.choose" type="button" class="br-btn" title="Nouvelle conversation" aria-label="Nouvelle conversation" @click="dock.openNew(entry.orgId)"><i class="bi bi-plus-lg"></i></button>
      <template v-if="variant === 'dock'">
        <!-- Agrandi : le même panneau, à la même place, plus large et plus haut (pas de fenêtre par-dessus l'écran). -->
        <template v-if="large">
          <button type="button" class="br-btn" title="Ouvrir la page complète" aria-label="Ouvrir la page complète" @click="openFullPage"><i class="bi bi-box-arrow-up-right"></i></button>
          <button type="button" class="br-btn" title="Taille normale" aria-label="Taille normale" @click="dock.restoreOpen(entry.key)"><i class="bi bi-arrows-angle-contract"></i></button>
        </template>
        <button v-else type="button" class="br-btn" title="Agrandir" aria-label="Agrandir" @click="dock.expand(entry.key)"><i class="bi bi-arrows-angle-expand"></i></button>
        <button type="button" class="br-btn" title="Réduire (Échap)" aria-label="Réduire" @click="dock.minimize(entry.key)"><i class="bi bi-dash-lg"></i></button>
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
        <div class="flex-1 flex flex-col justify-end gap-3">
          <p class="text-sm font-semibold text-(--text)">Que puis-je faire pour vous ?</p>
          <!-- Mêmes cartes que les suggestions de la page Synco AI, en liste dans le dock. -->
          <div class="flex flex-col gap-2">
            <button
              v-for="s in suggestions"
              :key="s.label"
              type="button"
              class="flex items-center gap-3 p-3 rounded-xl text-left bg-(--bg2) border border-(--border-color) hover:border-(--primary)/50 hover:bg-(--primary)/5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              :disabled="disabled"
              @click="send(s.prompt)"
            >
              <i class="bi text-base text-(--primary)" :class="s.icon"></i>
              <span class="text-xs font-medium text-(--text) leading-snug">{{ s.label }}</span>
            </button>
          </div>
          <button v-if="!entry.sessionId && hasSessions" type="button" class="default w-full flex items-center justify-start! gap-2 text-sm!" @click="dock.showChooser(entry.key)">
            <i class="bi bi-clock-history"></i>
            <span>{{ entry.context ? 'Ajouter à une conversation existante' : 'Reprendre une conversation' }}</span>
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
import { contextSuggestions, GENERIC_SUGGESTIONS } from '@/services/agentDock/context';
import { useAgentDock, type AgentDockEntry } from '@/composables/useAgentDock';
import { panelReady, panelSyncAction, type PanelView } from '@/services/agentDock/panelSync';

const props = defineProps<{ entry: AgentDockEntry; variant: 'dock' | 'sheet' }>();

const dock = useAgentDock();
const { fullPageOpen } = dock;
const router = useRouter();
const conv = ref<InstanceType<typeof AgentConversation> | null>(null);

const showPicker = computed(() => !props.entry.sessionId && props.entry.choose);
/** Export JSON de la conversation (mode développeur), exposé par AgentConversation ; `null` sinon. */
const exportJson = computed(() => (ready.value && !fullPageOpen.value ? conv.value?.exportJson ?? null : null));
/** État « full » du dock : le panneau agrandi sur place. */
const large = computed(() => props.variant === 'dock' && props.entry.state === 'full');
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
.regime-pill { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.1rem 0.5rem; border-radius: 999px; font-size: 0.7rem; font-weight: 600; color: var(--text2); background: color-mix(in srgb, var(--text) 7%, transparent); white-space: nowrap; }
.regime-pill.is-runtime { color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
:is(button, textarea, a):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
