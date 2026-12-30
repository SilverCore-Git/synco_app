<template>

    <div data-br-toasts class="fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-80 flex-col sm:top-auto sm:bottom-[calc(1rem+var(--br-dock-h,0px)+var(--br-lift,0px))] sm:left-auto sm:right-4 sm:translate-x-0 sm:w-(--br-width) sm:max-w-[calc(100vw-2rem)] sm:transition-[bottom] sm:duration-300 sm:ease-out sm:flex-col-reverse z-1000 flex gap-2 pointer-events-none">

        <TransitionGroup name="list">

            <div 
                v-for="notif in sortedNotifications" 
                :key="notif.type + '-' + notif.id"
                class="
                    pointer-events-auto flex items-start 
                    gap-3 p-4 rounded-xl border shadow-lg w-full
                    backdrop-blur-md transition-all duration-300
                "
                :class="getStyles(notif.type, notif.toastType)"
            >

                <div class="flex items-center gap-3 w-full">

                    <template v-if="notif.type == 'toast'">

                        <i :class="['bi text-lg', getIcon(notif.toastType!)]" />
                        
                        <div class="text-sm font-medium flex-1 min-w-0 pr-5">
                            {{ notif.message }}
                            <CryptoErrorFooter :help-url="notif.helpUrl" :details="notif.details" />
                        </div>

                    </template>

                    <template v-else-if="notif.type == 'notif:msg'">

                        <RouterLink
                            :to="`/${(notif.msg as any)?.orgId || openedOrg?.id}/${(notif.msg as any)?.spaceId || getSpaceIdByThreadId(notif.msg!.threadId)}/${notif.msg?.threadId}?type=text&select=${notif.msg?.id}`"
                            class="flex items-center gap-3"
                        >
                            
                            <div class="relative shrink-0">
                                <img
                                    :src="(notif.msg as any)?.isWebhook ? ((notif.msg as any)?.webhookAvatar || defaultAvatar((notif.msg as any)?.webhookName || 'Webhook', '#7c3aed')) : ((notif.msg as any)?.sender?.avatarUrl || defaultAvatar($p((notif.msg as any)?.sender?.name)))"
                                    class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                />
                            </div>

                            <!-- Jamais le contenu du message ici (en clair ou chiffré
                                 E2EE) : uniquement qui a écrit, et dans quel salon. -->
                            <div class="flex-1 overflow-hidden" v-if="notif.msg">
                                <h4 class="text-(--text) text-sm font-bold truncate flex items-center gap-1">
                                    {{ (notif.msg as any)?.isWebhook ? ((notif.msg as any)?.webhookName || 'Webhook') : $p((notif.msg as any)?.sender?.name) }}
                                    <span v-if="(notif.msg as any).webhookId" class="bg-(--primary)/20 text-(--primary) text-[10px] px-1.5 py-0.5 rounded uppercase tracking-wider font-bold">APP</span>
                                </h4>
                                <p class="text-(--text2) text-sm truncate">
                                    dans {{ (notif.msg as any)?.threadName || 'un salon' }}
                                </p>
                            </div>

                        </RouterLink>

                    </template>

                    <template v-else-if="notif.type == 'notif:dmmsg'">

                        <RouterLink
                            :to="dmRouteForUser(notif.dmmsg?.senderId)"
                            class="flex items-center gap-3"
                        >
                            
                            <div class="relative shrink-0">
                                <img 
                                    :src="notif.dmmsg?.sender?.avatarUrl  || defaultAvatar($p(notif.dmmsg?.sender?.name))"
                                    class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                />
                            </div>

                            <!-- Jamais le contenu du message ici (en clair ou chiffré
                                 E2EE) : uniquement qui a écrit. -->
                            <div class="flex-1 overflow-hidden" v-if="notif.dmmsg">
                                <h4 class="text-(--text) text-sm font-bold truncate">
                                    {{ $p(notif.dmmsg?.sender?.name) }}
                                </h4>
                                <p class="text-(--text2) text-sm truncate">
                                    Nouveau message privé
                                </p>
                            </div>

                        </RouterLink>

                    </template>

                    <template v-else-if="notif.type == 'notif:call'">

                        <div class="flex flex-col w-full">

                            <div class="flex items-center gap-3">

                                <div class="relative">
                                    <img
                                        :src="notif.call?.user?.avatarUrl || defaultAvatar($p(notif.call?.user?.name))"
                                        class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                    />
                                </div>

                                <div class="flex-1 overflow-hidden">
                                    <p class="text-xs font-bold text-primary uppercase tracking-wider mb-1">Appel entrant</p>
                                    <h4 class=" font-semibold truncate">{{ $p(notif.call?.user?.name) || 'Utilisateur inconnu' }}</h4>
                                </div>

                            </div>

                            <div class="flex gap-3 mt-5 w-full">

                                <button 
                                    @click="rejectCall()"
                                    class="danger w-full gap-3"
                                >
                                    <i class="bi bi-x-lg" />
                                    Refuser
                                </button>
                                
                                <button 
                                    @click="router.push({ name: 'OrgThreadChat', params: { userId: notif.call?.id } }), acceptCall()"
                                    class="primary w-full gap-3"
                                >
                                    <i class="bi bi-telephone-fill animate-bounce" />
                                    Répondre
                                </button>

                            </div>

                        </div>

                    </template>

                    <template v-else-if="notif.type == 'notif:privateMeet'">

                        <div class="flex flex-col w-full">

                            <div class="flex items-center gap-3">

                                <div class="relative">
                                    <img
                                        :src="notif.privateMeet?.user?.avatarUrl || defaultAvatar($p(notif.privateMeet?.user?.name))"
                                        class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                    />
                                </div>

                                <div class="flex-1 overflow-hidden">
                                    <p class="text-xs font-bold text-primary uppercase tracking-wider mb-1">Discussion privée</p>
                                    <h4 class=" font-semibold truncate">{{ $p(notif.privateMeet?.user?.name) || 'Utilisateur inconnu' }}</h4>
                                </div>

                            </div>

                            <div class="flex gap-3 mt-5 w-full">

                                <button
                                    @click="remove(notif.id), notif.privateMeet && declineIncomingMeet(notif.privateMeet)"
                                    class="danger w-full gap-3"
                                >
                                    <i class="bi bi-x-lg" />
                                    Refuser
                                </button>

                                <button
                                    @click="remove(notif.id), notif.privateMeet && acceptIncomingMeet(notif.privateMeet)"
                                    class="primary w-full gap-3"
                                >
                                    <i class="bi bi-telephone-fill animate-bounce" />
                                    Répondre
                                </button>

                            </div>

                        </div>

                    </template>

                    <template v-else-if="notif.type == 'notif:privateMeetMsg'">

                        <RouterLink
                            :to="`/${openedOrg?.id}/chat/privateMeet/${notif.privateMeetMsg?.id}`"
                            class="flex items-center gap-3"
                            @click="remove(notif.id)"
                        >

                            <div class="relative shrink-0">
                                <img
                                    :src="notif.privateMeetMsg?.user?.avatarUrl || defaultAvatar($p(notif.privateMeetMsg?.user?.name))"
                                    class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                />
                            </div>

                            <div class="flex-1 overflow-hidden">
                                <h4 class="text-(--text) text-sm font-bold truncate">
                                    {{ $p(notif.privateMeetMsg?.user?.name) }}
                                </h4>
                                <p class="text-(--text2) text-sm truncate">
                                    Nouveau message (session éphémère)
                                </p>
                            </div>

                        </RouterLink>

                    </template>

                    <template v-else-if="notif.type == 'notif:agent'">

                        <!-- Bulle de l'agent (PC80) : un clic ouvre le dock sur la conversation. Annoncée
                             poliment, sans voler le focus. Jamais le contenu de la conversation. -->
                        <button
                            type="button"
                            class="agent-nudge flex items-center gap-3 w-full text-left pr-6"
                            aria-live="polite"
                            @click="openAgentNudge(notif)"
                        >
                            <span class="relative shrink-0 w-11 h-11 rounded-full bg-(--primary)/15 text-(--primary) flex items-center justify-center text-xl">
                                <i class="bi bi-robot" />
                                <span class="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-amber-500 text-black flex items-center justify-center border-2 border-(--bg2)">
                                    <i class="bi text-[9px]" :class="notif.agent?.label.startsWith('Une question') ? 'bi-question-lg' : 'bi-diagram-3-fill'" />
                                </span>
                            </span>
                            <span class="flex-1 min-w-0">
                                <span class="block text-(--text) text-sm font-bold truncate">{{ notif.agent?.title }}</span>
                                <span class="block text-amber-500 text-sm font-medium truncate">{{ notif.agent?.label }}</span>
                            </span>
                            <span class="shrink-0 text-xs font-bold text-(--primary)">Ouvrir</span>
                        </button>

                    </template>

                    <template v-else-if="notif.type == 'notif:missedCall'">

                        <RouterLink
                            :to="`/${openedOrg?.id}/chat/${notif.missedCall?.id}`"
                            class="flex items-center gap-3"
                            @click="remove(notif.id)"
                        >

                            <div class="relative shrink-0">
                                <img
                                    :src="notif.missedCall?.user?.avatarUrl || defaultAvatar($p(notif.missedCall?.user?.name), '#ef4444')"
                                    class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                />
                                <span class="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-red-500 flex items-center justify-center border-2 border-(--bg2)">
                                    <i class="bi bi-telephone-x-fill text-white text-[9px]" />
                                </span>
                            </div>

                            <div class="flex-1 overflow-hidden">
                                <h4 class="text-(--text) text-sm font-bold truncate">
                                    {{ $p(notif.missedCall?.user?.name) }}
                                </h4>
                                <p class="text-red-400 text-sm truncate">
                                    Appel manqué
                                </p>
                            </div>

                        </RouterLink>

                    </template>

                    <template v-else-if="notif.type == 'notif:missedMeet'">

                        <RouterLink
                            :to="`/${openedOrg?.id}/chat/${notif.missedMeet?.id}`"
                            class="flex items-center gap-3"
                            @click="remove(notif.id)"
                        >

                            <div class="relative shrink-0">
                                <img
                                    :src="notif.missedMeet?.user?.avatarUrl || defaultAvatar($p(notif.missedMeet?.user?.name), '#ef4444')"
                                    class="w-11 h-11 rounded-full object-cover border border-(--text)/5"
                                />
                                <span class="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-red-500 flex items-center justify-center border-2 border-(--bg2)">
                                    <i class="bi bi-shield-x text-white text-[9px]" />
                                </span>
                            </div>

                            <div class="flex-1 overflow-hidden">
                                <h4 class="text-(--text) text-sm font-bold truncate">
                                    {{ $p(notif.missedMeet?.user?.name) }}
                                </h4>
                                <p class="text-red-400 text-sm truncate">
                                    Session éphémère manquée
                                </p>
                            </div>

                        </RouterLink>

                    </template>

                </div>

                <!-- Pas de croix générique pour un appel entrant : "Refuser" est le
                     seul moyen de le clore proprement (raccroche le MediaConnection
                     et arrête la sonnerie) — une simple fermeture de la carte
                     laissait l'appel sonner indéfiniment en arrière-plan, sans
                     aucun moyen de le reprendre en main ensuite. -->
                <button
                    v-if="notif.type !== 'notif:call'"
                    @click="remove(notif.id)"
                    class="opacity-40 hover:opacity-100 transition-opacity absolute top-4 right-4"
                >
                    <i class="bi bi-x-lg text-xs" />
                </button>
                
            </div>

        </TransitionGroup>

    </div>

