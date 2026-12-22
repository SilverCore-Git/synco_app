<template>
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        <main ref="mainEl" class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="mx-auto max-w-5xl">

                <div v-if="loadFailed" class="set-panel flex items-center gap-4">
                    <i class="bi bi-wifi-off text-lg text-(--text2)" />
                    <p class="flex-1 text-sm text-(--text)">La configuration n’a pas pu être lue.</p>
                    <button type="button" class="set-btn" @click="load">Réessayer</button>
                </div>
                <div v-else-if="!ctx" class="h-48 rounded-2xl bg-(--bg2)" :class="{ 'animate-pulse': animationsEnabled }" aria-busy="true" />

                <!-- Liste des parcours et parcours ouvert : l'un remplace l'autre en fondu glissé (animations désactivables). -->
                <Transition v-else name="setup-view" mode="out-in" :css="animationsEnabled">
                <!-- ============ Un parcours ============ -->
                <SetupRunner v-if="running" :key="running.id" :parcours="running" :ctx="ctx" :start-at="startAt"
                    @progress="onProgress" @done="onDone" @exit="close" />

                <!-- ============ Les parcours ============ -->
                <div v-else key="hub">
                    <div>
                        <h1 class="text-2xl font-bold text-(--text)">Configuration</h1>
                        <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                    </div>

                    <div class="mt-6">
                        <SettingsSection data-setting="setup-parcours" title="Parcours">
                            <template #desc>
                                Un par module, plus le général. Les réponses partent de vos réglages actuels : refaire un parcours ne change que ce que vous changez.
                                <span class="mt-4 flex items-center gap-3">
                                    <span class="st-track" role="progressbar" :aria-valuenow="doneCount" :aria-valuemin="0" :aria-valuemax="list.length" aria-label="Parcours faits">
                                        <span :style="{ width: `${list.length ? (doneCount / list.length) * 100 : 0}%` }" />
                                    </span>
                                    <span class="text-[13px] text-(--text2) tabular-nums whitespace-nowrap">{{ doneCount }} sur {{ list.length }}</span>
                                </span>
                            </template>

                            <TransitionGroup tag="div" class="set-list" name="setup-row" appear :css="animationsEnabled">
                                <div v-for="(p, i) in list" :key="p.id" class="sp-row" :style="{ '--i': i }">
                                    <i class="bi text-(--text2) text-center text-[17px]" :class="p.icon" />
                                    <div class="min-w-0">
                                        <p class="flex items-center gap-2 text-sm font-semibold text-(--text)">{{ p.name }}<Transition name="setup-pop" :css="animationsEnabled"><span v-if="states[p.id]?.state === 'progress'" class="set-pill">En cours</span></Transition><DevId :id="p.id" full /></p>
                                        <p class="set-sub">{{ p.summary }} · {{ p.questions.length }} questions</p>
                                    </div>
                                    <span v-if="!canRunParcours(p, ctx)" class="text-[13px] text-(--text2) whitespace-nowrap" :title="p.questions[0]?.lock(ctx) ?? undefined"><i class="bi bi-lock-fill mr-1" />Droits manquants</span>
                                    <span v-else-if="states[p.id]?.state === 'done'" class="flex items-center gap-3">
                                        <span class="text-[13px] font-medium text-(--primary) whitespace-nowrap"><i class="bi bi-check-circle-fill mr-1" />Fait le {{ day(states[p.id]!.at) }}</span>
                                        <button type="button" class="set-btn" @click="open(p.id)">Revoir</button>
                                    </span>
                                    <button v-else-if="states[p.id]?.state === 'progress'" type="button" class="primary sp-primary" @click="open(p.id, states[p.id]!.step ?? 0)">
                                        Reprendre · {{ Math.min((states[p.id]!.step ?? 0) + 1, p.questions.length) }} sur {{ p.questions.length }}
                                    </button>
                                    <button v-else type="button" class="set-btn" @click="open(p.id)">Commencer</button>
                                </div>
                                <div v-for="(m, j) in withoutParcours" :key="m.key" class="sp-row" :style="{ '--i': list.length + j }">
                                    <i class="bi text-(--text2) text-center text-[17px]" :class="m.icon" />
                                    <div class="min-w-0">
                                        <p class="text-sm font-semibold text-(--text)">{{ m.name }}</p>
                                        <p class="set-sub">{{ m.included ? 'Rien à régler pour l’instant' : 'Pas dans le forfait' }}</p>
                                    </div>
                                    <span class="text-[13px] text-(--text2)">—</span>
                                </div>
                            </TransitionGroup>
                        </SettingsSection>
                    </div>
                </div>
                </Transition>
            </div>
        </main>
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DevId from '@/components/common/DevId.vue';
import useMotion from '@/composables/useMotion';
import { usePermissions } from '@/composables/usePermissions';
import { openedOrg, user } from '@/assets/var';
import { listPolicies } from '@/services/aiFeaturePolicies';
import { normalizeAiConfig } from '@/services/aiProviders';
import { readOrgWebSearch } from '@/services/orgWebSearch';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import SettingsSection from './components/SettingsSection.vue';
import SetupRunner from '../setup/SetupRunner.vue';
import { MODULE_NAMES, NO_PARCOURS, canRunParcours, parcoursOf, visibleParcours, type ParcoursId, type SetupContext } from '../setup/setupModel';
import { readSetupStates, writeSetupState, type SetupStates } from '../setup/setupState';
import { memberRank } from '../roleRank';

