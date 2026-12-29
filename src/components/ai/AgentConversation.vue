<template>
  <div class="agent-conv h-full min-h-0 w-full flex flex-col relative" :class="compact ? 'is-compact' : 'is-page'">
    <slot
      name="header"
      :isRuntime="isRuntime"
      :busy="uiBusy"
      :statusText="isRuntime ? statusLabel(runtime.status.value) : ''"
      :statusFailed="runtime.status.value === 'failed'"
      :statusError="runtime.error.value"
      :totalTokens="cumulativeUsage.totalTokens"
      :active="active"
      :exportJson="devExport"
    />

    <!-- Surface inactive : la même conversation est déjà ouverte ailleurs (une seule surface décide, L23). -->
    <div v-if="!active" class="m-auto max-w-[17rem] px-4 text-center text-sm text-(--text2)" role="status">
      <i class="bi bi-window-stack text-2xl text-(--primary)"></i>
      <p class="mt-2">Synco AI est ouvert dans la page complète : la conversation se poursuit là-bas.</p>
    </div>

    <template v-else>
      <p v-if="!online" class="conv-banner tone-info" role="status"><i class="bi bi-wifi-off"></i> Vous êtes hors ligne : lecture possible, écriture et validation désactivées.</p>

      <!-- Conversation lisible par le serveur : jamais présentée comme chiffrée (audit FC7) -->
      <p v-if="aiSessionNotEncrypted" class="conv-banner tone-warn"><i class="bi bi-unlock-fill"></i> Conversation non chiffrée de bout en bout : le serveur peut en lire le contenu.</p>

      <!-- Conversation runtime : état du lien (reprise, runtime hors ligne = lecture seule) -->
      <p v-if="runtimeBanner" class="conv-banner" :class="runtimeBanner.tone === 'info' ? 'tone-info' : runtimeBanner.tone === 'warning' ? 'tone-warn' : 'tone-error'" role="status">
        <i class="bi" :class="runtimeBanner.tone === 'info' ? 'bi-arrow-repeat' : 'bi-cloud-slash'"></i>{{ runtimeBanner.text }}
      </p>
      <p v-if="compact && isRuntime && runtime.error.value" class="conv-banner tone-error" role="alert"><i class="bi bi-exclamation-octagon"></i>{{ runtime.error.value }}</p>

      <!-- Fil -->
      <div
        ref="chatContainer"
        class="conv-thread flex-1 min-h-0 overflow-y-auto flex flex-col w-full"
        :class="compact ? 'px-4 py-4 gap-4' : 'p-6 space-y-6 max-w-5xl mx-auto'"
        @scroll="onChatScroll"
      >
        <div v-if="visibleMessages.length === 0" class="flex-1 flex flex-col min-h-0">
          <slot name="empty" :fill="fillPrompt" :send="sendPrompt" :disabled="!canType || composerLocked || !online" />
        </div>

        <template v-for="(msg, index) in messages" :key="index">
          <div v-if="isVisible(msg)" class="flex w-full" :class="msg.role === 'user' ? 'justify-end' : 'justify-start'">

            <!-- Message de l'utilisateur : bulle claire à droite, contexte joint résumé en une ligne -->
            <div v-if="msg.role === 'user'" class="user-bubble text-sm leading-relaxed" :class="compact ? 'max-w-[85%]' : 'max-w-[75%]'">
              <div class="prose prose-invert max-w-none prose-sm" @click="handleLinks">
                <MarkdownRender :content="cleanAiContent(splitContext(msg.content || '').text)" mode="chat" />
              </div>
              <p v-if="splitContext(msg.content || '').contextLine" class="mt-1 flex items-center gap-1 text-[11px] text-(--text2)"><i class="bi bi-paperclip"></i><span class="truncate">{{ splitContext(msg.content || '').contextLine }}</span></p>
              <p v-if="msg.queued" class="mt-1 text-[11px] text-(--text2)"><i class="bi bi-hourglass-split"></i> En file : traité dès que Synco AI a fini.</p>
            </div>

            <!-- Tour de l'agent : texte et outils entrelacés (cartes de plan, sous-tâches, étapes, résultats) -->
            <div v-else-if="msg.viaAgentLoop" class="w-full text-sm leading-relaxed text-(--text)">
              <AgentTurn :parts="msg.parts || []" :is-generating="uiBusy && index === messages.length - 1" @open-task="openAiTask">
                <template #plan="{ toolCallId }">
                  <RuntimePlanPanel
                    v-if="activeSessionId"
                    :org-id="orgId"
                    :session-id="activeSessionId"
                    :tool-call-id="toolCallId"
                    :offline="planOffline"
                    :queued-message="lastQueuedText"
                  />
                </template>
                <template #artifact="{ messageId, toolCallId, artifactId }">
                  <RuntimeArtifact
                    v-if="activeSessionId && isRuntime"
                    :org-id="orgId"
                    :session-id="activeSessionId"
                    :message-id="messageId"
                    :tool-call-id="toolCallId"
                    :artifact-id="artifactId"
                    :offline="planOffline"
                  />
                </template>
              </AgentTurn>
              <p v-if="msg.usage" class="text-[11px] text-(--text2)/70 mt-1">
                {{ formatTokenCount(msg.usage.totalTokens) }} tokens<template v-if="msg.usage.reasoningTokens"> (dont {{ formatTokenCount(msg.usage.reasoningTokens) }} de raisonnement)</template>
              </p>
            </div>

            <!-- Tour de l'agent, ancien chemin (local/personnalisé) -->
            <div v-else class="w-full text-sm leading-relaxed text-(--text)">
              <div v-if="msg.content" class="prose prose-invert max-w-none prose-sm" @click="handleLinks">
                <MarkdownRender :content="cleanAiContent(msg.content)" mode="chat" />
              </div>
              <div v-else-if="isGenerating && !msg.tool_call" class="flex gap-1 py-2">
                <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 0ms"></div>
                <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 150ms"></div>
                <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 300ms"></div>
              </div>

              <div v-if="msg.tool_call" class="mt-3 bg-(--bg2)/60 border border-(--text)/10 rounded-xl p-4">
                <div class="flex items-center gap-2 mb-2 text-(--primary) font-bold text-xs uppercase">
                  <i class="bi bi-search" v-if="msg.tool_call.name === 'search_messages'"></i>
                  <i class="bi bi-book" v-else-if="isDocumentationTool(msg.tool_call.name)"></i>
                  <i class="bi bi-check2-square" v-else-if="msg.tool_call.name === 'read_tasks'"></i>
                  <i class="bi bi-wrench-adjustable-circle" v-else></i>
                  {{ msg.tool_call.name === 'search_messages' ? 'Recherche Globale' :
                    isDocumentationTool(msg.tool_call.name) ? 'Consultation de la documentation' :
                    msg.tool_call.name === 'read_tasks' ? 'Lecture des tâches' : "Demande d'action" }}
                </div>
                <p class="text-sm" v-if="msg.tool_call.name === 'search_messages'">
                  Je fouille dans tous vos espaces pour trouver :
                  <span class="text-(--text) font-bold inline-block bg-(--text)/10 px-2 py-0.5 rounded ml-1">"{{ getSearchQuery(msg.tool_call.arguments) }}"</span>
                </p>
                <p class="text-sm" v-else-if="isDocumentationTool(msg.tool_call.name)">Je consulte la documentation officielle de Synco pour vous répondre avec précision.</p>
                <p class="text-sm" v-else-if="msg.tool_call.name === 'read_tasks'">Je consulte votre liste de tâches et son état d'avancement.</p>
                <p class="text-sm" v-else>Exécution de <code class="bg-black/50 px-2 py-1 rounded text-(--primary) font-bold">{{ msg.tool_call.name }}</code></p>

                <div class="mt-4 text-(--text2) text-xs font-medium flex items-center gap-2" v-if="msg.tool_call.status === 'pending'"><i class="bi bi-hourglass-split"></i> En attente de ta confirmation ci-dessous...</div>
                <div v-else-if="msg.tool_call.status === 'executing'" class="text-(--primary) text-xs font-bold mt-3 flex items-center gap-2">
                  <div class="w-3 h-3 border-2 border-(--primary) border-t-transparent rounded-full animate-spin"></div> Exécution en cours...
                </div>
                <div v-else-if="msg.tool_call.status === 'accepted'" class="text-green-500 text-xs font-bold mt-3"><i class="bi bi-check-lg mr-1"></i> Action acceptée et exécutée.</div>
                <div v-else-if="msg.tool_call.status === 'rejected'" class="text-red-500 text-xs font-bold mt-3"><i class="bi bi-x-lg mr-1"></i> Action refusée.</div>

                <template v-if="msg.tool_call.status === 'accepted'">
                  <div v-if="toolData(index)?.name === 'search_messages' && toolData(index)?.results?.length > 0" class="mt-4 flex flex-col gap-4 pt-4 border-t border-(--text)/10">
                    <div class="text-xs text-(--text)/50 uppercase font-bold tracking-wider">Résultats trouvés :</div>
                    <div v-for="res in toolData(index)?.results" :key="res.id" class="bg-black/30 border border-(--border-color) rounded-xl overflow-hidden">
                      <div class="px-3 py-2 bg-(--text)/5 border-b border-(--border-color) flex justify-between items-center text-[10px] text-(--text)/50 uppercase font-bold tracking-wider">
                        <div class="flex items-center gap-1.5 truncate pr-2">
                          <i class="bi bi-folder2-open"></i>
                          <span class="truncate">{{ getSpaceAndThreadName(res.workspaceId, res.metadata?.threadId).spaceName }}</span>
                          <i class="bi bi-chevron-right text-[8px] opacity-50"></i>
                          <i class="bi bi-hash"></i>
                          <span class="truncate">{{ getSpaceAndThreadName(res.workspaceId, res.metadata?.threadId).threadName }}</span>
                        </div>
                        <button type="button" class="text-(--primary) hover:text-(--primary-hover) transition-colors flex items-center shrink-0" @click="router.push(`/${orgId}/${res.workspaceId}/${res.metadata?.threadId}?select=${res.id}`)">
                          <i class="bi bi-box-arrow-up-right mr-1"></i> Se téléporter
                        </button>
                      </div>
                      <ThreadMessage :msg="searchHitMessage(res)" :isReadOnly="true" @select="router.push(`/${orgId}/${res.workspaceId}/${res.metadata?.threadId}?select=${res.id}`)" />
                    </div>
                  </div>

                  <div v-if="toolData(index)?.name === 'create_task' && toolData(index)?.results" class="mt-4 pt-4 border-t border-(--text)/10">
                    <div class="created-card" @click="openAiTask(toolData(index)?.results)">
                      <div class="flex items-center gap-3">
                        <i class="bi bi-circle text-gray-400 text-xl"></i>
                        <div>
                          <p class="text-sm font-bold text-(--text) leading-snug">{{ toolData(index)?.results.title }}</p>
                          <p class="text-xs text-(--text)/40 mt-0.5" v-if="toolData(index)?.results.description">{{ toolData(index)?.results.description.substring(0, 50) }}{{ toolData(index)?.results.description.length > 50 ? '...' : '' }}</p>
                        </div>
                      </div>
                      <span class="created-open">Ouvrir <i class="bi bi-box-arrow-up-right"></i></span>
                    </div>
                  </div>

                  <div v-if="toolData(index)?.name === 'create_space' && toolData(index)?.results" class="mt-4 pt-4 border-t border-(--text)/10">
                    <div class="created-card" @click="router.push(`/${orgId}/${toolData(index)?.results.id}/`)">
                      <div class="flex items-center gap-3">
                        <img v-if="toolData(index)?.results.logo?.startsWith('data:image')" :src="toolData(index)?.results.logo" class="w-8 h-8 rounded-md object-cover" />
                        <i v-else class="bi text-xl text-(--primary)" :class="toolData(index)?.results.logo || 'bi-folder'"></i>
                        <div>
                          <p class="text-sm font-bold text-(--text) leading-snug">{{ toolData(index)?.results.name }}</p>
                          <p class="text-xs text-(--text)/40 mt-0.5">Espace de travail</p>
                        </div>
                      </div>
                      <span class="created-open">Ouvrir <i class="bi bi-box-arrow-up-right"></i></span>
                    </div>
                  </div>

                  <div v-if="toolData(index)?.name === 'create_thread' && toolData(index)?.results" class="mt-4 pt-4 border-t border-(--text)/10 flex flex-col gap-2">
                    <div v-for="th in toolData(index)?.results" :key="th.id" class="created-card" @click="router.push(`/${orgId}/${th.workspaceId || 'home'}/${th.id}`)">
                      <div class="flex items-center gap-3">
                        <i class="bi text-xl text-(--primary)" :class="th.type === 'vocal' ? 'bi-volume-up-fill' : 'bi-hash'"></i>
                        <div>
                          <p class="text-sm font-bold text-(--text) leading-snug">{{ th.name }}</p>
                          <p class="text-xs text-(--text)/40 mt-0.5">Salon {{ th.type === 'vocal' ? 'vocal' : 'textuel' }}</p>
                        </div>
                      </div>
                      <span class="created-open">Rejoindre <i class="bi bi-box-arrow-up-right"></i></span>
                    </div>
                  </div>
                </template>
              </div>

              <p v-if="msg.usage" class="text-[11px] text-(--text2)/70 mt-1">
                {{ formatTokenCount(msg.usage.totalTokens) }} tokens<template v-if="msg.usage.reasoningTokens"> (dont {{ formatTokenCount(msg.usage.reasoningTokens) }} de raisonnement)</template>
              </p>
            </div>
          </div>
        </template>
      </div>

      <Transition name="fade">
        <button
          v-if="showScrollToBottom"
          type="button"
          class="to-bottom absolute left-1/2 -translate-x-1/2 z-10 w-9 h-9 rounded-full bg-(--bg2) border border-(--border-color) shadow-lg flex items-center justify-center text-(--text2) hover:text-(--text) hover:border-(--primary)/40 transition-colors"
          :class="compact ? 'bottom-36' : 'bottom-24'"
          title="Aller en bas"
          aria-label="Aller en bas"
          @click="scrollToBottom()"
        >
          <i class="bi bi-arrow-down text-sm"></i>
        </button>
      </Transition>

      <LocalModelPanel v-if="aiIsLocal && aiPrefsReady" />

      <!-- Pied : décision en attente, souvenirs utilisés, modèle/effort/runtime, ressources, composeur -->
      <div class="conv-foot border-t border-(--border-color) shrink-0 relative" :class="compact ? 'p-2 flex flex-col gap-1.5' : 'p-1'">
        <Transition name="fade-slide-in-up">
          <div v-if="pendingAction" :key="pendingAction.tool.toolCallId" class="w-full" :class="compact ? '' : 'max-w-5xl mx-auto mb-2'">
            <PendingActionBar
              :tool="pendingAction.tool"
              :org-id="orgId"
              :session-id="activeSessionId"
              :guard="isRuntime ? webGuard : (localWebGuards[pendingAction.tool.toolCallId] ?? null)"
              :guard-state="isRuntime ? webGuardState : localWebGuardState(pendingAction.tool)"
              @accept="acceptPendingAction()"
              @always-accept="acceptPendingAction(true)"
              @reject="rejectPendingAction()"
              @answer="(value) => acceptPendingAction(false, value)"
              @image="(base64) => acceptPendingAction(false, base64)"
            />
          </div>
        </Transition>

        <MemoryUsedNote />

        <!-- Composeur : pièces jointes, champ, puis barre d'outils (joindre, modèle, réflexion, runtime, envoyer). -->
        <form
          data-br-obstacle
          class="composer relative w-full flex flex-col border transition-all"
          :class="[compact ? '' : 'max-w-5xl mx-auto shadow-2xl', inputLocked ? 'is-locked' : 'is-ready']"
          @submit.prevent="sendMessage"
        >
          <div v-if="(context && chip) || hasDraftRefs" class="composer-tray">
            <div v-if="context && chip" class="ctx-chip" :title="chip.note">
              <i class="bi" :class="CONTEXT_ICON[context.kind]"></i>
              <span class="ctx-title">{{ chip.title }}</span>
              <span class="ctx-detail">{{ chip.detail }}</span>
              <button type="button" class="chip-x" aria-label="Retirer le contexte" title="Retirer le contexte" @click="emit('clear-context')"><i class="bi bi-x-lg"></i></button>
            </div>
            <ResourcePicker mode="chips" :scope="attachScope" :org-id="orgId" />
          </div>

          <div class="composer-input" :class="compact ? 'px-3 pt-2' : 'px-4 pt-3'">
            <ThreadTextarea ref="chatInputRef" v-model="inputMsg" :placeholder="placeholder" :disabled="inputLocked" @send="sendMessage" />
          </div>

          <div class="composer-bar" :class="compact ? 'px-1.5 pb-1.5' : 'px-2.5 pb-2.5'">
            <ResourcePicker mode="button" :scope="attachScope" :org-id="orgId" :allow-dm="isRuntime" :disabled="inputLocked" />
            <AiComposerControls :busy="uiBusy" :compact="compact" />
            <button
              type="button"
              class="send-btn ml-auto shrink-0"
              :class="showStop ? 'is-stop' : ''"
              :disabled="!canType || runtimeReadOnly || !online || (!inputMsg.trim() && !showStop)"
              :title="showStop ? 'Annuler' : 'Envoyer'"
              :aria-label="showStop ? 'Annuler' : 'Envoyer'"
              @click="primaryAction()"
            >
              <i class="bi" :class="showStop ? 'bi-stop-fill' : 'bi-send-fill'"></i>
            </button>
          </div>
        </form>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * Conversation Synco AI complète (L23, PC169), partagée par la page `OrgAI.vue` et le dock (panneau, fenêtre agrandie,
 * feuille mobile) : envoi et flux dans les trois régimes (local, serveur, runtime), cartes de plan et de confirmation,
 * garde web et décision `confirm` chiffrée, `ask_question`, clé sécurisée et clé collée, étapes, sous-tâches, accord de
 * modèle, ressources jointes, « Retenir » et souvenirs utilisés, fichiers et références, modèle, effort, runtime.
 *
 * Une seule source de vérité : les cartes ne sont montées qu'ici, et toute décision passe par `createDecider`
 * (services/agentConversation/decision.ts). La conversation lue est la conversation active de l'app ; une seule surface
 * est active à la fois (surface.ts), la page gagnant sur le dock.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { localLLM } from '@/services/LocalLLMService';
