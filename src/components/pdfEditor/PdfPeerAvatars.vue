<template>
    <div v-if="people.length" class="flex items-center shrink-0" role="list" aria-label="Personnes sur ce PDF">
        <button
            v-for="p in shown"
            :key="p.userId"
            type="button"
            role="listitem"
            class="pdf-avatar"
            :style="{ '--ring': p.color }"
            :title="p.page === null ? p.name : `${p.name} · page ${p.page + 1}`"
            :aria-label="p.page === null ? p.name : `${p.name}, page ${p.page + 1} : y aller`"
            :disabled="p.page === null"
            @click="p.page !== null && emit('go', p.page)"
        >
            <img :src="defaultAvatar(p.name, p.color)" alt="" draggable="false" />
        </button>
        <span v-if="hidden > 0" class="pdf-avatar pdf-avatar-more" role="listitem" :title="`${hidden} autre${hidden > 1 ? 's' : ''}`">+{{ hidden }}</span>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { usePdfPresence } from './pdfPresence';

const emit = defineEmits<{ go: [pageIndex: number] }>();

const MAX_SHOWN = 4;
const presence = usePdfPresence();

/** Une entrée par personne (plusieurs onglets d'une même personne n'en font qu'une), avec sa page. */
const people = computed(() => {
    if (!presence) return [];
    const byUser = new Map<string, { userId: string; name: string; color: string; page: number | null }>();
    for (const [socketId, peer] of presence.peers.value) {
        const page = presence.cursors.value.get(socketId)?.pg ?? null;
        const known = byUser.get(peer.userId);
        if (known) { if (known.page === null) known.page = page; continue; }
        byUser.set(peer.userId, { userId: peer.userId, name: presence.displayName(peer.userId), color: presence.colorOf(peer.userId), page });
    }
    return [...byUser.values()];
});
const shown = computed(() => people.value.slice(0, MAX_SHOWN));
const hidden = computed(() => people.value.length - shown.value.length);
</script>

<style scoped>
.pdf-avatar {
    flex: none;
    width: 1.75rem;
    height: 1.75rem;
    margin-left: -0.375rem;
    border-radius: 9999px;
    overflow: hidden;
    box-shadow: 0 0 0 2px var(--bg), 0 0 0 3.5px var(--ring, var(--border-color));
    transition: transform 0.1s;
}
.pdf-avatar:first-child { margin-left: 0; }
.pdf-avatar img { display: block; width: 100%; height: 100%; }
button.pdf-avatar:not(:disabled):hover { transform: translateY(-1px); }
button.pdf-avatar:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
.pdf-avatar-more {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--bg2);
    color: var(--text2);
    font-size: 0.6875rem;
    font-weight: 600;
    --ring: var(--border-color);
}
</style>
