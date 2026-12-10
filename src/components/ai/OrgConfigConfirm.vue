<template>
    <div class="flex flex-col gap-3">
        <div class="flex items-start gap-3 text-sm text-(--text)">
            <span class="icon-badge w-9 h-9 rounded-full bg-(--primary)/15 flex items-center justify-center shrink-0">
                <i class="bi bi-sliders text-(--primary) text-base relative z-10" />
            </span>
            <div class="min-w-0 flex-1">
                <p class="font-medium">Synco AI propose de changer {{ changes ? `${changes.length} réglage${changes.length > 1 ? 's' : ''}` : 'des réglages' }}</p>
                <p class="text-xs text-(--text2)"><i class="bi bi-laptop" /> Exécuté par votre appareil, avec vos droits</p>
            </div>
        </div>

        <p v-if="!changes" class="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500" role="alert">Demande illisible (réglage inconnu ou clé d’API dans la demande) : refusez-la, rien ne sera changé.</p>
        <template v-else>
            <ol class="flex flex-col gap-1">
                <li v-for="c in rows" :key="c.n" class="flex items-start gap-2.5 rounded-lg bg-(--text)/5 px-3 py-2 text-sm">
                    <i :class="['bi', c.icon, 'mt-0.5 text-(--text2)']" />
                    <span class="min-w-0 break-words">{{ c.label }}</span>
                </li>
            </ol>
            <PowerRaiseSection :model="model" :org-id="orgId" class="!mt-0" @busy="busy = $event" />
        </template>

        <div class="flex flex-wrap gap-2">
            <button type="button" class="primary px-4 py-2 rounded-xl text-sm font-medium disabled:opacity-40" :disabled="!changes || busy" @click="!busy && changes && emit('accept')">
                {{ busy ? 'Relecture des réglages…' : `Accepter ${changes && changes.length > 1 ? `les ${changes.length} changements` : 'le changement'}` }}
            </button>
            <button type="button" class="danger px-4 py-2 rounded-xl text-sm font-medium" @click="emit('reject')">Refuser</button>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { openedOrg } from '@/assets/var';
import PowerRaiseSection from '@/services/aiRuntime/plan/PowerRaiseSection.vue';
import { orgResolver } from '@/services/aiRuntime/plan/planEnv';
import { namedConfigLabel } from '@/services/aiRuntime/planKinds/orgConfigKind';
import { parseConfigChanges } from '@/services/aiRuntime/planKinds/orgConfigClient';
import { planKindDescription } from '@/services/aiRuntime/planKinds';

/**
 * Confirmation de `change_org_settings` hors runtime (15 §13.5, relecture I2) : la même liste et la même section rouge
 * que la carte du plan ; jamais « Toujours accepter » (PC149) ; « Accepter » désactivé tant que l'état n'est pas relu.
 * `orgId` : org de la CONVERSATION.
 */
const props = defineProps<{ toolCallId: string; args: unknown; orgId: string }>();
const emit = defineEmits<{ accept: []; reject: [] }>();

const busy = ref(true);
const changes = computed(() => parseConfigChanges(props.args));
const resolver = orgResolver(() => (openedOrg.value?.id === props.orgId ? openedOrg.value : null));
const rows = computed(() => (changes.value ?? []).map(c => ({
    n: c.n,
    icon: planKindDescription(c.kind)?.icon ?? 'bi-sliders',
    label: namedConfigLabel(c.kind, c.args, { member: id => resolver.resolve('user', id) }),
})));
const model = computed(() => ({ planId: props.toolCallId, actions: rows.value.map((r, i) => ({ ...changes.value![i]!, label: r.label })) }));
</script>
