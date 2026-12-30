<template>
    <div v-for="n in notices" :key="n.kind" class="mb-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-(--text)/5 text-xs text-(--text2)" role="status">
        <i class="bi bi-person-check shrink-0" />
        <span class="flex-1 min-w-0">
            {{ summary(n.ids) }} {{ n.ids.length > 1 ? 'ont' : 'a' }} reçu l'accès
            {{ n.kind === 'thread' ? 'aux messages de ce salon' : 'aux fichiers de cet espace' }}.
        </span>
        <button class="shrink-0 text-(--text) hover:underline" @click="opened = n.kind">Voir</button>
        <button class="shrink-0 p-1" title="Masquer" aria-label="Masquer" @click="dismissAccessGrants(n.kind, n.ref)"><i class="bi bi-x-lg" /></button>
    </div>

    <Popup :isOpen="!!openedNotice" @close="opened = null">
        <template #title>Accès récents</template>
        <div v-if="openedNotice" class="flex flex-col gap-4">
            <p class="text-sm text-(--text2) leading-relaxed">
                Votre appareil a transmis la clé à ces personnes, qu'il voyait pour la première fois. Si l'une d'elles ne devrait
                pas y avoir accès, prévenez un administrateur.
            </p>
            <input
                v-if="openedNotice.ids.length > SEARCH_FROM" v-model="search" type="search" placeholder="Rechercher une personne…" aria-label="Rechercher une personne" @keydown.stop
                class="w-full bg-(--bg) border border-(--border-color) rounded-xl px-4 py-2 text-sm text-(--text) focus:outline-none focus:border-(--primary)"
            />
            <ul class="flex flex-col gap-1.5">
                <li v-for="p in people.slice(0, SHOWN_MAX)" :key="p.id" class="text-sm text-(--text) truncate">{{ $p(p.name) }}</li>
            </ul>
            <p v-if="people.length > SHOWN_MAX" class="text-xs text-(--text2)">
                {{ (people.length - SHOWN_MAX).toLocaleString('fr-FR') }} autres personnes : précisez la recherche pour les trouver.
            </p>
        </div>
        <template #footer><button class="default" @click="opened = null">Fermer</button></template>
    </Popup>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import { openedOrg } from '@/assets/var';
import { accessGrantsRevision, dismissAccessGrants, readAccessGrants, type RecipientKind } from '@/assets/utils/keyRecipients';

/**
 * Personnes vues pour la première fois par cet appareil et à qui il a transmis la clé (keyRecipients.ts) : UNE ligne
 * groupée par clé, écrite par l'appareil. Liste bornée : une organisation compte des milliers de membres.
 */
const props = defineProps<{ threadId?: string; spaceId?: string }>();

const NAMED = 2;
const SEARCH_FROM = 6;
const SHOWN_MAX = 50;

type Notice = { kind: RecipientKind; ref: string; ids: string[] };
const notices = ref<Notice[]>([]);
watch([() => props.threadId, () => props.spaceId, accessGrantsRevision], async ([threadId, spaceId]) => {
    const wanted: Array<[RecipientKind, string]> = [];
    if (threadId) wanted.push(['thread', threadId]);
    if (spaceId) wanted.push(['space', spaceId]);
    const read = await Promise.all(wanted.map(async ([kind, ref]) => ({ kind, ref, ids: await readAccessGrants(kind, ref).catch(() => []) })));
    if (threadId === props.threadId && spaceId === props.spaceId) notices.value = read.filter(n => n.ids.length > 0);
}, { immediate: true });

const names = computed(() => new Map(openedOrg.value?.members?.map((m: any) => [m.userId, m.user?.name as string | undefined]) ?? []));
const nameOf = (id: string) => names.value.get(id) || 'Membre inconnu';
const summary = (ids: string[]) => {
    const first = ids.slice(0, NAMED).map(nameOf);
    const rest = ids.length - first.length;
    return rest > 0 ? `${first.join(', ')} et ${rest.toLocaleString('fr-FR')} autre${rest > 1 ? 's' : ''}` : first.join(' et ');
};

const opened = ref<RecipientKind | null>(null);
const openedNotice = computed(() => notices.value.find(n => n.kind === opened.value) ?? null);
const search = ref('');
const people = computed(() => {
    const q = search.value.trim().toLocaleLowerCase('fr-FR');
    const all = (openedNotice.value?.ids ?? []).map(id => ({ id, name: nameOf(id) }));
    return q ? all.filter(p => p.name.toLocaleLowerCase('fr-FR').includes(q)) : all;
});
</script>