import {
  aiService, aiIsLocal, aiIsClientDriven, aiSessionNotEncrypted, aiPrefsReady, aiSessionMessages, syncConversation, activeSyncTarget, fetchSessions,
  activeSessionId, clientAgentTurn, resumeClientAgent, activeSessionIsRuntime, loadSession, convertStoredMessagesToChatMessages, chatSessions,
} from '@/services/AIService';
import useSettingsItem from '@/composables/useSettingsItem';
import { downloadConversationExport } from '@/services/agentConversation/exportConversation';
import ThreadTextarea from '@/views/OrgSpace/components/common/ThreadTextarea.vue';
import ThreadMessage from '@/views/OrgSpace/components/common/ThreadMessage.vue';
import AgentTurn from '@/views/OrgSpace/components/ai/AgentTurn.vue';
import PendingActionBar from '@/views/OrgSpace/components/ai/PendingActionBar.vue';
import LocalModelPanel from '@/views/OrgSpace/components/ai/LocalModelPanel.vue';
import AiComposerControls from '@/views/OrgSpace/components/ai/AiComposerControls.vue';
import RuntimePlanPanel from '@/views/OrgSpace/components/ai/RuntimePlanPanel.vue';
import MarkdownRender from '@/views/OrgSpace/views/MarkdownRender.vue';
import type { TurnPart, ToolStep } from '@/views/OrgSpace/components/ai/agentTypes';
import ResourcePicker from '@/components/ai/ResourcePicker.vue';
import MemoryUsedNote from '@/components/ai/MemoryUsedNote.vue';
import RuntimeArtifact from '@/services/aiRuntime/artifacts/RuntimeArtifact.vue';
import { useTaskPanels } from '@/composables/useTaskPanels';
import { useToast } from '@/composables/useToast';
import { recordUsage, recordRuntimeUsage, recordRuntimeTool } from '@/services/aiUsageStats';
import { useRuntimeConversation } from '@/services/aiRuntime/conversation/useRuntimeConversation';
import { connectRuntimeConversation } from '@/services/aiRuntime/conversation/connect';
import { linkBanner, statusLabel, isBusyStatus } from '@/services/aiRuntime/conversation/status';
import type { TranscriptMessage } from '@/services/aiRuntime/conversation/transcript';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { isWebGuardTool, type WebGuard } from '@/services/aiRuntime/conversation/webGuard';
import { isApiWebTool, runApiWebTool } from '@/services/agent/web/apiWebTools';
import { checkWebCall, toWebGuard } from '@/services/agent/web/localWebCheck';
import { useWebGuard } from '@/services/aiRuntime/conversation/useWebGuard';
import { fetchPendingToolCall } from '@/services/aiRuntime/conversation/wiring';
import { openConversationKey } from '@/services/aiRuntime';
import sfetch from '@/assets/utils/sfetch';
import { deliverKeyBatches, splitKeyBatches } from '@/services/threadKeyBatches';
import { searchLocalIndex } from '@/services/agent/localMessageSearch';
import { generateThreadKey, encryptThreadKeyForMember } from '@/assets/utils/crypto';
import { resolveRecipientKey } from '@/assets/utils/keyTrust';
import { adoptCreatedKey } from '@/assets/utils/keyAttestation';
import { openedOrg, user } from '@/assets/var';
import { createFolderRequest, createTextFile } from '@/services/fileActions';
import { planClientTool } from '@/services/aiRuntime/planKinds';
import { neverAutoTool } from '@/services/aiRuntime/planKinds/orgConfigClient';
import { isDocumentationTool, runDocumentationTool } from '@/services/DocumentationService';
import { autoFocus } from '@/assets/utils/autoFocus';
import { guardSecretPaste } from '@/services/agent/secretPasteGuard';
import { PROPOSE_MEMORY, proposeMemoryResult } from '@/services/agent/proposeMemoryTool';
import { composeOutgoing, contextChip, splitContext, type AgentContext, type AgentContextKind } from '@/services/agentDock/context';
import { draftOf, takeDraft } from '@/services/aiRuntime/conversation/attachmentsDraft';
import { buildLocationLine, describeRoute, openLayers, type LocationLookup } from '@/services/agentDock/appLocation';
import { acquireSurface, agentTurnRunning } from '@/services/agentConversation/surface';
import { claimDecision, createDecider, settleDecision } from '@/services/agentConversation/decision';
import { startTurn, type TurnGuard } from '@/services/agentConversation/turn';
import { resolvePendingSeal } from '@/services/aiRuntime/conversation/pendingSeal';

