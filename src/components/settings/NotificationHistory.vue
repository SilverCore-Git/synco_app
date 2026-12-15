<template>

    <div class="space-y-8">

        <div class="space-y-3">
            <button type="button" class="back-link" @click="emit('back')">
                <i class="bi bi-arrow-left" aria-hidden="true" />
                Réglages des notifications
            </button>
            <div class="flex items-end justify-between gap-4 flex-wrap">
                <div class="min-w-0">
                    <h3 class="text-2xl font-black text-(--text) mb-1">Historique</h3>
                    <p class="text-sm text-(--text2)" aria-live="polite">{{ countLine }}</p>
                </div>
                <button
                    v-if="unreadTotal > 0"
                    type="button"
                    class="mini-btn"
                    :disabled="markingAll"
                    @click="onMarkAll"
                >
                    <i class="bi bi-check2-all" aria-hidden="true" />
                    Tout marquer comme lu
                </button>
            </div>
        </div>

        <!-- Filtres : catégorie, puis non lues seulement. -->
        <div class="flex items-center gap-3 flex-wrap">
            <div role="radiogroup" aria-label="Catégorie" class="segmented">
                <button
                    v-for="c in categories"
                    :key="c.id"
                    type="button"
                    role="radio"
                    :aria-checked="category === c.id"
                    class="segment"
                    :class="{ active: category === c.id }"
                    @click="category = c.id"
                >
                    {{ c.label }}
                </button>
            </div>
            <button
                type="button"
                role="switch"
                :aria-checked="unreadOnly"
                class="unread-chip"
                :class="{ active: unreadOnly }"
                @click="unreadOnly = !unreadOnly"
            >
                <span class="unread-dot" aria-hidden="true" />
                Non lues seulement
            </button>
        </div>

        <!-- Chargement : la mise en page finale, valeurs remplacées par des barres. -->
        <div v-if="loading" class="settings-panel" aria-busy="true" aria-label="Chargement de l'historique">
            <div v-for="i in 6" :key="i" class="notif-row is-skeleton">
                <span class="media skeleton" />
                <span class="flex-1 min-w-0 space-y-2">
                    <span class="block skeleton h-3.5 w-2/5 rounded" />
                    <span class="block skeleton h-3 w-3/5 rounded" />
                </span>
                <span class="skeleton h-3 w-10 rounded" />
            </div>
        </div>

        <div v-else-if="error" class="state-box">
            <i class="bi bi-exclamation-circle text-red-500" aria-hidden="true" />
            <span class="flex-1">L'historique n'a pas pu être chargé.</span>
            <button type="button" class="text-action" @click="reload">Réessayer</button>
        </div>

        <p v-else-if="rows.length === 0" class="state-box text-(--text2)">
            {{ emptyLine }}
        </p>

        <template v-else>
            <section v-for="group in groups" :key="group.key" class="space-y-3" :aria-label="group.label">
                <h4 class="text-sm font-bold text-(--text2) first-letter:uppercase">{{ group.label }}</h4>
                <ul class="settings-panel">
                    <li v-for="n in group.items" :key="n.id" class="notif-row" :class="{ unread: !n.isRead }">
                        <component
                            :is="hasDestination(n) ? 'button' : 'div'"
                            :type="hasDestination(n) ? 'button' : undefined"
                            class="row-main"
                            :class="{ clickable: hasDestination(n) }"
                            @click="hasDestination(n) && open(n)"
                        >
                            <img v-if="avatarOf(n)" :src="avatarOf(n)" alt="" class="media" />
                            <span v-else class="media media-icon" aria-hidden="true">
                                <i :class="iconOf(n.type)" />
                            </span>
                            <span class="flex-1 min-w-0 text-left">
                                <span class="line-clamp-2 sm:truncate text-(--text)" :class="n.isRead ? 'font-semibold' : 'font-bold'">
                                    {{ n.title }}
                                </span>
                                <span class="block truncate text-sm text-(--text2)">
                                    {{ subline(n) }}
                                </span>
                            </span>
                            <span class="time">{{ timeOf(n.createdAt) }}</span>
                            <span class="sr-only">{{ n.isRead ? 'lue' : 'non lue' }}</span>
                        </component>
                        <button
                            v-if="!n.isRead"
                            type="button"
                            class="mark-btn"
                            :aria-label="`Marquer « ${n.title} » comme lue`"
                            title="Marquer comme lue"
                            @click="onMarkRead(n)"
                        >
                            <span class="unread-dot" aria-hidden="true" />
                        </button>
                        <span v-else class="mark-btn" aria-hidden="true" />
                    </li>
                </ul>
            </section>

            <div class="flex items-center justify-between gap-4 flex-wrap">
                <p class="text-sm text-(--text2)">{{ rows.length }} sur {{ total }}</p>
                <button
                    v-if="rows.length < total"
                    type="button"
                    class="mini-btn"
                    :disabled="loadingMore"
                    @click="loadMore"
                >
                    <i v-if="loadingMore" class="bi bi-arrow-repeat animate-spin" aria-hidden="true" />
                    Afficher plus
                </button>
            </div>
        </template>

        <p class="text-sm text-(--text2) max-w-2xl">
            Les notifications lues s'effacent d'elles-mêmes après la durée de conservation prévue ; le détail est dans « Mes données ».
        </p>

    </div>

