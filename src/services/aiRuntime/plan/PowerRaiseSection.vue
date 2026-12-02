<template>
    <section v-if="hasConfig && (loading || rows.length || forbidden.length)" class="mt-3 flex flex-col gap-2" aria-live="polite">
        <div v-if="loading" class="rounded-xl bg-red-500/8 px-3.5 py-3" aria-busy="true">
            <div class="h-3 w-2/3 rounded bg-red-500/20 animate-pulse" />
            <div class="mt-2 h-3 w-1/2 rounded bg-red-500/15 animate-pulse" />
        </div>
        <div v-else-if="rows.length" class="rounded-xl bg-red-500/10 px-3.5 py-3 text-(--text)" role="note" :aria-labelledby="headId">
            <h4 :id="headId" class="flex items-center gap-2 text-sm font-bold text-red-600 dark:text-red-400">
                <i class="bi bi-exclamation-octagon-fill" /> Ceci augmente ce que Synco AI peut faire
            </h4>
            <ul class="mt-2 flex flex-col gap-2">
                <li v-for="r in rows" :key="r.n" class="text-sm leading-snug">
                    <p class="font-semibold">{{ r.label }}</p>
                    <p v-for="(s, i) in r.sentences" :key="i" class="mt-0.5 flex gap-1.5 text-(--text)"><span class="text-red-500" aria-hidden="true">●</span><span>{{ s }}</span></p>
                </li>
            </ul>
            <p v-if="!stateComplete" class="mt-2 text-xs text-(--text2)">Une partie des réglages actuels n’a pas pu être relue : par prudence, ces changements sont comptés comme des hausses.</p>
        </div>
        <div v-if="!loading && forbidden.length" class="rounded-xl bg-amber-500/12 px-3.5 py-2.5 text-sm text-amber-700 dark:text-amber-400" role="alert">
            <p class="font-semibold"><i class="bi bi-slash-circle" /> Vous n’avez pas ce droit : {{ forbidden.length > 1 ? 'ces actions seront refusées' : 'cette action sera refusée' }} à l’exécution</p>
            <ul class="mt-1 flex flex-col gap-0.5">
                <li v-for="(f, i) in forbidden" :key="i" class="break-words">{{ f }}</li>
            </ul>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { openedOrg } from '@/assets/var';
import { isConfigKind, configAllowed, type ConfigRights } from '../planKinds/orgConfigArgs';
import { loadConfigRights, loadRaiseState, raisesForPlan, raiseSentence, type RaiseState } from './powerRaise';
import type { PlanModel } from './planModel';

/**
 * Section rouge de la carte du plan (15 §13.3 point 3, PC147) : hausses des pouvoirs de l'agent, calculées ICI depuis
 * l'état courant relu par l'appareil (jamais depuis le plan), une phrase par effet ; et recontrôle de la permission
 * à l'affichage (point 1). Rien n'est affiché pour un plan sans action de configuration.
 */
const props = defineProps<{ model: PlanModel }>();

const headId = `raise-${Math.random().toString(36).slice(2, 8)}`;
const configActions = computed(() => props.model.actions.filter(a => isConfigKind(a.kind)));
const hasConfig = computed(() => configActions.value.length > 0);
const loading = ref(false);
const state = ref<RaiseState>({});
const rights = ref<ConfigRights | null>(null);

const stateComplete = computed(() => !!state.value.aiConfig && !!state.value.policies && !!state.value.optIns && !!state.value.modules);
const rows = computed(() => raisesForPlan(configActions.value, state.value).map(r => ({ n: r.n, label: r.label, sentences: r.raises.map(raiseSentence) })));
const forbidden = computed(() => (rights.value
    ? configActions.value.filter(a => isConfigKind(a.kind) && !configAllowed(a.kind, a.args, rights.value)).map(a => a.label)
    : []));

watch(() => [props.model.planId, hasConfig.value] as const, async ([, has]) => {
    const orgId = openedOrg.value?.id;
    if (!has || !orgId) return;
    loading.value = true;
    try {
        const [s, r] = await Promise.all([loadRaiseState(orgId).catch(() => ({})), loadConfigRights(orgId).catch(() => null)]);
        state.value = s;
        rights.value = r;
    } finally {
        loading.value = false;
    }
}, { immediate: true });
</script>