const props = withDefaults(defineProps<{
  orgId: string;
  /** `page` : grand écran ; `dock`, `window`, `sheet` : panneau du dock, fenêtre agrandie, feuille mobile. */
  variant?: 'page' | 'dock' | 'window' | 'sheet';
  /** Élément de l'outil joint au prochain message (« Demander à Synco AI »). */
  context?: AgentContext | null;
  /** Demande déjà écrite, reprise dans le composeur au montage. */
  initialPrompt?: string;
  /**
   * Le tour lancé ici vient de créer la conversation (liaison synchrone d'un brouillon du dock). Une fonction plutôt
   * qu'un évènement : elle est appelée même si la surface a été démontée pendant le tour.
   */
  bindSession?: ((sessionId: string, title: string) => void) | null;
  /**
   * Contexte vivant de la surface, recalculé à chaque envoi et joint au message (ex. l'appel en cours dans la barre de
   * l'appel : participants, transcription). Contrairement à `context`, il n'est pas consommé par le premier message.
   */
  liveContext?: (() => string) | null;
}>(), { variant: 'page', context: null, initialPrompt: '', bindSession: null, liveContext: null });

const emit = defineEmits<{
  /** Le contexte joint est parti avec un message. */
  'context-used': [];
  'clear-context': [];
}>();

const router = useRouter();
const route = useRoute();
const toast = useToast();
const compact = computed(() => props.variant !== 'page');

// Une seule surface active (page > dock) : elle seule ouvre le flux, écrit et décide.
const surface = acquireSurface(props.variant === 'page' ? 'page' : 'dock');
const active = surface.active;
onBeforeUnmount(() => surface.release());

const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
const setOnline = () => { online.value = navigator.onLine; };
onMounted(() => { window.addEventListener('online', setOnline); window.addEventListener('offline', setOnline); });
onBeforeUnmount(() => { window.removeEventListener('online', setOnline); window.removeEventListener('offline', setOnline); });

// Le rendu markdown passe par MarkdownRender.vue (jamais de v-html sur le contenu de l'agent) ; il ne reste ici que le
// nettoyage propre à l'IA : les blocs <tool_call> internes et un <think> mal fermé ne s'affichent jamais.
const cleanAiContent = (text: string) => text
  .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/g, '')
  .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '');

/** Références cliquables : un lien interne navigue dans l'app (le dock reste ouvert). */
const handleLinks = (e: MouseEvent) => {
  const target = (e.target as HTMLElement).closest('a');
  const href = target?.getAttribute('href');
  if (href && href.startsWith('/')) { e.preventDefault(); void router.push(href); }
};

