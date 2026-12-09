<template>
  <div class="picker flex-1 min-h-0 flex flex-col">
    <div class="px-4 pt-4 pb-3 flex flex-col gap-3 shrink-0">
      <!-- Mêmes boutons que la liste de la page Synco AI (ThreadsBar) : « default » puis « tab ». -->
      <button type="button" class="default w-full flex items-center justify-start! gap-2" :disabled="disabled" @click="emit('new')">
        <i class="bi bi-plus-lg" aria-hidden="true"></i>
        <span>Nouvelle conversation</span>
      </button>

      <p v-if="waitingCount" class="text-xs font-semibold text-amber-500" role="status">
        {{ waitingCount }} conversation{{ waitingCount > 1 ? 's attendent' : ' attend' }} votre réponse
      </p>

      <!-- La recherche n'apparaît que lorsque la liste dépasse une page. -->
      <label v-if="all.length > PICKER_PAGE_SIZE" class="search">
        <i class="bi bi-search text-(--text2)" aria-hidden="true"></i>
        <input ref="searchEl" v-model="query" type="search" class="flex-1 min-w-0 bg-transparent outline-none text-sm" placeholder="Rechercher" aria-label="Rechercher une conversation par son titre" />
      </label>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-3" :aria-busy="loading">
      <h3 class="px-2 pb-1.5 text-xs font-bold text-(--text2)">
        {{ query.trim() ? `${page.total} résultat${page.total > 1 ? 's' : ''}` : 'Récentes' }}
      </h3>

      <div v-if="loading && !all.length" class="flex flex-col gap-2 px-2" aria-label="Chargement des conversations">
        <div v-for="n in 4" :key="n" class="h-11 rounded-xl bg-(--text)/7 animate-pulse"></div>
      </div>

      <ul v-else-if="page.items.length" class="space-y-1">
        <li v-for="s in page.items" :key="s.id">
          <button type="button" class="tab w-full flex items-center justify-between" @click="emit('pick', s.id, titleOf(s))">
            <span class="truncate pr-2 flex-1 text-sm">{{ titleOf(s) }}</span>
            <span v-if="stateOf(s).amber || stateOf(s).live" class="status" :class="`tone-${stateOf(s).tone}`">
              <span v-if="stateOf(s).live" class="live-dot" aria-hidden="true"></span>{{ stateOf(s).label }}
            </span>
            <time v-else-if="when(s)" class="shrink-0 text-[11px] text-(--text2) tabular-nums">{{ when(s) }}</time>
          </button>
        </li>
      </ul>

      <p v-else class="px-3 py-8 text-center text-sm text-(--text2)">
        {{ query.trim() ? `Aucun titre ne contient « ${query.trim()} ».` : 'Aucune conversation pour l\'instant.' }}
      </p>

      <button v-if="page.hasMore" type="button" class="more" @click="limit += PICKER_PAGE_SIZE">
        Voir plus · {{ page.total - page.items.length }} restante{{ page.total - page.items.length > 1 ? 's' : '' }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Choix du dock (L23) : commencer une nouvelle conversation ou en reprendre une existante (liste paginée, recherche
 * sur les titres déjà déchiffrés). Rien n'est persisté ; la liste vient de `fetchSessions` (route existante).
 */
import { computed, onMounted, ref, watch } from 'vue';
import { chatSessions, fetchSessions } from '@/services/AIService';
import { barState, waitKind } from '@/services/agentDock/barState';
import { PICKER_PAGE_SIZE, pickConversations, type PickableSession } from '@/services/agentConversation/picker';
import type { AgentContext } from '@/services/agentDock/context';
import { autoFocus } from '@/assets/utils/autoFocus';

defineProps<{ context?: AgentContext | null; disabled?: boolean }>();
const emit = defineEmits<{ pick: [sessionId: string, title: string]; new: [] }>();

interface Row extends PickableSession { statusChangedAt?: string | null }

const query = ref('');
const limit = ref(PICKER_PAGE_SIZE);
const loading = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);

const all = computed(() => chatSessions.value as Row[]);
const page = computed(() => pickConversations(all.value, query.value, limit.value));
watch(query, () => { limit.value = PICKER_PAGE_SIZE; });

const waitingCount = computed(() => all.value.filter(s => !!waitKind(s.status)).length);
const stateOf = (s: Row) => barState(s.status, undefined);
const titleOf = (s: Row) => (s.title || '').trim() || 'Nouvelle conversation';

const fmtTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
function when(s: Row): string {
  const iso = s.updatedAt || s.statusChangedAt;
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return Date.now() - d.getTime() < 86_400_000 ? fmtTime.format(d) : fmtDay.format(d);
}

onMounted(async () => {
  autoFocus(searchEl.value);
  loading.value = true;
  try { await fetchSessions(); } finally { loading.value = false; }
});
</script>

<style scoped>
.search { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.75rem; border-radius: 0.75rem; background: var(--bg2); border: 1px solid var(--border-color); transition: border-color 0.15s; }
.search:focus-within { border-color: color-mix(in srgb, var(--primary) 50%, transparent); }
.status { display: inline-flex; align-items: center; gap: 0.35rem; flex-shrink: 0; font-size: 0.72rem; color: var(--text2); }
.tone-attention { color: #d97706; }
.tone-error { color: #ef4444; }
.tone-busy { color: var(--primary); }
.live-dot { width: 0.45rem; height: 0.45rem; border-radius: 999px; background: var(--primary); animation: pick-pulse 1.2s ease-in-out infinite; }
.more { display: block; margin: 0.5rem auto 0; padding: 0.25rem 0.6rem; font-size: 0.75rem; color: var(--text2); transition: color 0.15s; }
.more:hover { color: var(--primary); }
button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
/* Le champ n'a ni bordure ni contour propres : le focus se voit seulement sur le cadre (.search:focus-within). */
.search input { appearance: none; border: 0; outline: none; box-shadow: none; }
.search input::-webkit-search-cancel-button { appearance: none; }
@keyframes pick-pulse { 0%, 100% { opacity: 0.35; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .live-dot { animation: none; } }
/* Animations coupées dans Paramètres › Apparence (App.vue pose html.motion-off). */
:global(html.motion-off) .live-dot { animation: none; }
</style>