</template>

<script setup lang="ts">

import CryptoErrorFooter from '@/components/common/CryptoErrorFooter.vue';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import getSpaceIdByThreadId from '@/assets/utils/getSpaceWithThreadId';
import { openedOrg, user } from '@/assets/var';
import useNotifications, { type Notification, type NotificationType } from '@/composables/useNotifications';
import { useAgentDock } from '@/composables/useAgentDock';
import useSecurePeer from '@/composables/useSecurePeer';
import usePrivateMeet from '@/composables/usePrivatMeet';
import { computed, onMounted, watch } from 'vue';
import { useRouter } from 'vue-router';
import { SoundService } from '@/services/SoundService';
import { isTauriPlatform } from '@/assets/keycloak';
import useSettingsItem from '@/composables/useSettingsItem';
import {
    isPermissionGranted as isNativeNotifPermissionGranted,
    requestPermission as requestNativeNotifPermission
} from '@tauri-apps/plugin-notification';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { dmRouteForUser } from '@/assets/utils/dmRoute';


const { notifications, initListener, remove } = useNotifications();
const router = useRouter();
const agentDock = useAgentDock();

// Clic sur la bulle de l'agent : le dock s'ouvre sur cette conversation (geste de l'utilisateur, PC80).
const openAgentNudge = (notif: Notification) => {
    if (!notif.agent || !openedOrg.value) return;
    agentDock.openSession(openedOrg.value.id, notif.agent.sessionId, notif.agent.title);
    remove(notif.id);
};
const { acceptCall, rejectCall } = useSecurePeer();
const { acceptIncomingMeet, declineIncomingMeet } = usePrivateMeet();
const { Item: privacyMode } = useSettingsItem('privacyMode', false);