interface SpaceLike { id: string; name?: string; threads?: { id: string; name?: string }[] }
const getSpaceAndThreadName = (workspaceId: string, threadId: string) => {
  const spaces = (openedOrg.value?.spaces ?? []) as SpaceLike[];
  const space = spaces.find(s => s.id === workspaceId);
  const thread = space?.threads?.find(t => t.id === threadId);
  return { spaceName: space?.name || 'Espace inconnu', threadName: thread?.name || 'Salon inconnu' };
};

const getSearchQuery = (args: unknown): string => {
  try {
    if (args && typeof args === 'object') return String((args as { query?: unknown }).query ?? JSON.stringify(args));
    const parsed = JSON.parse(String(args)) as { query?: unknown };
    return String(parsed.query ?? args);
  } catch {
    return String(args);
  }
};

interface ChatMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  tool_call?: { toolCallId?: string; name: string; arguments: string; status: 'pending' | 'accepted' | 'rejected' | 'executing' | 'done' | 'error' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- résultats hérités de l'ancien parseur, de forme libre
  tool_data?: any;
  /** Message déposé pendant que la conversation runtime travaille : traité dès qu'elle a fini. */
  queued?: boolean;
  /** Tour de la boucle d'agent : texte et outils entrelacés dans `parts`. */
  viaAgentLoop?: boolean;
  parts?: TurnPart[];
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number; reasoningTokens: number };
}

const messages = aiSessionMessages as unknown as Ref<ChatMessage[]>;
const isVisible = (m: ChatMessage) => m.role !== 'system' && !(m.role === 'user' && m.content?.startsWith('[SYSTEM]'));
const visibleMessages = computed(() => messages.value.filter(isVisible));
const toolData = (index: number) => messages.value[index + 1]?.tool_data;

interface SearchHit { id: string; textContent?: string; workspaceId?: string; metadata?: { threadId?: string; createdAt?: string; senderName?: string; senderAvatar?: string } }
const searchHitMessage = (res: SearchHit) => ({
  id: res.id,
  content: res.textContent,
  createdAt: res.metadata?.createdAt ? new Date(res.metadata.createdAt) : new Date(),
  sender: { name: res.metadata?.senderName || 'Auteur inconnu', avatarUrl: res.metadata?.senderAvatar, id: 'unknown' },
  threadId: res.metadata?.threadId,
  reactions: {},
} as unknown as InstanceType<typeof ThreadMessage>['$props']['msg']);

// Une tâche créée ou citée par l'IA s'ouvre dans le dock en bas à droite (résultat d'outil = extrait, on relit la tâche).
const { openTaskById } = useTaskPanels();
const openAiTask = (task: { id?: string } | null | undefined) => {
  if (task?.id) openTaskById(props.orgId, task as Parameters<typeof openTaskById>[1]);
};

/** Partagé (surface.ts) : un tour lancé ici se termine même si une autre surface prend la main. */
const isGenerating = agentTurnRunning;
// Par outil (« ne plus demander pour cet outil »), pas global ; non persisté (décision ponctuelle).
const autoAcceptTools = ref<Set<string>>(new Set());
const inputMsg = ref(props.initialPrompt);
const chatInputRef = ref<InstanceType<typeof ThreadTextarea> | null>(null);

const fillPrompt = async (prompt: string) => {
  inputMsg.value = prompt;
  await nextTick();
  autoFocus(chatInputRef.value?.textarea);
};
const sendPrompt = async (prompt: string) => { inputMsg.value = prompt; await sendMessage(); };

// --- Conversation sur le runtime (L12) : l'app n'est qu'une fenêtre, la source d'évènements est le WebSocket ---
const isRuntime = computed(() => activeSessionIsRuntime.value && !!activeSessionId.value);
const runtime = useRuntimeConversation({
  messages: messages as unknown as Ref<TranscriptMessage[]>,
  connect: (orgId, sessionId, hooks) => connectRuntimeConversation(runtimeDeps(), orgId, sessionId, hooks),
  recordUsage: (sessionId, frame) => { recordRuntimeUsage(sessionId, frame); },
  recordTool: (sessionId, toolCallId, name) => { recordRuntimeTool(sessionId, toolCallId, name); },
  reloadHistory: async (sessionId) => { await loadSession(sessionId); },
  fromSnapshot: (raw) => convertStoredMessagesToChatMessages(raw),
  afterEvent: () => { void scrollToBottom(); },
});
const runtimeBanner = computed(() => (isRuntime.value ? linkBanner(runtime.link.value) : null));
const runtimeReadOnly = computed(() => !!runtimeBanner.value?.readOnly);
const planOffline = computed(() => !online.value || runtimeReadOnly.value);
const runtimeBusy = computed(() => isRuntime.value && isBusyStatus(runtime.status.value));
/** « Ça travaille » : runtime = statut de la conversation, sinon génération dans cet onglet. */
const uiBusy = computed(() => (isRuntime.value ? runtimeBusy.value : isGenerating.value));
/** Sur le runtime on peut écrire pendant que la conversation travaille (le message est mis en file). */
const composerLocked = computed(() => (isRuntime.value ? runtimeReadOnly.value : isGenerating.value));
const showStop = computed(() => (isRuntime.value ? runtimeBusy.value && !inputMsg.value.trim() : isGenerating.value));
const lastQueuedText = computed(() => [...messages.value].reverse().find(m => m.role === 'user' && m.queued)?.content);
const placeholder = computed(() => (!online.value ? 'Hors ligne' : runtimeBusy.value ? 'Votre message sera mis en file…' : 'Demandez-moi n\'importe quoi…'));

const chip = computed(() => (props.context ? contextChip(props.context) : null));

// Seule la surface active ouvre le flux du runtime (sinon deux fenêtres liraient et décideraient en parallèle).
watch([isRuntime, activeSessionId, () => props.orgId, active], ([rt, sessionId, orgId, isActive]) => {
  if (rt && sessionId && orgId && isActive) void runtime.open(orgId, sessionId);
  else runtime.close();
}, { immediate: true });
onBeforeUnmount(() => runtime.close());

const primaryAction = () => { if (showStop.value) stopGeneration(); else void sendMessage(); };

const cumulativeUsage = computed(() => messages.value.reduce((acc, m) => {
  if (m.usage) acc.totalTokens += m.usage.totalTokens || 0;
  return acc;
}, { totalTokens: 0 }));

function formatTokenCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return Math.round(n / 1000) + 'k';
}

const chatContainer = ref<HTMLElement | null>(null);
const temporaryImages = ref<Record<string, string>>({});
const showScrollToBottom = ref(false);

/**
 * Suivi du bas : tant que l'utilisateur est en bas du fil, tout ce qui s'y ajoute (texte qui s'écrit, étapes,
 * cartes) le garde en bas. Remonter pour relire coupe le suivi ; revenir en bas (ou la flèche) le relance.
 */
const STICK_PX = 80;
let followBottom = true;
let followFrame = 0;
const scrollToBottom = async () => {
  await nextTick();
  followBottom = true;
  if (chatContainer.value) chatContainer.value.scrollTop = chatContainer.value.scrollHeight;
  showScrollToBottom.value = false;
};
watch(() => messages.value.length, () => { void scrollToBottom(); });

const onChatScroll = () => {
  const el = chatContainer.value;
  if (!el) return;
  const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
  followBottom = gap <= STICK_PX;
  showScrollToBottom.value = gap > 200;
};

const followObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
  if (!followBottom || followFrame) return;
  followFrame = requestAnimationFrame(() => {
    followFrame = 0;
    const el = chatContainer.value;
    if (el && followBottom) el.scrollTop = el.scrollHeight;
  });
});
watch(chatContainer, (el, _old, onCleanup) => {
  if (!el || !followObserver) return;
  followObserver.observe(el, { childList: true, subtree: true, characterData: true });
  onCleanup(() => followObserver.disconnect());
}, { immediate: true });
onBeforeUnmount(() => { followObserver?.disconnect(); if (followFrame) cancelAnimationFrame(followFrame); });

// Pendant le téléchargement/chargement on laisse écrire : localLLM.chat() attend que le modèle soit prêt.
const canType = computed(() => active.value && (!aiIsLocal.value || ['ready', 'loading', 'downloading'].includes(localLLM.status.value)));

const stopGeneration = () => {
  // Annuler la conversation pendant un plan accepté vaut « arrêter le plan » (PC70) : le runtime le décide.
  if (isRuntime.value) { void runtime.cancel(); return; }
  if (isGenerating.value) {
    aiService.interrupt();
    isGenerating.value = false;
  }
};

