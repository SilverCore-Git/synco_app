<template>
    <section class="next-card">
        <!-- Prochain évènement (ou celui en cours) -->
        <div v-if="loading" class="space-y-2 animate-pulse">
            <div class="h-4 w-32 bg-(--text)/5 rounded"></div>
            <div class="h-7 w-3/4 bg-(--text)/5 rounded-lg"></div>
            <div class="h-4 w-1/2 bg-(--text)/5 rounded"></div>
        </div>

        <template v-else-if="next">
            <div class="flex items-baseline justify-between gap-3 text-[0.8rem] text-(--text2)">
                <span>{{ isOngoing ? 'En ce moment' : 'Prochain évènement' }}</span>
                <span class="font-semibold text-(--text) tabular-nums">{{ countdown }}</span>
            </div>
            <div class="min-w-0">
                <h2 class="next-title">{{ next.title }}</h2>
                <p class="text-sm text-(--text2) truncate tabular-nums mt-0.5">
                    {{ timeRange }}<template v-if="eventThread"> · <i :class="eventThreadIcon"></i> {{ eventThread.name }}</template><template v-if="metaLine"> · {{ metaLine }}</template>
                </p>
            </div>
            <div class="flex items-center justify-between gap-3 flex-wrap">
                <div class="flex">
                    <img
                        v-for="(a, i) in attendeeFaces"
                        :key="a.id"
                        :src="a.avatarUrl || defaultAvatar(a.name)"
                        :title="a.name"
                        alt=""
                        class="w-7 h-7 rounded-full object-cover border-2 border-(--bg2)"
                        :class="i > 0 ? '-ml-2' : ''"
                    />
                    <span
                        v-if="extraAttendees > 0"
                        class="-ml-2 w-7 h-7 rounded-full border-2 border-(--bg2) bg-(--bg3) text-[11px] font-bold text-(--text2) grid place-items-center"
                    >+{{ extraAttendees }}</span>
                </div>
                <div class="flex items-center gap-2">
                    <a :href="router.resolve(eventLink).href" class="next-btn" @click.prevent="next && openEvent(orgId!, next)">
                        Voir l'évènement
                    </a>
                    <!-- L'évènement se tient dans un salon : y aller d'ici -->
                    <button v-if="eventThread?.option && joinNow" class="next-join" @click="goToEventThread(eventThread)">
                        <i class="bi bi-headset"></i> Rejoindre
                    </button>
                    <button v-else-if="eventThread?.option" class="next-btn" @click="goToEventThread(eventThread, { join: false })">
                        Ouvrir le salon
                    </button>
                </div>
            </div>
        </template>

        <div v-else class="min-w-0">
            <p class="text-[0.8rem] text-(--text2)">Prochain évènement</p>
            <h2 class="next-title">Rien de prévu</h2>
            <p class="text-sm text-(--text2) mt-0.5">Votre agenda est libre pour les prochains jours.</p>
        </div>

        <!-- Salons vocaux occupés, puis la présence : une liste à l'encre, le vert réservé au direct -->
        <div class="next-list">
            <div v-for="room in liveRooms" :key="room.thread.id" class="next-row">
                <span class="live-dot" aria-hidden="true"></span>
                <div class="min-w-0 flex-1">
                    <p class="text-sm font-semibold text-(--text) truncate">{{ room.thread.name }} · {{ room.spaceName }}</p>
                    <p class="text-xs text-(--text2) truncate">{{ room.names }}</p>
                </div>
                <div class="hidden sm:flex">
                    <img
                        v-for="(p, i) in room.faces"
                        :key="p.identity"
                        :src="p.avatarUrl || defaultAvatar(p.name)"
                        :title="p.name"
                        alt=""
                        class="w-6 h-6 rounded-full object-cover border-2 border-(--bg2)"
                        :class="[i > 0 ? '-ml-2' : '', p.isSpeaking ? 'ring-2 ring-(--text)' : '']"
                    />
                </div>
                <button class="next-join" @click="join(room)">
                    <i class="bi bi-headset"></i> Rejoindre
                </button>
            </div>
            <p v-if="liveRooms.length === 0" class="next-row text-xs text-(--text2)">
                <i class="bi bi-headset"></i> Aucun salon vocal occupé
            </p>

            <!-- Membres en ligne : quelques visages et le compte, jamais une ligne par membre -->
            <button class="next-row text-xs text-(--text2) hover:text-(--text) transition-colors" @click="$emit('show-members')">
                <div class="flex">
                    <img
                        v-for="(m, i) in onlineFaces"
                        :key="m.id"
                        :src="m.avatarUrl || defaultAvatar(m.name)"
                        :title="m.name"
                        alt=""
                        class="w-6 h-6 rounded-full object-cover border-2 border-(--bg2)"
                        :class="i > 0 ? '-ml-2' : ''"
                    />
                </div>
                <span class="tabular-nums">{{ onlineCount }} {{ onlineCount > 1 ? 'membres en ligne' : 'membre en ligne' }} sur {{ memberCount }}</span>
            </button>
        </div>
    </section>
