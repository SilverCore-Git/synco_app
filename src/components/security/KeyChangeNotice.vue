<template>
    <div v-if="ids.length" class="mb-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-(--text)/5 text-xs text-(--text2)" role="status">
        <i class="bi bi-key shrink-0" aria-hidden="true" />
        <span class="flex-1 min-w-0">{{ $p(firstName) }}{{ others }} {{ ids.length > 1 ? 'ont' : 'a' }} changé de clé.</span>
        <button class="shrink-0 text-(--text) hover:underline" @click="keyTrustPanel = ids">Vérifier</button>
        <button class="shrink-0 p-1" title="Masquer" aria-label="Masquer" @click="hideKeyAlerts(ids)"><i class="bi bi-x-lg" /></button>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { openedOrg } from '@/assets/var';
import { hiddenKeyAlerts, hideKeyAlerts, keyTrustAlerts, keyTrustPanel } from '@/assets/utils/keyTrust';
import { shownMemberIds } from '@/assets/utils/keyRecipients';

/** Contacts de cette conversation dont la clé a changé sans preuve : UNE ligne, jamais une rangée par personne. */
const props = defineProps<{ threadId?: string; userId?: string }>();

const ids = computed(() => {
    const pending = keyTrustAlerts.value.filter((a) => !hiddenKeyAlerts.value.has(a.userId)).map((a) => a.userId);
    if (!pending.length) return [];
    if (props.userId) return pending.filter((id) => id === props.userId);
    const members = props.threadId ? shownMemberIds('thread', props.threadId) : new Set<string>();
    return pending.filter((id) => members.has(id));
});
const firstName = computed(() => openedOrg.value?.members?.find((m) => m.userId === ids.value[0])?.user?.name || 'Un membre');
const others = computed(() => {
    const n = ids.value.length - 1;
    return n > 0 ? ` et ${n.toLocaleString('fr-FR')} autre${n > 1 ? 's' : ''}` : '';
});
</script>