const sortedNotifications = computed(() => {
    
    return notifications.value
    .sort((a, b) => {

        const dateA = new Date(a.createdAt);
        const dateB = new Date(b.createdAt);
        return dateB.getTime() - dateA.getTime();

    });

});

const getIcon = (type: string) => {
    switch (type) {
        case 'success': return 'bi-check-circle-fill text-green-400';
        case 'error': return 'bi-exclamation-octagon-fill text-red-400';
        case 'warning': return 'bi-exclamation-triangle-fill text-yellow-400';
        default: return 'bi-info-circle-fill text-blue-400';
    }
};

const getStyles = (type: NotificationType, toastType?: string) => {

    switch (type) 
    {

        case 'toast': switch (toastType) 
        {
            case 'success': return 'bg-green-500/10 border-green-500/20 text-green-200';
            case 'error': return 'bg-red-500/10 border-red-500/20 text-red-200';
            case 'warning': return 'bg-yellow-500/10 border-yellow-500/20 text-yellow-200';
            default: return 'bg-blue-500/10 border-blue-500/20 text-blue-200';
        };

        case 'notif:msg': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:dmmsg': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:call': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:privateMeet': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:privateMeetMsg': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:missedCall': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';
        case 'notif:agent': return 'bg-(--bg2)/90 border border-amber-500/40 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-amber-500/70 transition-colors';
        case 'notif:missedMeet': return 'bg-(--bg2)/80 border border-(--text)/10 rounded-2xl shadow-2xl p-4 backdrop-blur-xl cursor-pointer hover:border-primary/30 transition-colors';

    }

};