</template>

<script setup lang="ts">

import { computed, ref, watch } from 'vue';
import sfetch from '@/assets/utils/sfetch';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { useNotification, type AppNotification } from '@/composables/useNotification';
import { useToast } from '@/composables/useToast';
import type { NotificationType } from '@/types/types';

const emit = defineEmits<{ back: []; close: [] }>();

// État propre à l'historique : la liste partagée de useNotification() alimente la cloche
// et les badges de non-lus, un filtre posé ici ne doit jamais la remplacer.
const shared = useNotification();
const toast = useToast();

type CategoryId = 'all' | 'messages' | 'mentions' | 'invitations' | 'calls' | 'agenda' | 'support' | 'ai';

// Catégories → types (enum NotificationType de synco_api). CUSTOM n'apparaît que sous « Tout ».
const categories: { id: CategoryId; label: string; types?: NotificationType[] }[] = [
    { id: 'all', label: 'Tout' },
    { id: 'messages', label: 'Messages', types: ['MESSAGE'] },
    { id: 'mentions', label: 'Mentions', types: ['MENTION', 'SUPPORT_TICKET_MENTION'] },
    { id: 'invitations', label: 'Invitations', types: ['INVITATION', 'EVENT_INVITE', 'CALENDAR_ACCESS_INVITE', 'CALENDAR_ACCESS_REQUEST', 'WORKSPACE_ADDED'] },
    { id: 'calls', label: 'Appels', types: ['CALL', 'MISSED_CALL', 'MISSED_MEET'] },
    { id: 'agenda', label: 'Tâches et agenda', types: ['TASK_ASSIGNED', 'EVENT_RSVP', 'EVENT_REMINDER', 'CALENDAR_ACCESS_GRANTED', 'CALENDAR_ACCESS_DECLINED', 'CALENDAR_ACCESS_REVOKED'] },
    { id: 'support', label: 'Support', types: ['SUPPORT_TICKET_NEW', 'SUPPORT_TICKET_ASSIGNED', 'SUPPORT_TICKET_REPLY', 'SUPPORT_TICKET_STATUS', 'SUPPORT_TICKET_PRIORITY'] },
    { id: 'ai', label: 'Synco AI', types: ['AI_TURN_DONE', 'AI_AWAITING_CONFIRMATION', 'AI_AWAITING_KEY', 'AI_AWAITING_USER', 'AI_FAILED', 'AI_AUTONOMY_WITHDRAWN'] },
];

const PAGE = 30;

const category = ref<CategoryId>('all');
const unreadOnly = ref(false);
const rows = ref<AppNotification[]>([]);
const total = ref(0);
const unreadTotal = ref(0);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(false);
const markingAll = ref(false);

const currentCategory = computed(() => categories.find(c => c.id === category.value)!);

// Un changement de filtre pendant un chargement ne doit pas laisser la réponse périmée l'emporter.
let requestSeq = 0;

const fetchPage = async (offset: number) => {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (currentCategory.value.types) params.set('types', currentCategory.value.types.join(','));
    if (unreadOnly.value) params.set('read', 'false');
    const res = await sfetch(`/api/notifications?${params.toString()}`);
    if (!res.ok) throw new Error(String(res.status));
    return await res.json() as { notifications: AppNotification[]; total: number; unreadCount: number };
};

const reload = async () => {
    const seq = ++requestSeq;
    loading.value = true;
    error.value = false;
    try {
        const page = await fetchPage(0);
        if (seq !== requestSeq) return;
        rows.value = page.notifications;
        total.value = page.total;
        unreadTotal.value = page.unreadCount;
    } catch (e) {
        if (seq !== requestSeq) return;
        console.error('[NotificationHistory]', e);
        error.value = true;
    } finally {
        if (seq === requestSeq) loading.value = false;
    }
};

const loadMore = async () => {
    const seq = requestSeq;
    loadingMore.value = true;
    try {
        const page = await fetchPage(rows.value.length);
        if (seq !== requestSeq) return;
        const known = new Set(rows.value.map(n => n.id));
        rows.value = [...rows.value, ...page.notifications.filter(n => !known.has(n.id))];
        total.value = page.total;
        unreadTotal.value = page.unreadCount;
    } catch (e) {
        console.error('[NotificationHistory]', e);
        toast.show('La suite de l\'historique n\'a pas pu être chargée', 'error');
    } finally {
        loadingMore.value = false;
    }
};

