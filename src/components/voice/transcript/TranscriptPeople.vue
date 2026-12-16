<template>
    <section v-if="total" class="border-b border-(--border-color)" aria-labelledby="tr-people">
        <button
            type="button"
            @click="open = !open"
            class="w-full flex items-center gap-2 px-4 py-2.5 text-left hover:bg-(--text)/3 transition-colors"
            :aria-expanded="open"
            aria-controls="tr-people-list"
        >
            <h3 id="tr-people" class="text-xs font-medium text-(--text) shrink-0">
                {{ total }} participant{{ total > 1 ? 's' : '' }}
            </h3>
            <span class="flex-1 min-w-0 truncate text-xs text-(--text2) tabular-nums">{{ summary }}</span>
            <i
                class="bi bi-chevron-down text-[10px] text-(--text2)"
                :class="animationsEnabled ? 'transition-transform duration-200' : ''"
                :style="{ transform: open ? 'rotate(180deg)' : '' }"
                aria-hidden="true"
            />
        </button>

        <div
            id="tr-people-list"
            class="grid"
            :class="animationsEnabled ? 'transition-[grid-template-rows] duration-200 ease-out' : ''"
            :style="{ gridTemplateRows: open ? '1fr' : '0fr' }"
            :inert="!open"
        >
            <div class="overflow-hidden">
                <!-- Plafonnée : un appel peut réunir des centaines de personnes (orgs de 1000 membres). -->
                <ul class="px-4 pb-3 space-y-1.5">
                    <li v-for="p in shown" :key="p.userId" class="flex items-center gap-2">
                        <img :src="avatarOf(p.userId)" alt="" class="w-5 h-5 rounded-full shrink-0" />
                        <span class="flex-1 min-w-0 truncate text-xs text-(--text)">{{ nameOf(p.userId) }}{{ p.userId === meId ? ' (vous)' : '' }}</span>
                        <span class="flex-none inline-flex items-center gap-1 text-[11px] whitespace-nowrap" :class="META[p.status].tone">
                            <i class="bi" :class="META[p.status].icon" aria-hidden="true" />{{ META[p.status].one }}
                        </span>
                    </li>
                    <li v-if="hidden" class="pl-7 text-[11px] text-(--text2)">et {{ hidden }} autre{{ hidden > 1 ? 's' : '' }}</li>
                </ul>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { user } from '@/assets/var';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { voiceStatusOf, type VoiceStatus } from '@/services/callTranscript/types';
import { useTranscriptActions } from './useTranscriptActions';

const LIMIT = 12;

const { participants, nameOf } = useCallTranscription();
const { animationsEnabled } = useMotion();
const { avatarOf } = useTranscriptActions();
const meId = computed(() => user.value?.id ?? '');
const open = ref(false);

// Ordre d'affichage : ce qui attend une réponse d'abord, puis ce qui est transcrit, puis le reste.
const META: Record<VoiceStatus, { order: number; one: string; many: string; icon: string; tone: string }> = {
    pending: { order: 0, one: 'en attente', many: 'en attente', icon: 'bi-hourglass-split', tone: 'text-amber-500' },
    transcribed: { order: 1, one: 'transcrit', many: 'transcrits', icon: 'bi-check2', tone: 'text-green-500' },
    refused: { order: 2, one: 'non transcrit', many: 'non transcrits', icon: 'bi-mic-mute', tone: 'text-(--text2)' },
    device_unable: { order: 3, one: 'appareil incompatible', many: 'appareils incompatibles', icon: 'bi-cpu', tone: 'text-(--text2)' },
};

const people = computed(() =>
    Object.values(participants.value)
        .map(p => ({ userId: p.userId, status: voiceStatusOf(p) }))
        .sort((a, b) => META[a.status].order - META[b.status].order || nameOf(a.userId).localeCompare(nameOf(b.userId), 'fr')),
);
const total = computed(() => people.value.length);
const shown = computed(() => people.value.slice(0, LIMIT));
const hidden = computed(() => Math.max(0, total.value - LIMIT));

/** « 3 transcrits · 1 en attente » : les totaux, jamais les noms, dans la ligne repliée. */
const summary = computed(() => {
    const n: Partial<Record<VoiceStatus, number>> = {};
    for (const p of people.value) n[p.status] = (n[p.status] ?? 0) + 1;
    return (Object.keys(META) as VoiceStatus[])
        .sort((a, b) => META[a].order - META[b].order)
        .filter(s => n[s])
        .map(s => `${n[s]} ${n[s]! > 1 ? META[s].many : META[s].one}`)
        .join(' · ');
});
</script>