const route = useRoute();
const router = useRouter();
const { animationsEnabled } = useMotion();
const orgId = computed(() => openedOrg.value?.id);
const { can, fetchRoles, invalidateRolesCache } = usePermissions(orgId);

// ---------- Contexte : organisation, rôles, règles de Synco AI ----------

const ctx = ref<SetupContext | null>(null);
const loadFailed = ref(false);
const load = async () => {
    const org = openedOrg.value;
    if (!org) return;
    loadFailed.value = false;
    try {
        invalidateRolesCache();
        const roles = await fetchRoles();
        const isOwner = !!user.value?.id && user.value.id === org.ownerId;
        // Règles de Synco AI : seulement si le module est au forfait et qu'on peut les lire (ORG_AI).
        const policies = org.features?.includes('ai') && (isOwner || can('ORG_AI')) ? await listPolicies(runtimeDeps().api, org.id).catch(() => []) : [];
        const me = org.members?.find(m => m.userId === user.value?.id);
        ctx.value = {
            org: { id: org.id, name: org.name, features: org.features, activeModules: org.activeModules },
            roles, isOwner, myRank: memberRank(me, roles),
            can: p => can(p),
            ai: normalizeAiConfig(org.activeModules?.aiConfig),
            web: readOrgWebSearch(org.activeModules?.aiConfig),
            policies,
        };
    } catch {
        loadFailed.value = true;
    }
};
watch(orgId, () => { ctx.value = null; void load(); }, { immediate: true });

// ---------- État des parcours ----------

const states = ref<SetupStates>({});
watch(() => [orgId.value, openedOrg.value?.activeModules] as const, ([id, modules]) => { if (id) states.value = readSetupStates(id, modules); }, { immediate: true });

const list = computed(() => (ctx.value ? visibleParcours(ctx.value.org) : []));
const doneCount = computed(() => list.value.filter(p => states.value[p.id]?.state === 'done').length);
const withoutParcours = computed(() => NO_PARCOURS.map(m => ({ key: m.module, icon: m.icon, name: MODULE_NAMES[m.module], included: !!openedOrg.value?.features?.includes(m.module) })));
const headline = computed(() => {
    const running = list.value.filter(p => states.value[p.id]?.state === 'progress').map(p => p.name);
    const base = `${doneCount.value} parcours fait${doneCount.value > 1 ? 's' : ''} sur ${list.value.length}`;
    return `${base}${running.length ? ` ; ${running.join(', ')} en cours` : ''}. Chaque réponse règle les paramètres à votre place.`;
});
const day = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

// ---------- Parcours ouvert (?p=…) ----------

const mainEl = ref<HTMLElement | null>(null);
const running = computed(() => {
    const p = parcoursOf(route.query.p);
    return p && ctx.value && list.value.includes(p) && canRunParcours(p, ctx.value) ? p : null;
});
const startAt = ref(0);
const open = (id: ParcoursId, step = 0) => {
    startAt.value = step;
    void router.push({ query: { ...route.query, p: id } });
};
const close = () => {
    const { p: _p, ...rest } = route.query;
    void router.push({ query: rest });
    void load();
};
watch(running, () => { void nextTick(() => mainEl.value?.scrollTo({ top: 0 })); });

const save = async (state: 'done' | 'progress', step?: number) => {
    const id = orgId.value, p = running.value;
    if (!id || !p) return;
    const next = await writeSetupState(id, p.id, state, step, user.value?.id ?? '');
    if (next) states.value = { ...states.value, ...next };
};
const onProgress = (step: number) => { if (states.value[running.value!.id]?.state !== 'done') void save('progress', step); };
const onDone = () => { void save('done'); };
</script>

<style scoped>
.sp-row { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.875rem; min-height: 4.25rem; padding: 0.75rem 1.25rem; }
.sp-primary { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; font-size: 0.875rem; white-space: nowrap; }
.st-track { flex: 1; height: 0.5rem; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--primary) 14%, transparent); }
.st-track > span { display: block; height: 100%; border-radius: 999px; background: var(--primary); transition: width 500ms cubic-bezier(0.22, 1, 0.36, 1); }

/* Liste des parcours ↔ parcours ouvert. */
.setup-view-enter-active { transition: opacity 220ms ease-out, transform 280ms cubic-bezier(0.22, 1, 0.36, 1); }
.setup-view-leave-active { transition: opacity 140ms ease-out, transform 140ms ease-out; }
.setup-view-enter-from { opacity: 0; transform: translateY(12px); }
.setup-view-leave-to { opacity: 0; transform: translateY(-6px); }
/* Rangées des parcours, en cascade à l'arrivée. */
.setup-row-enter-active { transition: opacity 260ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1); transition-delay: calc(var(--i, 0) * 45ms); }
.setup-row-enter-from { opacity: 0; transform: translateY(8px); }
.setup-pop-enter-active { transition: opacity 180ms ease-out, transform 240ms cubic-bezier(0.34, 1.45, 0.64, 1); }
.setup-pop-leave-active { transition: opacity 120ms ease-out; }
.setup-pop-enter-from { opacity: 0; transform: scale(0.85); }
.setup-pop-leave-to { opacity: 0; }
</style>