watch([category, unreadOnly], reload, { immediate: true });

// Une notification qui arrive pendant qu'on regarde l'historique s'ajoute en tête si elle
// correspond au filtre ; une lecture faite ailleurs (cloche, autre onglet) se reflète ici.
watch(() => shared.notifications.value, (list) => {
    if (loading.value || error.value) return;
    const byId = new Map(rows.value.map(n => [n.id, n]));
    const newest = rows.value[0] ? new Date(rows.value[0].createdAt).getTime() : 0;
    const fresh: AppNotification[] = [];
    for (const n of list) {
        const mine = byId.get(n.id);
        if (mine) {
            if (n.isRead && !mine.isRead) { mine.isRead = true; unreadTotal.value = Math.max(0, unreadTotal.value - 1); }
            continue;
        }
        const types = currentCategory.value.types;
        if (new Date(n.createdAt).getTime() <= newest) continue;
        if (types && !types.includes(n.type)) continue;
        if (unreadOnly.value && n.isRead) continue;
        fresh.push({ ...n });
    }
    if (!fresh.length) return;
    fresh.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    rows.value = [...fresh, ...rows.value];
    total.value += fresh.length;
    unreadTotal.value += fresh.filter(n => !n.isRead).length;
}, { deep: true });

// --- Lecture
const onMarkRead = async (n: AppNotification) => {
    if (n.isRead) return;
    n.isRead = true;
    unreadTotal.value = Math.max(0, unreadTotal.value - 1);
    await shared.markAsRead(n.id);
};

const onMarkAll = async () => {
    markingAll.value = true;
    try {
        await shared.markAllAsRead();
        rows.value.forEach(n => { n.isRead = true; });
        unreadTotal.value = 0;
    } finally {
        markingAll.value = false;
    }
};

// Même règle de navigation que la cloche (handleNotificationClick) : sans destination, la ligne
// n'est pas un lien. Ouvrir une notification ferme les paramètres.
const hasDestination = (n: AppNotification) => !!(
    n.data?.route
    || (n.type === 'CALL' && n.data?.callId)
    || (n.type === 'INVITATION' && n.data?.orgId)
);

const open = (n: AppNotification) => {
    if (!n.isRead) { n.isRead = true; unreadTotal.value = Math.max(0, unreadTotal.value - 1); }
    shared.handleNotificationClick(n);
    emit('close');
};

// --- Présentation
const iconOf = (type: NotificationType) => {
    if (type === 'MESSAGE') return 'bi bi-chat';
    if (type === 'MENTION' || type === 'SUPPORT_TICKET_MENTION') return 'bi bi-at';
    if (type === 'CALL' || type === 'MISSED_CALL') return 'bi bi-telephone';
    if (type === 'MISSED_MEET') return 'bi bi-camera-video';
    if (type === 'TASK_ASSIGNED') return 'bi bi-check2-square';
    if (type.startsWith('EVENT_') || type.startsWith('CALENDAR_')) return 'bi bi-calendar-event';
    if (type === 'INVITATION' || type === 'WORKSPACE_ADDED') return 'bi bi-envelope-open';
    if (type.startsWith('SUPPORT_')) return 'bi bi-life-preserver';
    if (type.startsWith('AI_')) return 'bi bi-robot';
    return 'bi bi-bell';
};

const senderName = (n: AppNotification): string | undefined =>
    n.sender?.displayName || n.sender?.username || n.metadata?.senderName || undefined;

const avatarOf = (n: AppNotification): string | undefined => {
    const real = n.metadata?.senderAvatar as string | undefined;
    if (real) return real;
    const name = senderName(n);
    return name ? defaultAvatar(name) : undefined;
};