</template>

<script lang="ts" setup>
import { computed, watch } from 'vue';
import { useRouter } from 'vue-router';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { openedOrg } from '@/assets/var';
import { useVoicePresence } from '@/composables/useVoicePresence';
import { useEventPanels } from '@/composables/useEventPanels';
import { joinVoiceThread } from '@/composables/useVoiceJoin';
import { useEventThread } from '@/composables/useEventThread';
import type { OccurrenceInstance } from '@/types/agenda';
import type { Thread } from '@/types/types';

const props = defineProps<{
    next: OccurrenceInstance | null;
    loading: boolean;
    now: number;
}>();

defineEmits<{ (e: 'show-members'): void }>();

const orgId = computed(() => openedOrg.value?.id);

function userById(id: string) {
    return openedOrg.value?.members?.find(m => String(m.userId) === String(id))?.user;
}

// --- Prochain évènement ---

const startMs = computed(() => props.next ? new Date(props.next.startAt).getTime() : 0);
const endMs = computed(() => props.next ? new Date(props.next.endAt).getTime() : 0);
const isOngoing = computed(() => !!props.next && !props.next.allDay && props.now >= startMs.value);

function hm(ms: number) {
    return new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function isSameDay(a: Date, b: Date) {
    return a.toDateString() === b.toDateString();
}

const timeRange = computed(() => {
    if (!props.next) return '';
    const start = new Date(startMs.value);
    const today = new Date(props.now);
    const tomorrow = new Date(props.now); tomorrow.setDate(tomorrow.getDate() + 1);
    const day = isSameDay(start, today) ? '' : isSameDay(start, tomorrow) ? 'Demain, '
        : start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ', ';
    if (props.next.allDay) return (day ? day.replace(/, $/, '') : "Aujourd'hui") + ' · journée entière';
    return `${day}${hm(startMs.value)} – ${hm(endMs.value)}`;
});

const countdown = computed(() => {
    if (!props.next) return '';
    if (props.next.allDay) return isSameDay(new Date(startMs.value), new Date(props.now)) ? "aujourd'hui" : '';
    if (isOngoing.value) return 'en cours';
    const min = Math.max(1, Math.round((startMs.value - props.now) / 60_000));
    if (min < 60) return `dans ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `dans ${h} h${min % 60 ? ' ' + String(min % 60).padStart(2, '0') : ''}`;
    const d = Math.round(h / 24);
    return `dans ${d} jour${d > 1 ? 's' : ''}`;
});

const attendeeUsers = computed(() =>
    (props.next?.attendees || [])
        .filter(a => a.status !== 'DECLINED')
        .map(a => userById(a.userId))
        .filter((u): u is NonNullable<typeof u> => !!u)
);
const attendeeFaces = computed(() => attendeeUsers.value.slice(0, 5));
const extraAttendees = computed(() => Math.max(0, attendeeUsers.value.length - 5));

const metaLine = computed(() => {
    const parts: string[] = [];
    if (props.next?.location) parts.push(props.next.location);
    const n = attendeeUsers.value.length;
    if (n > 0) parts.push(`${n} participant${n > 1 ? 's' : ''}`);
    return parts.join(' · ');
});

// --- Salon de l'évènement ---
// « Rejoindre » ne s'affiche qu'à l'approche d'un salon vocal (15 min avant,
// et pendant) ; avant, ou pour un salon texte, on ouvre simplement le salon.

const { describeEventThread, goToEventThread } = useEventThread();
const eventThread = computed(() => describeEventThread(props.next?.thread));
const eventThreadIcon = computed(() =>
    !eventThread.value?.accessible ? 'bi bi-lock' : eventThread.value.type === 'vocal' ? 'bi bi-volume-up' : 'bi bi-hash'
);
const joinNow = computed(() =>
    eventThread.value?.type === 'vocal' && !!props.next && !props.next.allDay
    && props.now >= startMs.value - 15 * 60_000 && props.now < endMs.value
);

// Clic : l'évènement s'ouvre dans le dock (useEventPanels). Le lien vers
// l'agenda (?eventId=, même chemin que les notifications) reste pour
// l'ouverture dans un nouvel onglet.
const router = useRouter();
const { openEvent } = useEventPanels();

const eventLink = computed(() => ({
    path: `/${orgId.value}/agenda`,
    query: props.next ? { eventId: props.next.eventId } : {}
}));

// --- Vocal en cours ---

const { voiceByThread, refreshForOrg } = useVoicePresence();

watch(orgId, id => { if (id) refreshForOrg(); }, { immediate: true });

const liveRooms = computed(() => {
    const rooms: { thread: Thread; spaceId: string; spaceName: string; names: string; faces: { identity: string; name: string; avatarUrl?: string; isSpeaking?: boolean }[] }[] = [];
    for (const space of openedOrg.value?.spaces || []) {
        for (const thread of space.threads || []) {
            if (thread.type !== 'vocal') continue;
            const participants = voiceByThread.value.get(thread.id) || [];
            if (participants.length === 0) continue;
            const faces = participants.map(p => {
                const u = userById(p.identity);
                return { identity: p.identity, name: u?.name || 'Anonyme', avatarUrl: u?.avatarUrl, isSpeaking: p.isSpeaking };
            });
            const firstNames = faces.map(f => f.name.split(' ')[0]);
            const names = firstNames.length > 3
                ? `${firstNames.slice(0, 3).join(', ')} et ${firstNames.length - 3} autre${firstNames.length - 3 > 1 ? 's' : ''}`
                : firstNames.join(', ');
            rooms.push({ thread, spaceId: space.id, spaceName: space.name, names, faces: faces.slice(0, 4) });
        }
    }
    return rooms.slice(0, 2);
});

async function join(room: { thread: Thread; spaceId: string }) {
    await joinVoiceThread(room.thread, room.spaceId);
}

// --- Présence ---

const onlineMembers = computed(() =>
    (openedOrg.value?.members || [])
        .map(m => m.user)
        .filter((u): u is NonNullable<typeof u> => !!u && !!u.data?.status && u.data.status !== 'offline')
);
const onlineCount = computed(() => onlineMembers.value.length || openedOrg.value?.stats?.onlineCount || 0);
const memberCount = computed(() => openedOrg.value?.members?.length || openedOrg.value?.stats?.memberCount || 0);
const onlineFaces = computed(() => onlineMembers.value.slice(0, 4));
</script>

<style scoped>
/* Style « Encre » : aucune couleur dans la carte, tout à l'encre ;
   le vert ne marque que le direct (point des salons occupés). */
.next-card {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1.25rem;
    border: 1px solid var(--border-color);
    border-radius: 0.75rem;
    background: var(--bg2);
    min-width: 0;
}

.next-title {
    font-size: 1.2rem;
    line-height: 1.3;
    font-weight: 600;
    color: var(--text);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

/* Action secondaire : pastille grise */
.next-btn {
    display: inline-flex;
    align-items: center;
    height: 2rem;
    padding: 0 0.875rem;
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--text) 6%, transparent);
    color: var(--text);
    font-size: 0.8rem;
    font-weight: 600;
    transition: background-color 0.15s, transform 0.1s;
}
.next-btn:hover { background: color-mix(in srgb, var(--text) 11%, transparent); }
.next-btn:active { transform: scale(0.95); }

.next-list {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border-color);
}

.next-row {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.625rem 0;
    text-align: left;
}
.next-row + .next-row { border-top: 1px solid var(--border-color); }
.next-row:last-child { padding-bottom: 0; }

/* Action principale : bouton plein à l'encre (clair en thème sombre) */
.next-join {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 2rem;
    padding: 0 0.875rem;
    border-radius: 0.5rem;
    background: var(--text);
    color: var(--bg2);
    font-size: 0.8rem;
    font-weight: 600;
    transition: opacity 0.15s, transform 0.1s;
}
.next-join:hover { opacity: 0.85; }
.next-join:active { transform: scale(0.95); }

.live-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex-shrink: 0;
    border-radius: 999px;
    background: var(--primary);
    animation: live-pulse 1.8s infinite;
}
@keyframes live-pulse {
    0% { box-shadow: 0 0 0 0 var(--glow-primary-strong); }
    70% { box-shadow: 0 0 0 7px transparent; }
    100% { box-shadow: 0 0 0 0 transparent; }
}
@media (prefers-reduced-motion: reduce) { .live-dot { animation: none; } }
</style>
