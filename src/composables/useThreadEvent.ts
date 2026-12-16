import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue';
import sfetch from '@/assets/utils/sfetch';
import useWSocket from './useWSocket';
import { useEventPanels } from './useEventPanels';
import { agendaEnabled, openedOrg, user } from '@/assets/var';
import type { ListOccurrencesResponse, OccurrenceInstance } from '@/types/agenda';

/**
 * Évènement de MON agenda qui se tient dans ce salon (CalendarEvent.threadId),
 * en cours ou à venir dans les 24 h — affiché dans l'en-tête du salon
 * (ThreadLayout.vue). Seuls mes évènements (créés ou où je suis invité) :
 * lier un évènement à un salon ne le rend pas visible à tous ses membres.
 *
 * State local à chaque appel : ne touche jamais les occurrences partagées de
 * useAgenda.ts (vue Agenda).
 */

const WINDOW_MS = 24 * 3_600_000;
const SOCKET_EVENTS = [
    'agenda:event-created',
    'agenda:event-updated',
    'agenda:event-deleted',
    'agenda:occurrence-updated',
    'agenda:occurrence-cancelled',
    'agenda:rsvp-updated'
];

export function useThreadEvent(threadId: Ref<string | null | undefined>) {
    const occurrences = ref<OccurrenceInstance[]>([]);
    const now = ref(Date.now());
    let seq = 0;

    async function refresh() {
        const orgId = openedOrg.value?.id;
        const id = threadId.value;
        const mine = ++seq;
        if (!orgId || !id || !agendaEnabled.value) {
            occurrences.value = [];
            return;
        }
        now.value = Date.now();
        try {
            // Depuis 12 h : un évènement long commencé avant reste « en cours ».
            const params = new URLSearchParams({
                from: new Date(now.value - 12 * 3_600_000).toISOString(),
                to: new Date(now.value + WINDOW_MS).toISOString()
            });
            const res = await sfetch(`/api/orgs/${orgId}/agenda/events?${params.toString()}`);
            if (!res.ok || mine !== seq) return;
            const data: ListOccurrencesResponse = await res.json();
            occurrences.value = data.occurrences.filter(o => o.thread?.id === id);
        } catch {
            // Silencieux : l'en-tête garde l'affichage précédent.
        }
    }

    /** L'évènement en cours, sinon le prochain ; jamais une journée entière ni un évènement décliné. */
    const current = computed<OccurrenceInstance | null>(() => {
        const t = now.value;
        return occurrences.value
            .filter(o => !o.allDay && new Date(o.endAt).getTime() > t)
            .filter(o => o.attendees.find(a => a.userId === user.value?.id)?.status !== 'DECLINED')
            .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())[0] ?? null;
    });

    const isOngoing = computed(() => !!current.value && new Date(current.value.startAt).getTime() <= now.value);

    watch(threadId, refresh);
    watch(() => openedOrg.value?.id, refresh);

    const { onEventPanelChange } = useEventPanels();
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const refreshSoon = () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(refresh, 800);
    };
    onEventPanelChange(refreshSoon);

    // L'horloge fait passer « dans 10 min » à « en cours » sans requête.
    const clock = window.setInterval(() => { now.value = Date.now(); }, 30_000);

    onMounted(async () => {
        refresh();
        const socket = await useWSocket();
        for (const ev of SOCKET_EVENTS) socket.value?.on(ev, refreshSoon);
    });
    onUnmounted(async () => {
        window.clearInterval(clock);
        if (debounce) clearTimeout(debounce);
        const socket = await useWSocket();
        for (const ev of SOCKET_EVENTS) socket.value?.off(ev, refreshSoon);
    });

    return { current, isOngoing, now, refresh };
}