interface OrgMemberLike { userId: string; user?: { id: string; publicKey?: unknown } }
interface OrgSpaceLike { id: string; name: string; membersId: string[]; threads?: unknown[]; categories?: { id: string }[] }

const createThreadHelper = async (orgId: string, spaceId: string | undefined, name: string, type: string) => {
  const isHome = !spaceId || spaceId === 'home';
  const spaces = (openedOrg.value?.spaces ?? []) as unknown as OrgSpaceLike[];
  const space = spaceId ? spaces.find(s => s.id === spaceId || s.name.toLowerCase() === spaceId.toLowerCase()) : null;
  if (!isHome && !space) throw new Error(`L'espace '${spaceId}' n'existe pas.`);
  const actualSpaceId = space ? space.id : undefined;

  const orgMembers = (openedOrg.value?.members ?? []) as unknown as OrgMemberLike[];
  let members = (actualSpaceId && space ? orgMembers.filter(m => space.membersId.includes(m.userId)) : orgMembers)
    .map(m => m.user)
    .filter((u): u is NonNullable<OrgMemberLike['user']> => !!u);
  const currentUser = user.value as { id: string; publicKey?: unknown } | null;
  if (currentUser && !members.some(m => m.id === currentUser.id)) members = [...members, currentUser];

  const newThreadKey = await generateThreadKey();
  const encryptedKeysPayload: { userId: string; encryptedKey: string }[] = [];
  for (const member of members) {
    if (typeof member.publicKey === 'string' && member.publicKey.trim().startsWith('{')) {
      // Clé épinglée (audit FC1) : un membre dont la clé a changé est écarté.
      let trustedKey: string;
      try { trustedKey = await resolveRecipientKey(member.id, member.publicKey); }
      catch { continue; }
      encryptedKeysPayload.push({ userId: member.id, encryptedKey: await encryptThreadKeyForMember(newThreadKey, trustedKey) });
    }
  }
  if (encryptedKeysPayload.length === 0) throw new Error('Aucun membre avec clé E2EE valide.');

  const home = openedOrg.value?.home as { categories?: { id: string }[]; threads?: unknown[] } | undefined;
  const categoryId = isHome ? home?.categories?.[0]?.id : space?.categories?.[0]?.id;
  if (!categoryId) throw new Error('Aucune catégorie disponible.');

  // Au plus 500 clés avec la création, les suivantes par lots (organisation ou espace de plus de 500 membres).
  const { first, rest } = splitKeyBatches(encryptedKeysPayload, currentUser?.id ?? '');
  const payload = { name, type: type || 'text', keys: first, index: 0, categoryId };
  const endpoint = isHome ? `/api/threads/org/${orgId}` : `/api/threads/space/${actualSpaceId}`;
  const res = await sfetch(endpoint, { method: 'POST', body: JSON.stringify(payload) });
  const data = await res.json() as { error?: string; workspaceId?: string };
  if (data.error) throw new Error(data.error);
  const threadId = (data as { id?: string }).id;
  if (threadId && rest.length) {
    const undelivered = await deliverKeyBatches(rest, async (batch) =>
      (await sfetch(`/api/threads/${threadId}/keys`, { method: 'POST', body: JSON.stringify({ keyVersion: 1, keys: batch }) })).status);
    if (undelivered.length) toast.show(`Salon créé, mais l'envoi de la clé a échoué pour ${undelivered.length.toLocaleString('fr-FR')} membre${undelivered.length > 1 ? 's' : ''}.`, 'warning', 10000);
  }

  // Une seule enveloppe signée couvre toutes les copies ; sans elle, les autres membres restent en lecture seule.
  if (threadId) await adoptCreatedKey('thread', threadId, newThreadKey);

  if (!isHome && actualSpaceId) data.workspaceId = actualSpaceId;
  if (isHome) {
    if (home) { if (!home.threads) home.threads = []; home.threads.push(data); }
  } else if (space) {
    if (!space.threads) space.threads = [];
    space.threads.push(data);
  }
  return data;
};

/** Ajoute du texte au dernier segment 'text' du tour, ou en ouvre un nouveau si le dernier segment est un outil. */
const appendTextPart = (idx: number, delta: string) => {
  const parts = messages.value[idx]!.parts!;
  const last = parts[parts.length - 1];
  if (last && last.type === 'text') last.text += delta;
  else parts.push({ type: 'text', text: delta });
};

/** Même logique qu'appendTextPart, pour le raisonnement du modèle (ThinkingStepItem). */
const appendThinkingPart = (idx: number, delta: string) => {
  const parts = messages.value[idx]!.parts!;
  const last = parts[parts.length - 1];
  if (last && last.type === 'thinking') last.text += delta;
  else parts.push({ type: 'thinking', text: delta });
};

/** Met à jour l'appel déjà présent dans le tour (par id), ou en ajoute un nouveau segment. */
const upsertToolPart = (idx: number, toolCallId: string, patch: Partial<ToolStep> & { name: string }) => {
  const parts = messages.value[idx]!.parts!;
  const existing = parts.find((p) => p.type === 'tool' && p.tool.toolCallId === toolCallId) as { type: 'tool'; tool: ToolStep } | undefined;
  if (existing) Object.assign(existing.tool, patch);
  else parts.push({ type: 'tool', tool: { toolCallId, status: 'pending', ...patch } });
};

const findTool = (idx: number, toolCallId: string): ToolStep =>
  (messages.value[idx]!.parts!.find((p) => p.type === 'tool' && p.tool.toolCallId === toolCallId) as { type: 'tool'; tool: ToolStep }).tool;

/** Auto-exécution (outil non mutant, ou « Toujours accepter ») : la décision reste consommée une seule fois. */
const autoDecide = async (idx: number, toolCallId: string, turn: TurnGuard<ChatMessage>) => {
  // Pas de condition de surface : le tour se termine là où il a commencé (tant que sa conversation est affichée).
  const sessionId = activeSessionId.value;
  if (turn.aborted || !claimDecision(sessionId, toolCallId)) return;
  try { await handleAgentToolDecision(findTool(idx, toolCallId), true, idx, undefined, turn); }
  finally { settleDecision(sessionId, toolCallId); }
};

/** Le tour a perdu sa conversation (une autre a été chargée) : il s'arrête sans rien lire ni écrire d'autre. */
const TURN_LEFT = 'Tour interrompu : une autre conversation a été ouverte.';

/** Démarre un tour lancé par CETTE surface : il garde sa conversation (turn.ts), et seul lui peut lier un brouillon. */
function beginTurn(title: string): TurnGuard<ChatMessage> {
  return startTurn(messages, activeSessionId, {
    onAdopt: (id) => props.bindSession?.(id, title),
    onAbort: () => { aiService.interrupt(); isGenerating.value = false; },
  });
}

/**
 * Synchro de fin de tour (moteur du navigateur) : vise la conversation du TOUR (identifiant et messages figés), jamais
 * celle affichée après un `await`. La conversation créée n'est affichée (et le brouillon lié) que si le tour a encore
 * sa conversation à l'écran ; sinon elle reste enregistrée sous son propre identifiant.
 */
