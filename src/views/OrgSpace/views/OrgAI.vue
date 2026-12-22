<template>
  <div class="h-full flex flex-col w-full relative">
    <AgentConversation :org-id="orgId" variant="page" :initial-prompt="pendingPrompt">
      <template #header="{ isRuntime, busy, statusText, statusFailed, statusError, totalTokens, exportJson }">
        <div class="min-h-14 pl-5 px-3 flex items-center justify-between border-b border-(--border-color) bg-(--bg2) z-10 shrink-0">
          <div class="flex items-center gap-3">
            <MobileBackBtn />
          </div>

          <div class="flex items-center gap-3">
            <span
              v-if="isRuntime"
              class="text-[11px] font-medium px-2 py-1 rounded-full flex items-center gap-1.5"
              :class="statusFailed ? 'text-red-500 bg-red-500/10' : 'text-(--text2) bg-(--text)/5'"
              :title="statusError || 'État de la conversation sur le runtime'"
            >
              <i v-if="busy" class="bi bi-arrow-repeat animate-spin"></i>
              {{ statusText }}
            </span>
            <span
              v-if="totalTokens > 0"
              class="text-[11px] font-medium text-(--text2) bg-(--text)/5 px-2 py-1 rounded-full"
              title="Total de tokens utilisés dans cette conversation"
            >
              {{ formatTokenCount(totalTokens) }} tokens
            </span>
            <!-- Mode développeur (Apparence) : la conversation en JSON, appels d'outils compris. -->
            <button
              v-if="exportJson"
              type="button"
              class="text-[11px] font-semibold text-(--text2) hover:text-(--text) bg-(--text)/5 hover:bg-(--text)/10 px-2.5 py-1 rounded-full flex items-center gap-1.5 transition-colors"
              title="Exporter la conversation en JSON (mode développeur)"
              @click="exportJson()"
            >
              <i class="bi bi-filetype-json"></i> Exporter en JSON
            </button>
            <button
              v-if="activeSessionId && !isLittleScreen"
              type="button"
              class="text-[11px] font-semibold text-(--text2) hover:text-(--text) bg-(--text)/5 hover:bg-(--text)/10 px-2.5 py-1 rounded-full flex items-center gap-1.5 transition-colors"
              title="Continuer cette conversation dans le dock, en bas à droite"
              @click="detachToDock"
            >
              <i class="bi bi-box-arrow-in-down-right"></i> Détacher dans le dock
            </button>
            <UsersBarToggle class="ml-2 text-lg text-(--text2)" />
          </div>
        </div>
      </template>

      <template #empty="{ fill }">
        <div class="flex-1 flex flex-col items-center justify-center text-center px-4">
          <h3 class="text-2xl font-bold text-(--text) mb-3 tracking-wide">Bonjour, je suis Synco AI.</h3>
          <p class="max-w-md text-sm text-(--text2) leading-relaxed mb-8">
            <template v-if="aiIsLocal">
              Je tourne entièrement en local sur votre machine. Posez-moi vos questions, demandez-moi d'analyser vos
              ressources ou de rédiger des textes, le tout en préservant 100% de votre vie privée.
            </template>
            <template v-else>
              Posez-moi vos questions, demandez-moi d'analyser vos ressources ou de rédiger des textes.
            </template>
          </p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl">
            <button
              v-for="suggestion in suggestions"
              :key="suggestion.label"
              type="button"
              class="flex flex-col items-start gap-2 p-4 rounded-2xl text-left bg-(--bg2) border border-(--border-color) hover:border-(--primary)/50 hover:bg-(--primary)/5 transition-all"
              @click="fill(suggestion.prompt)"
            >
              <i class="bi text-lg text-(--primary)" :class="suggestion.icon"></i>
              <span class="text-xs font-medium text-(--text) leading-snug">{{ suggestion.label }}</span>
            </button>
          </div>
        </div>
      </template>
    </AgentConversation>
  </div>
</template>

<script setup lang="ts">
/**
 * Page complète de Synco AI : grand écran et liste complète (ThreadsBar). Toute la conversation est dans
 * `AgentConversation.vue`, partagé avec le dock (L23) ; la page n'ajoute que son en-tête et son accueil.
 */
import { computed, nextTick, onBeforeUnmount, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import { aiIsLocal, activeSessionId, chatSessions, fetchSessions } from '@/services/AIService';
import AgentConversation from '@/components/ai/AgentConversation.vue';
import MobileBackBtn from '@/components/common/MobileBackBtn.vue';
import UsersBarToggle from '@/views/OrgSpace/components/layouts/UsersBarToggle.vue';
import { useAgentDock } from '@/composables/useAgentDock';
import { isLittleScreen, openedOrg } from '@/assets/var';

const route = useRoute();
const router = useRouter();
const orgId = computed(() => route.params.orgId as string);

const suggestions = [
  { icon: 'bi-file-earmark-text', label: 'Résumer un document partagé dans ce workspace', prompt: 'Peux-tu me résumer ' },
  { icon: 'bi-list-check', label: 'Faire le point sur les tâches en retard', prompt: 'Quelles sont mes tâches en retard ou qui arrivent bientôt à échéance ?' },
  { icon: 'bi-pencil-square', label: 'Rédiger un message professionnel', prompt: 'Rédige-moi un message pour ' },
];

function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.round(n / 1000) + 'k';
}

// La page complète est affichée : le dock renvoie vers elle (une seule surface active, L23), et une demande venue du
// dock est reprise ici (consommée une fois).
const agentDock = useAgentDock();
agentDock.enterFullPage();
onBeforeUnmount(() => agentDock.leaveFullPage());
const pendingPrompt = agentDock.takePendingPrompt();

/** « Détacher dans le dock » : la conversation passe dans le dock, la page complète se ferme (geste de l'utilisateur). */
const detachToDock = () => {
  const id = activeSessionId.value;
  const org = openedOrg.value?.id;
  if (!id || !org) return;
  const title = (chatSessions.value.find((s: { id: string }) => s.id === id)?.title as string | undefined) || 'Conversation';
  void router.push({ name: 'OrgHome', params: { orgId: org } }).then(() => agentDock.openConversation({ orgId: org, sessionId: id, title }));
};

/**
 * Quitter la page pendant une conversation : elle continue dans le dock, en bas à droite (même geste que
 * « Détacher dans le dock »). Pas sur petit écran (le dock y prendrait tout l'écran), ni en changeant d'organisation.
 */
onBeforeRouteLeave((to) => {
  const id = activeSessionId.value;
  const org = openedOrg.value?.id;
  if (!id || !org || isLittleScreen.value || to.name === 'OrgAI' || to.params.orgId !== org) return true;
  const title = (chatSessions.value.find((s: { id: string }) => s.id === id)?.title as string | undefined) || 'Conversation';
  // Après la navigation : la page complète s'est retirée, le dock peut afficher la conversation.
  const stop = router.afterEach((_to, _from, failure) => {
    stop();
    if (!failure) void nextTick(() => agentDock.openConversation({ orgId: org, sessionId: id, title }));
  });
  return true;
});

watch(() => openedOrg.value, async (org) => {
  if (org) await fetchSessions();
}, { immediate: true });
</script>