// Message direct : son « mention » (trois bulles), plus marqué que le simple message de salon.
// Paramètres › Notifications › Son : le même réglage coupe le son des push et celui-ci.
const notificationSoundEnabled = (): boolean => {
    let prefs = user.value?.notificationPreferences;
    if (typeof prefs === 'string') {
        try { prefs = JSON.parse(prefs); } catch { prefs = null; }
    }
    return prefs?.sound !== false;
};

const playNotificationSound = (type: NotificationType) => {
    if (!notificationSoundEnabled()) return;
    SoundService.play(type === 'notif:dmmsg' ? 'mention' : 'notification');
};

const formatName = (name?: string | null): string => {
    if (!name) return 'Quelqu\'un';
    return privacyMode.value ? name.charAt(0).toUpperCase() : name;
};

let nativeNotificationsGranted = false;

const ensureNativeNotificationPermission = async (): Promise<void> => {
    if (!isTauriPlatform()) return;
    try {
        nativeNotificationsGranted = await isNativeNotifPermissionGranted();
        if (!nativeNotificationsGranted) {
            const permission = await requestNativeNotifPermission();
            nativeNotificationsGranted = permission === 'granted';
        }
    } catch (e) {
        console.error('[Notifications] Failed to request native notification permission', e);
    }
};

// Regroupe les notifications natives par conversation/appelant : posté avec le
// même `id`, le plugin remplace le toast existant au lieu d'en empiler un nouveau.
// 32 bits signés, comme attendu par le plugin.
const hashToInt32 = (str: string): number => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) | 0;
    }
    return hash;
};

interface NativeNotifContext {
    key: string;
    title: string;
    singleBody: string;
    pluralBody: (count: number) => string;
}

const pendingNativeNotifCounts = new Map<number, number>();
const pendingNativeNotifTimers = new Map<number, ReturnType<typeof setTimeout>>();
// Laisse le temps à une rafale de messages rapprochés de s'accumuler avant
// d'afficher/mettre à jour le toast, au lieu d'en poster un par message.
const NATIVE_NOTIF_DEBOUNCE_MS = 1200;

// Mis à jour par onFocusChanged plutôt qu'interrogé à la volée : évite une
// requête isFocused() ponctuelle qui peut renvoyer un état obsolète au
// moment précis où un message arrive.
let isWindowFocused = true;

