<template>
    <!-- Accueil, pour qui peut configurer : les parcours de la configuration guidée qui restent à faire. Même carte que
         les voisines (dash-card). Masquée, jamais supprimée : le bouton de l'en-tête de l'accueil la réaffiche. -->
    <Transition name="setup-card" :css="animationsEnabled" appear>
        <section v-if="visible" class="dash-card" :class="{ 'setup-animated': animationsEnabled }">
            <header class="dash-card-header">
                <div class="flex items-center gap-2 min-w-0">
                    <i class="bi bi-signpost-2 text-(--text)"></i>
                    <h3 class="font-semibold text-(--text) truncate">Configurer {{ openedOrg?.name }}</h3>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    <span class="text-xs text-(--text2) tabular-nums">{{ done }} parcours fait{{ done > 1 ? 's' : '' }} sur {{ parcours.length }}</span>
                    <button type="button" class="setup-close" title="Masquer ; le bouton en haut à droite de l'accueil la réaffiche" aria-label="Masquer la configuration guidée" @click="hide">
                        <i class="bi bi-chevron-up"></i>
                    </button>
                </div>
            </header>

            <!-- Un segment par parcours : plein quand il est fait, à moitié quand il est en cours. -->
            <div class="setup-seg" role="progressbar" :aria-valuenow="done" :aria-valuemin="0" :aria-valuemax="parcours.length" aria-label="Parcours faits">
                <span v-for="p in parcours" :key="p.id" :class="`setup-seg-${stateOf(p.id)}`"></span>
            </div>

            <ul class="dash-card-body setup-list">
                <li v-for="p in remaining" :key="p.id">
                    <RouterLink :to="{ name: 'OrgSettingsSetup', params: { orgId: openedOrg?.id }, query: { p: p.id } }" class="setup-row">
                        <i class="bi text-(--text2) text-center" :class="p.icon"></i>
                        <span class="min-w-0">
                            <span class="block text-sm font-semibold text-(--text) truncate">{{ p.name }}</span>
                            <span class="block text-xs text-(--text2) truncate tabular-nums">
                                {{ stateOf(p.id) === 'run' ? `Question ${Math.min((states[p.id]?.step ?? 0) + 1, p.questions.length)} sur ${p.questions.length}` : `${p.questions.length} questions · ${p.summary.toLowerCase()}` }}
                            </span>
                        </span>
                        <span v-if="stateOf(p.id) === 'run'" class="setup-cta">Reprendre<i class="bi bi-arrow-right"></i></span>
                        <i v-else class="bi bi-chevron-right text-xs text-(--text2)"></i>
                    </RouterLink>
                </li>
            </ul>
        </section>
    </Transition>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { openedOrg } from '@/assets/var';
import useMotion from '@/composables/useMotion';
import useSetupCard from '@/composables/useSetupCard';
import type { ParcoursId } from '../../views/settings/setup/setupModel';

const { animationsEnabled } = useMotion();
// Masquée (jamais supprimée) : le bouton de l'en-tête de l'accueil la réaffiche (useSetupCard, partagé).
const { parcours, states, pending, hidden, hide } = useSetupCard();
const stateOf = (id: ParcoursId): 'ok' | 'run' | 'todo' => (states.value[id]?.state === 'done' ? 'ok' : states.value[id]?.state === 'progress' ? 'run' : 'todo');
const done = computed(() => parcours.value.filter(p => stateOf(p.id) === 'ok').length);
/** Les parcours qui restent : celui en cours d'abord, puis l'ordre du registre. Les faits ne comptent que dans l'en-tête. */
const remaining = computed(() => parcours.value.filter(p => stateOf(p.id) !== 'ok').sort((a, b) => Number(stateOf(b.id) === 'run') - Number(stateOf(a.id) === 'run')));
const visible = computed(() => !hidden.value && pending.value && remaining.value.length > 0);
</script>

<style scoped>
/* Même surface que les cartes voisines de l'accueil (ActiveSpacesCard, NotificationsCard). */
/* Contour vert : la carte qui demande d'agir se distingue de ses voisines. */
.dash-card { display: flex; flex-direction: column; border: 1px solid var(--primary); border-radius: 1rem; background: var(--bg2); overflow: hidden; min-width: 0; }
.dash-card-header { min-height: 3rem; padding: 0 0.75rem 0 1rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; border-bottom: 1px solid var(--border-color); }
.dash-card-body { padding: 0.5rem; }
/* Les parcours qui restent, l'un sous l'autre (la carte prend toute la largeur de l'accueil). */
.setup-list { display: flex; flex-direction: column; gap: 0.125rem; }

.setup-close { width: 1.75rem; height: 1.75rem; border-radius: 0.5rem; display: grid; place-items: center; font-size: 0.75rem; color: var(--text2); cursor: pointer; }
.setup-close:hover { color: var(--text); background: color-mix(in srgb, var(--text) 8%, transparent); }

.setup-seg { display: flex; gap: 0.25rem; padding: 0.75rem 1rem 0.25rem; }
.setup-seg > span { flex: 1; height: 0.375rem; border-radius: 999px; background: rgba(var(--primary-rgb), 0.15); }
.setup-seg > .setup-seg-ok { background: var(--primary); }
.setup-seg > .setup-seg-run { background: rgba(var(--primary-rgb), 0.5); }

.setup-row { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.75rem; padding: 0.5rem 0.625rem; border-radius: 0.75rem; }
.setup-row:hover { background: var(--bg); }
.setup-cta { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.875rem; padding: 0 0.75rem; border-radius: 0.625rem; font-size: 0.75rem; font-weight: 600; color: var(--white); background: var(--primary); white-space: nowrap; }
.setup-row:hover .setup-cta { background: var(--primary-hover); }

/* Animations (coupées avec le réglage Apparence › Animations, via useMotion). */
.setup-card-enter-active { transition: opacity 260ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1); }
.setup-card-leave-active { transition: opacity 180ms ease-out, transform 180ms ease-out; }
.setup-card-enter-from { opacity: 0; transform: translateY(10px); }
.setup-card-leave-to { opacity: 0; transform: scale(0.97); }
.setup-animated .setup-seg > span { transition: background-color 400ms; }
.setup-animated .setup-row { transition: background-color 150ms; }
.setup-animated .setup-cta { transition: background-color 150ms; }
</style>