async function syncTurn(turn: TurnGuard<ChatMessage>, lastPrompt: string): Promise<void> {
  if (turn.aborted) return;
  const shown = activeSyncTarget();
  if (!shown) return;
  await syncConversation({
    ...shown,
    sessionId: turn.sessionId,
    messages: turn.thread,
    onCreated: (id) => {
      if (turn.aborted || messages.value !== turn.thread || activeSessionId.value !== null) return;
      turn.adopting = 'any';
      try { activeSessionId.value = id; } finally { turn.adopting = false; }
    },
  }, lastPrompt);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- évènements du flux SSE de la boucle d'agent (AIService)
type AgentEvent = any;

/**
 * Consomme le flux de la boucle d'agent (serveur ou navigateur) et alimente les parts du tour en cours. `getIndex`
 * pointe toujours vers LE MÊME tour : texte, outils et texte restent dans un seul message.
 */
const consumeAgentStream = async (generator: AsyncGenerator<AgentEvent, void, unknown>, getIndex: () => number, turn: TurnGuard<ChatMessage>) => {
  for await (const ev of generator) {
    // Le tour n'écrit que dans sa propre conversation (abandonné dès qu'une autre est chargée).
    if (!isGenerating.value || turn.aborted) break;
    const idx = getIndex();
    if (!messages.value[idx]) break;

    if (ev.type === 'session') {
      if (activeSessionId.value !== ev.sessionId) {
        turn.adopting = 'any';
        try { activeSessionId.value = ev.sessionId; } finally { turn.adopting = false; }
        void fetchSessions();
      }
    } else if (ev.type === 'text') {
      appendTextPart(idx, ev.delta);
    } else if (ev.type === 'thinking') {
      appendThinkingPart(idx, ev.delta);
    } else if (ev.type === 'usage') {
      recordUsage(aiService.config.provider, aiService.currentModelName, ev);
      // Un tour peut enchaîner plusieurs appels au fournisseur : on cumule pour le total réel du tour.
      const m = messages.value[idx]!;
      const acc = m.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0, reasoningTokens: 0 };
      m.usage = {
        promptTokens: acc.promptTokens + (ev.promptTokens || 0),
        completionTokens: acc.completionTokens + (ev.completionTokens || 0),
        totalTokens: acc.totalTokens + (ev.totalTokens || 0),
        reasoningTokens: acc.reasoningTokens + (ev.reasoningTokens || 0),
      };
    } else if (ev.type === 'tool_call_result') {
      upsertToolPart(idx, ev.toolCallId, { name: ev.name, status: 'done', category: 'server', mutating: false, result: ev.result, ...(ev.args !== undefined && { args: ev.args }) });
      // create_space s'exécute côté serveur : sans ce push, le nouvel espace n'apparaîtrait dans la SpaceBar qu'au rechargement.
      const spaces = openedOrg.value?.spaces as { id: string }[] | undefined;
      if (ev.name === 'create_space' && ev.result?.id && spaces && !spaces.some(s => s.id === ev.result.id)) spaces.push(ev.result);
    } else if (ev.type === 'tool_call_pending') {
      upsertToolPart(idx, ev.toolCallId, { name: ev.name, args: ev.args, status: 'pending', category: 'server', mutating: true });
      if (autoAcceptTools.value.has(ev.name) && !neverAutoTool(ev.name)) { await autoDecide(idx, ev.toolCallId, turn); return; }
    } else if (ev.type === 'tool_call_client_required' && !isRuntime.value && isApiWebTool(ev.name)) {
      // Recherche web par l'API (org sans runtime) : garde de fuite et provenance de l'appareil AVANT tout envoi.
      // Motif trouvé : l'utilisateur voit le texte exact et confirme ; sinon, exécution comme un outil non mutant.
      const check = await checkWebCall(props.orgId, ev.name, ev.args, ev.toolCallId, messages.value);
      const confirm = check.kind === 'confirm';
      if (confirm) localWebGuards.value = { ...localWebGuards.value, [ev.toolCallId]: toWebGuard(check) };
      upsertToolPart(idx, ev.toolCallId, {
        name: ev.name, args: ev.args, status: confirm ? 'pending' : 'executing', category: 'client', mutating: false, interactive: false,
      });
      if (!confirm) { await autoDecide(idx, ev.toolCallId, turn); return; }
    } else if (ev.type === 'tool_call_client_required') {
      upsertToolPart(idx, ev.toolCallId, {
        name: ev.name, args: ev.args,
        status: (ev.mutating || ev.interactive) ? 'pending' : 'executing',
        category: 'client', mutating: ev.mutating, interactive: ev.interactive,
      });
      // Outil client non mutant (ex. search_messages, propose_memory) : toujours exécuté. « interactive »
      // (ask_question, image) jamais : aucune valeur à fournir à la place de l'utilisateur. `change_org_settings` :
      // jamais sans le clic sur sa confirmation (PC149, relecture I2).
      if (!neverAutoTool(ev.name) && ((!ev.mutating && !ev.interactive) || (ev.mutating && !ev.interactive && autoAcceptTools.value.has(ev.name)))) {
        await autoDecide(idx, ev.toolCallId, turn);
        return;
      }
    } else if (ev.type === 'done') {
      isGenerating.value = false;
    } else if (ev.type === 'error') {
      appendTextPart(idx, `\n\n**Erreur:** ${ev.error}`);
      isGenerating.value = false;
    }

    await scrollToBottom();
  }
};

// Un résultat brut de l'index contient l'embedding et, pour un PDF, tout le texte : on ne transmet que l'utile, tronqué.
const SEARCH_HIT_MAX_CHARS = 1000;
const SEARCH_HIT_METADATA_KEYS = ['threadId', 'senderName', 'createdAt', 'originalName', 'folderId', 'status', 'dueDate'];

