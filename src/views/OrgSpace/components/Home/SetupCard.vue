<template>
    <!-- Accueil, pour qui peut configurer : la configuration guidée tant qu'un parcours reste à faire. Fermée, elle ne
         revient pas sur cet appareil (la page Configuration reste dans les paramètres). -->
    <Transition name="setup-card" :css="animationsEnabled" appear>
    <section v-if="visible" class="dash-card" :class="{ 'setup-animated': animationsEnabled }">
        <header class="dash-card-header">
            <div class="flex items-center gap-2 min-w-0">
                <i class="bi bi-signpost-2 text-(--text)"></i>
                <h3 class="font-semibold text-(--text) truncate">Configurer {{ openedOrg?.name }}</h3>
            </div>
            <button type="button" class="w-7 h-7 rounded-lg grid place-items-center text-(--text2) hover:text-(--text) hover:bg-(--text)/10 cursor-pointer" title="Masquer" aria-label="Masquer la configuration guidée" @click="dismiss">
                <i class="bi bi-x-lg text-xs"></i>
            </button>
        </header>
        <div class="dash-card-body space-y-3">
            <p class="text-sm text-(--text2)">
                <b class="font-semibold text-(--text) tabular-nums">{{ done }} parcours sur {{ parcours.length }}</b> : répondez à quelques questions, les réglages se font à votre place.
            </p>
            <div class="h-2 rounded-full overflow-hidden bg-(--primary)/15" role="progressbar" :aria-valuenow="done" :aria-valuemin="0" :aria-valuemax="parcours.length" aria-label="Parcours faits">
                <span class="setup-fill block h-full rounded-full bg-(--primary)" :style="{ width: `${(done / parcours.length) * 100}%` }"></span>
            </div>
            <RouterLink :to="{ name: 'OrgSettingsSetup', params: { orgId: openedOrg?.id }, ...(next && { query: { p: next } }) }" class="setup-btn">
                {{ next ? `Continuer : ${PARCOURS.find(p => p.id === next)?.name}` : 'Ouvrir la configuration' }}<i class="bi bi-arrow-right"></i>
            </RouterLink>
        </div>
    </section>
    </Transition>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { openedOrg } from '@/assets/var';
import useMotion from '@/composables/useMotion';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { PARCOURS, visibleParcours } from '../../views/settings/setup/setupModel';
import { readSetupStates } from '../../views/settings/setup/setupState';

const orgId = computed(() => openedOrg.value?.id);
const { animationsEnabled } = useMotion();
const { canSeeRoute } = useSettingsNav(orgId);

const DISMISS_KEY = (id: string) => `synco-setup-card-hidden-${id}`;
const dismissed = ref(false);
watch(orgId, (id) => {
    try { dismissed.value = !!id && localStorage.getItem(DISMISS_KEY(id)) === '1'; } catch { dismissed.value = false; }
}, { immediate: true });
const dismiss = () => {
    dismissed.value = true;
    try { if (orgId.value) localStorage.setItem(DISMISS_KEY(orgId.value), '1'); } catch { /* stockage indisponible */ }
};

const parcours = computed(() => (openedOrg.value ? visibleParcours(openedOrg.value) : []));
const states = computed(() => (orgId.value ? readSetupStates(orgId.value, openedOrg.value?.activeModules) : {}));
const done = computed(() => parcours.value.filter(p => states.value[p.id]?.state === 'done').length);
/** Le parcours à reprendre, sinon le premier à faire. */
const next = computed(() => (parcours.value.find(p => states.value[p.id]?.state === 'progress') ?? parcours.value.find(p => states.value[p.id]?.state !== 'done'))?.id ?? null);
const visible = computed(() => !dismissed.value && canSeeRoute('OrgSettingsSetup') && parcours.value.length > 0 && done.value < parcours.value.length);
</script>

<style scoped>
.setup-card-enter-active { transition: opacity 260ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1); }
.setup-card-leave-active { transition: opacity 180ms ease-out, transform 180ms ease-out; }
.setup-card-enter-from { opacity: 0; transform: translateY(10px); }
.setup-card-leave-to { opacity: 0; transform: scale(0.97); }
/* Sur l'accueil, hors des paramètres : les transitions CSS ne jouent que si les animations sont permises. */
.setup-animated .setup-fill { transition: width 600ms cubic-bezier(0.22, 1, 0.36, 1); }
.setup-animated .setup-btn { transition: background-color 150ms, transform 120ms; }
.setup-animated .setup-btn:active { transform: scale(0.97); }
.setup-btn { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; border-radius: 0.75rem; font-size: 0.875rem; font-weight: 500; color: var(--white); background: var(--primary); }
.setup-btn:hover { background: var(--primary-hover); }
</style>