const getNativeNotificationContext = (notif: Notification): NativeNotifContext | null => {
    switch (notif.type) {
        case 'notif:msg': {
            const msg = notif.msg as any;
            const name = msg?.isWebhook ? (msg?.webhookName || 'Webhook') : formatName(msg?.sender?.name);
            const body = msg?.embeds?.length > 0 ? msg.embeds[0].title : msg?.content;
            return {
                key: `msg:${msg?.threadId}`,
                title: name,
                singleBody: body || 'Nouveau message',
                pluralBody: (count) => `${count} nouveaux messages`
            };
        }
        case 'notif:dmmsg': {
            const name = formatName(notif.dmmsg?.sender?.name);
            return {
                key: `dm:${notif.dmmsg?.senderId}`,
                title: name,
                singleBody: notif.dmmsg?.content || 'Nouveau message',
                pluralBody: (count) => `${count} nouveaux messages`
            };
        }
        case 'notif:call': {
            const name = formatName(notif.call?.user?.name);
            return {
                key: `call:${notif.call?.id}`,
                title: 'Appel entrant',
                singleBody: name,
                pluralBody: (count) => `${count} appels de ${name}`
            };
        }
        case 'notif:privateMeet': {
            const name = formatName(notif.privateMeet?.user?.name);
            return {
                key: `privateMeet:${notif.privateMeet?.id}`,
                title: 'Discussion privée',
                singleBody: name,
                pluralBody: (count) => `${count} demandes de ${name}`
            };
        }
        case 'notif:privateMeetMsg': {
            const name = formatName(notif.privateMeetMsg?.user?.name);
            return {
                key: `privateMeetMsg:${notif.privateMeetMsg?.id}`,
                title: 'Session éphémère',
                singleBody: `${name} vous a écrit`,
                pluralBody: (count) => `${count} nouveaux messages de ${name}`
            };
        }
        case 'notif:missedCall': {
            const name = formatName(notif.missedCall?.user?.name);
            return {
                key: `missedCall:${notif.missedCall?.id}`,
                title: 'Appel manqué',
                singleBody: name,
                pluralBody: (count) => `${count} appels manqués de ${name}`
            };
        }
        case 'notif:missedMeet': {
            const name = formatName(notif.missedMeet?.user?.name);
            return {
                key: `missedMeet:${notif.missedMeet?.id}`,
                title: 'Session éphémère manquée',
                singleBody: name,
                pluralBody: (count) => `${count} invitations manquées de ${name}`
            };
        }
        default:
            return null;
    }
};

const showNativeNotification = (notif: Notification) => {
    if (!isTauriPlatform() || !nativeNotificationsGranted) return;

    // L'utilisateur est déjà dans l'app : le popup in-app + le son suffisent.
    if (isWindowFocused) return;

    const ctx = getNativeNotificationContext(notif);
    if (!ctx) return;

    const id = hashToInt32(ctx.key);
    const count = (pendingNativeNotifCounts.get(id) || 0) + 1;
    pendingNativeNotifCounts.set(id, count);

    // Une rafale de messages ne doit produire qu'une notification (mise à
    // jour), pas une par message : on repousse l'envoi tant que d'autres
    // messages du même contexte continuent d'arriver.
    const existingTimer = pendingNativeNotifTimers.get(id);
    if (existingTimer) clearTimeout(existingTimer);

    pendingNativeNotifTimers.set(id, setTimeout(() => {
        pendingNativeNotifTimers.delete(id);
        const finalCount = pendingNativeNotifCounts.get(id) || count;
        // Commande de l'app et non sendNotification() du plugin : sur Linux, GNOME effaçait ses notifications (lib.rs).
        void invoke('show_notification', {
            key: id,
            title: ctx.title,
            body: finalCount > 1 ? ctx.pluralBody(finalCount) : ctx.singleBody
        }).catch((e) => console.error('[Notifications] Failed to show native notification', e));
    }, NATIVE_NOTIF_DEBOUNCE_MS));
};

// notif:call (appels DM) et notif:privateMeet (invitations éphémères) ont
// déjà leur propre sonnerie en boucle (callSound.wav, démarrée dans
// useSecurePeer.ts / usePrivatMeet.ts dès l'arrivée de l'appel/l'invitation)
// — jouer en plus le "ding" générique par-dessus n'a pas de sens pour un
// appel qui sonne en continu, contrairement à un simple message.
const RINGING_NOTIF_TYPES: NotificationType[] = ['notif:call', 'notif:privateMeet'];

watch(() => notifications.value.length, (newLength, oldLength) => {
    if (newLength > oldLength) {
        const latestNotif = notifications.value[notifications.value.length - 1];
        if (latestNotif && (latestNotif.type !== 'toast' || latestNotif.playSound)) {
            if (!RINGING_NOTIF_TYPES.includes(latestNotif.type)) {
                playNotificationSound(latestNotif.type);
            }
            showNativeNotification(latestNotif);
        }
    }
});

onMounted(async () => {
    await ensureNativeNotificationPermission();

    if (isTauriPlatform()) {
        try {
            const appWindow = getCurrentWindow();
            isWindowFocused = await appWindow.isFocused();

            await appWindow.onFocusChanged(({ payload: focused }: { payload: boolean }) => {
                isWindowFocused = focused;

                if (focused) {
                    // Une fois l'app reprise en main, on repart de zéro pour le regroupement.
                    pendingNativeNotifCounts.clear();
                    pendingNativeNotifTimers.forEach(t => clearTimeout(t));
                    pendingNativeNotifTimers.clear();
                }
            });
        } catch (e) {
            console.error('[Notifications] Failed to listen for window focus changes', e);
        }
    }

    await initListener();
})

</script>