interface IndexHit { id: string; type?: string; workspaceId?: string; textContent?: string; metadata?: Record<string, unknown> }
const toLlmSearchHit = (hit: IndexHit) => {
  const text = hit.textContent || '';
  const meta: Record<string, unknown> = {};
  for (const key of SEARCH_HIT_METADATA_KEYS) if (hit.metadata?.[key] != null) meta[key] = hit.metadata[key];
  return {
    id: hit.id,
    type: hit.type,
    spaceId: hit.workspaceId,
    excerpt: text.length > SEARCH_HIT_MAX_CHARS ? text.slice(0, SEARCH_HIT_MAX_CHARS) + '…[tronqué]' : text,
    ...meta,
  };
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- arguments d'outil décidés par le modèle, vérifiés par chaque outil
type ToolArgs = any;

/** Motifs de la garde web de l'appareil par appel (recherche web par l'API), affichés par la barre de décision. */
const localWebGuards = ref<Record<string, WebGuard>>({});

/** Exécute dans l'appareil les outils de catégorie 'client' (contenu E2EE réel ou cérémonie de clé). */
const executeClientTool = async (name: string, args: ToolArgs, clientValue?: string, toolCallId?: string): Promise<unknown> => {
  const orgId = props.orgId;

  // Recherche web par l'API : garde refaite juste avant l'envoi (quotas, arguments) ; une confirmation déjà donnée
  // par l'utilisateur vaut accord, un refus de la garde n'envoie rien.
  if (isApiWebTool(name)) {
    const check = await checkWebCall(orgId, name, args, toolCallId ?? '', messages.value);
    if (check.kind === 'refuse') return { error: check.code };
    return runApiWebTool(orgId, name, args);
  }

  // Propose un souvenir sans rien écrire : seule la carte « Retenir », sur un clic, enregistre (PC134).
  if (name === PROPOSE_MEMORY) return proposeMemoryResult(args);

  if (name === 'search_messages') {
    const query = args.query;
    const searchResults = await searchLocalIndex(query);
    return { query, results: (searchResults as IndexHit[]).map(toLlmSearchHit) };
  }

  if (name === 'create_thread') {
    const threads = (args.threads || []) as { spaceId?: string; name: string; type: string }[];
    if (threads.length === 0) throw new Error('Aucun salon spécifié.');
    const created = [];
    for (const t of threads) created.push(await createThreadHelper(orgId, t.spaceId, t.name, t.type));
    return { threads: created };
  }

  if (isDocumentationTool(name)) return await runDocumentationTool(name, args);

  if (name === 'create_folder') {
    const folder = await createFolderRequest(args.spaceId, orgId, args.name, args.parentFolderId);
    return { id: folder.id, name: folder.name, spaceId: args.spaceId };
  }

  if (name === 'create_file') {
    const file = await createTextFile({ spaceId: args.spaceId, name: args.name, content: args.content ?? '', folderId: args.folderId });
    return {
      id: file.id,
      name: file.originalName,
      spaceId: args.spaceId,
      // Jeton recopié tel quel par le modèle : MarkdownRender.vue le transforme en carte fichier cliquable.
      reference: `<file:${file.id}>`,
      note: `Cite ce fichier dans ta réponse en écrivant <file:${file.id}>.`,
    };
  }

  if (name === 'request_image_upload') return { id: clientValue, note: `Utilise EXACTEMENT '${clientValue}' pour le paramètre 'logo' de create_space.` };

  if (name === 'ask_question') return { answer: clientValue ?? '' };

  // Outils client déclarés par un module `planKinds/<kind>.ts` (registre L15-0) : aucun ajout ici par domaine.
  const declared = planClientTool(name);
  if (declared) return await declared.run(args ?? {}, { orgId });

  throw new Error(`Outil client inconnu: ${name}`);
};

/** Régimes local et serveur : accepte/refuse l'outil posé par la boucle d'agent, puis reprend le flux. */
const handleAgentToolDecision = async (toolCall: ToolStep, accept: boolean, assistantMsgIndex: number, clientValue?: string, parent?: TurnGuard<ChatMessage>) => {
  const turn = parent ?? beginTurn('');
  try { await decideInTurn(toolCall, accept, assistantMsgIndex, clientValue, turn); }
  finally { if (!parent) turn.end(); }
};

const decideInTurn = async (toolCall: ToolStep, accept: boolean, assistantMsgIndex: number, clientValue: string | undefined, turn: TurnGuard<ChatMessage>) => {
  const orgId = props.orgId;
  const sessionId = activeSessionId.value;
  const clientDriven = aiIsClientDriven.value;
  // Moteur piloté par le navigateur : la conversation n'existe côté serveur qu'après sa première synchro.
  if (!toolCall.toolCallId || (!clientDriven && !sessionId)) return;

  toolCall.status = 'executing';
  let decision: { accepted?: boolean; clientResult?: unknown };
  if (toolCall.category === 'client') {
    if (!accept) {
      decision = { clientResult: { error: "Action refusée par l'utilisateur." } };
    } else {
      try {
        const args = typeof toolCall.args === 'string' ? JSON.parse(toolCall.args || '{}') : toolCall.args;
        decision = { clientResult: await executeClientTool(toolCall.name, args, clientValue, toolCall.toolCallId) };
      } catch (e) {
        decision = { clientResult: { error: (e as Error).message || 'Erreur technique.' } };
      }
    }
  } else {
    decision = { accepted: accept };
  }

  // Une autre conversation a été chargée pendant l'exécution : rien n'est envoyé au modèle avec son historique.
  if (turn.aborted) { toolCall.status = 'error'; toolCall.result = { error: TURN_LEFT }; return; }
  isGenerating.value = true;
  await scrollToBottom();
  try {
    const idx = assistantMsgIndex;
    const generator = clientDriven
      ? resumeClientAgent(orgId, { toolCallId: toolCall.toolCallId, name: toolCall.name, args: toolCall.args, category: toolCall.category }, decision as Parameters<typeof resumeClientAgent>[2])
      : aiService.resumeAgentTurn(orgId, sessionId!, decision as Parameters<typeof aiService.resumeAgentTurn>[2]);
    await consumeAgentStream(generator, () => idx, turn);
  } catch (e) {
    if (!turn.aborted && messages.value[assistantMsgIndex]) appendTextPart(assistantMsgIndex, `\n\n**Erreur:** ${(e as Error).message}`);
  } finally {
    if (!turn.aborted) isGenerating.value = false;
    if (clientDriven) await syncTurn(turn, '');
  }
};

/**
 * L'action en attente d'une décision : au plus une à la fois (la boucle s'arrête dès qu'un outil doit être confirmé).
 * Sur le runtime, un message « en file » peut suivre le tour qui attend la décision.
 */
const pendingAction = computed<{ idx: number; tool: ToolStep } | null>(() => {
  let idx = messages.value.length - 1;
  if (isRuntime.value) while (idx > 0 && messages.value[idx]?.role === 'user') idx--;
  const msg = messages.value[idx];
  if (!msg?.viaAgentLoop) return null;
  const toolPart = (msg.parts || []).find((p) => p.type === 'tool' && p.tool.status === 'pending') as { type: 'tool'; tool: ToolStep } | undefined;
  return toolPart ? { idx, tool: toolPart.tool } : null;
});

/** Motifs de la garde web (10 §4.4) : lus dans le snapshot, sinon relus par l'API et déchiffrés sous `CK`. */
const { guard: webGuard, state: webGuardState } = useWebGuard({
  toolCallId: () => (active.value && isRuntime.value && pendingAction.value && isWebGuardTool(pendingAction.value.tool.name) ? pendingAction.value.tool.toolCallId : null),
  sessionId: () => activeSessionId.value,
  snapshotPending: () => runtime.snapshotPending.value,
  fetchPending: async () => (activeSessionId.value ? fetchPendingToolCall(props.orgId, activeSessionId.value) : null),
  openKey: () => openConversationKey(runtimeDeps(), props.orgId, activeSessionId.value!),
});

/**
 * Recherche web par l'API : une attente retrouvée sans ses motifs (conversation rechargée) est revérifiée avant
 * d'être confirmable ; tant que la vérification n'a pas abouti, « Envoyer » reste désactivé.
 */
const localWebGuardErrors = ref<Record<string, true>>({});
const localWebGuardState = (tool: ToolStep): 'loading' | 'ready' | 'none' | 'error' => {
  if (!isApiWebTool(tool.name)) return 'none';
  if (localWebGuards.value[tool.toolCallId]) return 'ready';
  return localWebGuardErrors.value[tool.toolCallId] ? 'error' : 'loading';
};
watch(
  () => (!isRuntime.value && pendingAction.value && isApiWebTool(pendingAction.value.tool.name) && !localWebGuards.value[pendingAction.value.tool.toolCallId]
    ? pendingAction.value.tool : null),
  async (tool) => {
    if (!tool) return;
    const args = typeof tool.args === 'string' ? (() => { try { return JSON.parse(tool.args || '{}'); } catch { return {}; } })() : tool.args;
    const check = await checkWebCall(props.orgId, tool.name, args, tool.toolCallId, messages.value);
    if (check.kind === 'refuse') localWebGuardErrors.value = { ...localWebGuardErrors.value, [tool.toolCallId]: true };
    else localWebGuards.value = { ...localWebGuards.value, [tool.toolCallId]: check.kind === 'confirm' ? toWebGuard(check) : { reasons: [], spans: [] } };
  },
  { immediate: true },
);

/** Seul chemin d'une décision (page et dock) : surface active, attente consommée une fois (decision.ts). */
const decider = createDecider<ToolStep>({
  sessionId: () => activeSessionId.value,
  isRuntime: () => isRuntime.value,
  isActive: () => active.value && online.value,
  runtime: {
    confirm: (id, accept) => runtime.confirm(id, accept),
    answer: (id, value) => runtime.answer(id, value),
    setError: (message) => { runtime.error.value = message; },
  },
  // Aléa de l'attente authentifiée (snapshot, sinon attente scellée relue par l'API) : preuve d'une attente reposée.
  pendingNonce: async (toolCallId, fresh) => {
    const sid = activeSessionId.value;
    if (!sid) return null;
    const seal = await resolvePendingSeal({
      // Le snapshot n'est mis à jour qu'à la reconnexion : après une décision, seule l'attente relue fait foi.
      snapshotPending: () => (fresh ? null : runtime.snapshotPending.value),
      fetchPending: () => fetchPendingToolCall(props.orgId, sid),
      openKey: () => openConversationKey(runtimeDeps(), props.orgId, sid),
    }, sid, toolCallId);
    return seal?.nonce ?? null;
  },
  notice: (message) => { toast.show(message, 'info', 6000); },
  resumeLoop: async (tool, accept, value) => {
    const idx = messages.value.findIndex(m => (m.parts || []).some(p => p.type === 'tool' && p.tool === tool));
    if (idx >= 0) await handleAgentToolDecision(tool, accept, idx, value);
  },
  rememberAlways: (name) => { autoAcceptTools.value.add(name); },
});

function acceptPendingAction(always = false, value?: string) {
  const pending = pendingAction.value;
  if (!pending) return;
  // Hors runtime, l'image choisie reçoit un id temporaire au moment de la décision.
  if (!isRuntime.value && pending.tool.name === 'request_image_upload' && value) {
    const id = 'img_' + Date.now();
    temporaryImages.value[id] = value;
    value = id;
  }
  void decider.accept(pending.tool, always, value);
}

function rejectPendingAction() {
  const pending = pendingAction.value;
  if (pending) void decider.reject(pending.tool);
}


/** Noms de la position, lus dans l'organisation ouverte (déjà déchiffrés sur l'appareil). */
const locationLookup: LocationLookup = {
  orgName: () => openedOrg.value?.name,
  spaceName: id => openedOrg.value?.spaces?.find(sp => sp.id === id)?.name,
  thread: (spaceId, threadId) => {
    const pool = spaceId ? openedOrg.value?.spaces?.find(sp => sp.id === spaceId)?.threads : openedOrg.value?.home?.threads;
    const t = (pool as Array<{ id: string; name: string; type?: string }> | undefined)?.find(th => th.id === threadId);
    return t ? { name: t.name, vocal: t.type === 'vocal' } : undefined;
  },
  memberName: id => (openedOrg.value?.members?.find(m => m.id === id)?.user as { name?: string } | undefined)?.name,
};
/** Où est l'utilisateur au moment de l'envoi : la page derrière le dock, et ce qui est ouvert par-dessus. */
const locationLine = (): string => buildLocationLine(describeRoute(route, locationLookup), openLayers());

/** Brouillon des pièces jointes (« Joindre ») : celui de la conversation, ou « nouvelle » tant qu'elle n'existe pas. */
const attachScope = computed(() => activeSessionId.value ?? null);
const hasDraftRefs = computed(() => { const d = draftOf(attachScope.value); return d.refs.length > 0 || !!d.excerpt; });
const inputLocked = computed(() => !canType.value || composerLocked.value || !online.value);
const CONTEXT_ICON: Record<AgentContextKind, string> = {
  file: 'bi-file-earmark-text', folder: 'bi-folder2-open', task: 'bi-check2-square', event: 'bi-calendar-event', message: 'bi-chat-left-text', document: 'bi-file-richtext',
};

/**
 * Tous les fournisseurs passent par la même boucle d'agent et le même flux d'évènements : côté serveur, dans le
 * navigateur (WebGPU local, serveur personnalisé) ou sur le runtime de l'organisation.
 */
const sendMessage = async () => {
  if (guardSecretPaste(inputMsg.value, masked => { inputMsg.value = masked; })) return;
  if (!active.value || !online.value) return;
  if (isRuntime.value) {
    const text = inputMsg.value.trim();
    if (!text) return;
    inputMsg.value = '';
    if (!(await runtime.send(composeOutgoing(text, props.context ?? null, [], locationLine(), props.liveContext?.() || undefined)))) inputMsg.value = text;
    else if (props.context) emit('context-used');
    await scrollToBottom();
    return;
  }

  if (isGenerating.value) { stopGeneration(); return; }

  const typed = inputMsg.value.trim();
  if (!typed) return;
  inputMsg.value = '';
  // Hors runtime, pas de canal de pièces jointes : les références partent dans le message (l'agent les lit
  // avec ses outils). Un extrait de MP n'y est jamais copié : il n'est proposé que sur le runtime.
  // Un extrait resté d'un passage sur le runtime est retiré sans être envoyé.
  const taken = takeDraft(activeSessionId.value);
  const text = composeOutgoing(typed, props.context ?? null, taken.refs, locationLine(), props.liveContext?.() || undefined);
  taken.commit();
  if (props.context) emit('context-used');

  const orgId = props.orgId;
  const clientDriven = aiIsClientDriven.value;
  const turn = beginTurn(typed.slice(0, 30));
  messages.value.push({ role: 'user', content: text });
  const assistantMsgIndex = messages.value.length;
  messages.value.push({ role: 'assistant', content: '', viaAgentLoop: true, parts: [] });

  isGenerating.value = true;
  await scrollToBottom();

  try {
    const idx = assistantMsgIndex;
    const generator = clientDriven ? clientAgentTurn(orgId) : aiService.chatAgentTurn(orgId, activeSessionId.value, text);
    await consumeAgentStream(generator, () => idx, turn);
  } catch (error) {
    const message = (error as Error)?.message ?? String(error);
    if (!turn.aborted && message !== 'USER_STOPPED' && !String(error).includes('USER_STOPPED')) appendTextPart(assistantMsgIndex, `\n\n**Erreur:** ${message}`);
  } finally {
    if (!turn.aborted) isGenerating.value = false;
    // Une conversation pilotée par le navigateur est stockée (chiffrée) par l'appareil lui-même.
    if (clientDriven) await syncTurn(turn, text);
    turn.end();
  }
};

// Attend la lecture du choix de l'utilisateur : avant, aiIsLocal reflète seulement le défaut de l'org.
watch([aiIsLocal, aiPrefsReady], ([isLocal, ready]) => {
  if (isLocal && ready) localLLM.autoLoadIfCached();
}, { immediate: true });

watch(activeSessionId, async () => {
  await nextTick();
  if (active.value) autoFocus(chatInputRef.value?.textarea);
});

onMounted(async () => {
  // Une conversation déjà chargée (dock, passage page ⇄ dock) s'ouvre sur son dernier message.
  await scrollToBottom();
  if (active.value) autoFocus(chatInputRef.value?.textarea);
});

// Mode développeur (Apparence) : export JSON de la conversation ouverte, appels d'outils compris (débogage).
const { Item: devMode } = useSettingsItem('devMode', false);
const exportConversation = async () => {
  const sessionId = activeSessionId.value;
  try {
    await downloadConversationExport({
      orgId: props.orgId,
      sessionId,
      title: (chatSessions.value.find((s: { id: string }) => s.id === sessionId)?.title as string | undefined) ?? null,
      regime: isRuntime.value ? 'runtime' : 'device',
      runtime: isRuntime.value ? { status: runtime.status.value, error: runtime.error.value } : null,
      messages: messages.value,
    });
  } catch (e) {
    console.error("Export de la conversation impossible", e);
    toast.show("Impossible d'exporter la conversation.", 'error', 6000);
  }
};
const devExport = computed(() => (devMode.value && activeSessionId.value && messages.value.length > 0 ? exportConversation : null));

defineExpose({
  /** Texte en cours d'écriture (« Ouvrir la page complète » le transmet). */
  draftText: () => inputMsg.value.trim(),
  /** Export JSON (mode développeur) ; `null` hors mode développeur ou sans conversation ouverte. */
  exportJson: devExport,
});
</script>

<style scoped>
.conv-banner { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 1.25rem; font-size: 0.75rem; border-bottom: 1px solid var(--border-color); flex-shrink: 0; }
.is-compact .conv-banner { padding: 0.4rem 1rem; font-size: 0.72rem; }
.tone-info { color: var(--text2); background: color-mix(in srgb, var(--text) 5%, transparent); }
.tone-warn { color: #f59e0b; background: color-mix(in srgb, #f59e0b 10%, transparent); border-bottom-color: color-mix(in srgb, #f59e0b 20%, transparent); }
.tone-error { color: #ef4444; background: color-mix(in srgb, #ef4444 10%, transparent); border-bottom-color: color-mix(in srgb, #ef4444 20%, transparent); }
.user-bubble { padding: 0.6rem 1rem; border-radius: 1rem; background: color-mix(in srgb, var(--primary) 15%, transparent); border: 1px solid color-mix(in srgb, var(--primary) 22%, transparent); }
.is-compact .user-bubble { padding: 0.55rem 0.85rem; border-bottom-right-radius: 0.35rem; }
.created-card { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 1rem; border-radius: 0.75rem; cursor: pointer; background: color-mix(in srgb, #000 30%, transparent); border: 1px solid color-mix(in srgb, var(--text) 10%, transparent); transition: border-color 0.15s; }
.created-card:hover { border-color: color-mix(in srgb, var(--primary) 50%, transparent); }
.created-open { display: inline-flex; align-items: center; gap: 0.5rem; flex-shrink: 0; padding: 0.375rem 0.75rem; border-radius: 0.5rem; font-size: 0.75rem; font-weight: 700; color: var(--text); background: color-mix(in srgb, var(--text) 5%, transparent); }
/* Composeur : même surface et mêmes boutons que celui des salons (ChatView). */
.composer { border-radius: 0.75rem; border-color: color-mix(in srgb, var(--text) 10%, transparent); }
.composer.is-ready { background: var(--bg); }
.is-compact .composer.is-ready { background: var(--bg2); }
.composer.is-ready:focus-within { border-color: color-mix(in srgb, var(--primary) 50%, transparent); }
.composer.is-locked { background: color-mix(in srgb, var(--text) 4%, transparent); opacity: 0.6; cursor: not-allowed; }
.composer-tray { display: flex; flex-wrap: wrap; gap: 0.35rem; padding: 0.5rem 0.5rem 0; min-width: 0; }
.is-page .composer-tray { padding: 0.75rem 0.75rem 0; }
.composer-bar { display: flex; align-items: center; gap: 0.25rem; min-width: 0; }
.ctx-chip { display: inline-flex; align-items: center; gap: 0.4rem; max-width: 100%; padding: 0.15rem 0.2rem 0.15rem 0.5rem; border-radius: 0.5rem; font-size: 0.72rem; color: var(--text); background: color-mix(in srgb, var(--text) 6%, transparent); min-width: 0; }
.ctx-chip > .bi { color: var(--text2); }
/* Le nom passe avant le détail : seul le détail se coupe, le nom au-delà de 60 % de la puce. */
.ctx-title { flex-shrink: 0; max-width: 60%; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ctx-detail { flex: 1 1 auto; min-width: 0; color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chip-x { display: grid; place-items: center; flex-shrink: 0; width: 1.25rem; height: 1.25rem; border-radius: 0.35rem; color: var(--text2); font-size: 0.6rem; }
.chip-x:hover { color: var(--text); }
.send-btn { display: grid; place-items: center; width: 2rem; height: 2rem; font-size: 1.1rem; color: var(--primary); transition: color 0.15s, opacity 0.15s; }
.send-btn:disabled { color: var(--text2); opacity: 0.5; cursor: not-allowed; }
.send-btn.is-stop { color: #ef4444; }
:is(button, a):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