const subline = (n: AppNotification) => {
    const who = senderName(n);
    return who && !n.body?.includes(who) ? `${who} · ${n.body}` : n.body;
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const groups = computed(() => {
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    const out: { key: string; label: string; items: AppNotification[] }[] = [];
    for (const n of rows.value) {
        const d = new Date(n.createdAt);
        const key = dayKey(d);
        let group = out[out.length - 1];
        if (!group || group.key !== key) {
            const label = key === dayKey(today) ? 'Aujourd\'hui'
                : key === dayKey(yesterday) ? 'Hier'
                : d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
            group = { key, label, items: [] };
            out.push(group);
        }
        group.items.push(n);
    }
    return out;
});

const countLine = computed(() => {
    if (loading.value) return 'Chargement…';
    if (error.value) return '';
    const n = total.value;
    const what = n <= 1 ? `${n} notification` : `${n.toLocaleString('fr-FR')} notifications`;
    return unreadTotal.value > 0 ? `${what} · ${unreadTotal.value.toLocaleString('fr-FR')} non lue${unreadTotal.value > 1 ? 's' : ''} au total` : what;
});

const emptyLine = computed(() => {
    if (unreadOnly.value) return 'Rien de non lu ici, vous êtes à jour.';
    if (category.value === 'all') return 'Aucune notification pour l\'instant. Messages, mentions, invitations et appels manqués s\'afficheront ici.';
    return `Aucune notification dans « ${currentCategory.value.label} ».`;
});

</script>

<style scoped>

.settings-panel {
    background: var(--bg2);
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    overflow: hidden;
}

.back-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: .875rem;
    font-weight: 600;
    color: var(--text2);
    background: none;
    border: none;
    padding: 4px 0;
    cursor: pointer;
    transition: color .15s ease;
}
.back-link:hover { color: var(--text); }
.back-link:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 4px; }

/* --- Filtres (même contrôle segmenté que les réglages) --- */
.segmented {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: .85rem;
    background: var(--bg);
    border: 1px solid var(--border-color);
    max-width: 100%;
}
/* Sur téléphone, les catégories défilent sur une ligne au lieu de s'empiler en bloc. */
@media (max-width: 639px) {
    .segmented { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
}
.segment {
    padding: 6px 12px;
    border-radius: .6rem;
    background: transparent;
    border: none;
    color: var(--text2);
    font-size: .875rem;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color .15s ease, color .15s ease;
}
.segment:hover:not(.active) { color: var(--text); }
.segment:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.segment.active {
    background: var(--bg2);
    color: var(--text);
    box-shadow: inset 0 0 0 1px var(--primary);
}

.unread-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid var(--border-color);
    background: var(--bg);
    color: var(--text2);
    font-size: .875rem;
    font-weight: 600;
    cursor: pointer;
    transition: border-color .15s ease, color .15s ease;
}
.unread-chip:hover { color: var(--text); }
.unread-chip:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.unread-chip.active { border-color: var(--primary); color: var(--text); }
.unread-chip:not(.active) .unread-dot { background: var(--text2); opacity: .5; }

.unread-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--primary);
    flex: none;
}

/* --- Lignes --- */
.notif-row {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-right: 8px;
}
.notif-row + .notif-row { border-top: 1px solid var(--border-color); }
.notif-row.is-skeleton { gap: 14px; padding: 14px 20px 14px 16px; }

.row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 8px 12px 16px;
    background: none;
    border: none;
    color: inherit;
    font: inherit;
    text-align: left;
}
.row-main.clickable { cursor: pointer; }
.row-main.clickable:hover .time { color: var(--text); }
.row-main.clickable:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; border-radius: .75rem; }
.notif-row:has(.row-main.clickable:hover) { background: color-mix(in srgb, var(--text) 4%, transparent); }

.media {
    flex: none;
    width: 40px;
    height: 40px;
    border-radius: 999px;
    object-fit: cover;
}
.media-icon {
    display: grid;
    place-items: center;
    background: var(--bg);
    color: var(--text2);
    font-size: 1.05rem;
}

.time {
    flex: none;
    font-size: .8125rem;
    color: var(--text2);
    font-variant-numeric: tabular-nums;
    transition: color .15s ease;
}

.mark-btn {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: none;
    border: none;
}
button.mark-btn { cursor: pointer; transition: background-color .15s ease, transform .1s ease; }
button.mark-btn:hover { background: color-mix(in srgb, var(--primary) 14%, transparent); }
button.mark-btn:active { transform: scale(.9); }
button.mark-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }

.skeleton { display: inline-block; background: color-mix(in srgb, var(--text) 9%, transparent); }
.media.skeleton { width: 40px; height: 40px; }

/* --- États --- */
.state-box {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    border-radius: 1rem;
    border: 1px dashed var(--border-color);
    font-size: .875rem;
    color: var(--text);
}
.text-action {
    background: none;
    border: none;
    color: var(--primary);
    font-weight: 600;
    cursor: pointer;
}
.text-action:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; border-radius: 4px; }

.mini-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid var(--border-color);
    background: var(--bg);
    color: var(--text);
    font-size: .875rem;
    font-weight: 600;
    cursor: pointer;
    transition: border-color .15s ease, color .15s ease, transform .1s ease;
}
.mini-btn:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
.mini-btn:active:not(:disabled) { transform: scale(.95); }
.mini-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.mini-btn:disabled { opacity: .6; cursor: wait; }

:global(html.motion-off) .segment,
:global(html.motion-off) .mini-btn,
:global(html.motion-off) .mark-btn,
:global(html.motion-off) .time {
    transition: none;
}

</style>
