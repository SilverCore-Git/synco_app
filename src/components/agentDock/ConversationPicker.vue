<template>
  <div class="picker flex-1 min-h-0 flex flex-col">
    <div class="px-4 pt-4 pb-3 flex flex-col gap-3 shrink-0">
      <button type="button" class="start" :disabled="disabled" @click="emit('new')">
        <span class="start-plus" aria-hidden="true"><i class="bi bi-plus-lg"></i></span>
        <span class="flex-1 min-w-0 text-left">
          <span class="block text-sm font-bold">Nouvelle conversation</span>
          <span class="block text-xs opacity-85 truncate">{{ context ? `Avec « ${contextTitle} »` : 'Une page blanche pour Synco AI' }}</span>
        </span>
        <i class="bi bi-arrow-right" aria-hidden="true"></i>
      </button>

      <p v-if="waitingCount" class="finding" role="status">
        <span class="finding-dot" aria-hidden="true"></span>
        {{ waitingCount }} conversation{{ waitingCount > 1 ? 's attendent' : ' attend' }} votre réponse
      </p>

      <label class="search">
        <i class="bi bi-search text-(--text2)" aria-hidden="true"></i>
        <input ref="searchEl" v-model="query" type="search" class="flex-1 min-w-0 bg-transparent outline-none text-sm" :placeholder="context ? 'Ajouter à une conversation…' : 'Reprendre une conversation…'" aria-label="Rechercher une conversation par son titre" />
      </label>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto px-2 pb-3" :aria-busy="loading">
      <h3 class="px-2 pb-1.5 text-xs font-bold text-(--text2)">
        {{ query.trim() ? `${page.total} résultat${page.total > 1 ? 's' : ''}` : 'Récentes' }}
      </h3>

      <div v-if="loading && !all.length" class="flex flex-col gap-2 px-2" aria-label="Chargement des conversations">
        <div v-for="n in 4" :key="n" class="h-11 rounded-xl bg-(--text)/7 animate-pulse"></div>
      </div>

      <ul v-else-if="page.items.length" class="flex flex-col gap-0.5">
        <li v-for="(s, i) in page.items" :key="s.id" class="row-wrap" :style="{ '--i': Math.min(i, 8) }">
          <button type="button" class="row" :class="{ 'is-waiting': stateOf(s).amber }" @click="emit('pick', s.id, titleOf(s))">
            <span class="regime" :class="{ 'is-runtime': s.regime === 'runtime' }" :title="s.regime === 'runtime' ? 'Runtime' : 'Appareil'">
              <i class="bi" :class="s.regime === 'runtime' ? 'bi-hdd-network' : 'bi-pc-display'"></i>
            </span>
            <span class="flex-1 min-w-0">
              <span class="block truncate text-sm font-semibold text-(--text)">{{ titleOf(s) }}</span>
              <span class="status" :class="`tone-${stateOf(s).tone}`">
                <span v-if="stateOf(s).live" class="live-dot" aria-hidden="true"></span>{{ stateOf(s).label }}
              </span>
            </span>
            <time v-if="when(s)" class="shrink-0 text-[11px] text-(--text2) tabular-nums">{{ when(s) }}</time>
            <i class="bi bi-chevron-right row-go" aria-hidden="true"></i>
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

const props = defineProps<{ context?: AgentContext | null; disabled?: boolean }>();
const emit = defineEmits<{ pick: [sessionId: string, title: string]; new: [] }>();

interface Row extends PickableSession { statusChangedAt?: string | null }

const query = ref('');
const limit = ref(PICKER_PAGE_SIZE);
const loading = ref(false);
const searchEl = ref<HTMLInputElement | null>(null);

const all = computed(() => chatSessions.value as Row[]);
const page = computed(() => pickConversations(all.value, query.value, limit.value));
watch(query, () => { limit.value = PICKER_PAGE_SIZE; });

const contextTitle = computed(() => props.context?.name || 'cet élément');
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
.start { display: flex; align-items: center; gap: 0.75rem; width: 100%; padding: 0.75rem 0.9rem; border-radius: 1rem; color: #fff; background: var(--primary); box-shadow: 0 10px 26px color-mix(in srgb, var(--primary) 32%, transparent); transition: transform 0.18s ease-out, filter 0.15s; }
.start:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
.start:active:not(:disabled) { transform: translateY(1px) scale(0.99); }
.start:disabled { opacity: 0.5; cursor: not-allowed; }
.start-plus { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 0.7rem; background: color-mix(in srgb, #fff 20%, transparent); font-size: 1rem; flex-shrink: 0; }
.finding { display: flex; align-items: center; gap: 0.5rem; font-size: 0.78rem; font-weight: 700; color: #d97706; }
.finding-dot { width: 0.5rem; height: 0.5rem; border-radius: 999px; background: #f59e0b; box-shadow: 0 0 0 3px color-mix(in srgb, #f59e0b 25%, transparent); }
.search { display: flex; align-items: center; gap: 0.5rem; padding: 0.55rem 0.8rem; border-radius: 0.9rem; background: var(--bg2); border: 1px solid var(--border-color); transition: border-color 0.15s; }
.search:focus-within { border-color: color-mix(in srgb, var(--primary) 60%, transparent); }
.row-wrap { animation: row-in 0.24s ease-out both; animation-delay: calc(var(--i) * 30ms); }
.row { width: 100%; display: flex; align-items: center; gap: 0.65rem; padding: 0.55rem 0.6rem; border-radius: 0.85rem; text-align: left; border-left: 3px solid transparent; transition: background-color 0.15s, transform 0.15s; }
.row:hover { background: color-mix(in srgb, var(--primary) 8%, transparent); transform: translateX(2px); }
.row.is-waiting { border-left-color: #f59e0b; background: color-mix(in srgb, #f59e0b 7%, transparent); }
.row-go { font-size: 0.7rem; color: var(--text2); opacity: 0; transition: opacity 0.15s; }
.row:hover .row-go, .row:focus-visible .row-go { opacity: 1; }
.regime { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; border-radius: 0.65rem; font-size: 0.8rem; color: var(--text2); background: color-mix(in srgb, var(--text) 7%, transparent); flex-shrink: 0; }
.regime.is-runtime { color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
.status { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.72rem; font-weight: 600; color: var(--text2); }
.tone-attention { color: #d97706; }
.tone-error { color: #ef4444; }
.tone-busy { color: var(--primary); }
.live-dot { width: 0.45rem; height: 0.45rem; border-radius: 999px; background: var(--primary); animation: pick-pulse 1.2s ease-in-out infinite; }
.more { display: block; margin: 0.5rem auto 0; padding: 0.45rem 0.9rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; color: var(--primary); background: color-mix(in srgb, var(--primary) 10%, transparent); transition: background-color 0.15s; }
.more:hover { background: color-mix(in srgb, var(--primary) 18%, transparent); }
:is(button, input):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
@keyframes row-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes pick-pulse { 0%, 100% { opacity: 0.35; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .row-wrap, .live-dot { animation: none; } .start, .row { transition: none; } }
</style>
