<template>

    <div class="relative">

        <button
            ref="triggerRef"
            @click="toggle"
            class="relative p-1 hover:text-(--text) transition-colors"
            :class="panelOpen ? 'text-(--text)' : ''"
            :aria-label="hasUnseen ? 'Messages épinglés (nouveaux)' : 'Messages épinglés'"
            :aria-expanded="panelOpen"
            v-tooltip="'Messages épinglés'"
        >
            <i class="bi text-xl" :class="panelOpen ? 'bi-pin-angle-fill' : 'bi-pin-angle'" />
            <span
                v-if="hasUnseen"
                class="absolute top-0.5 right-0 w-2.5 h-2.5 rounded-full bg-red-500 border-2 border-(--bg2)"
            />
        </button>

        <Teleport to="body">
            <transition
                enter-active-class="transition duration-100 ease-out"
                enter-from-class="transform scale-95 opacity-0"
                enter-to-class="transform scale-100 opacity-100"
                leave-active-class="transition duration-75 ease-in"
                leave-from-class="transform scale-100 opacity-100"
                leave-to-class="transform scale-95 opacity-0"
            >
                <section
                    v-if="panelOpen"
                    ref="panelRef"
                    role="dialog"
                    aria-label="Messages épinglés"
                    class="
                        fixed flex flex-col max-h-[70vh] rounded-xl border border-(--border-color)
                        bg-(--bg) shadow-xl ring-1 ring-(--text)/5 origin-top-right
                    "
                    :style="panelStyle"
                >

                    <header class="shrink-0 flex items-center gap-2 px-4 h-12 border-b border-(--border-color)">
                        <i class="bi bi-pin-angle-fill text-(--text2)" />
                        <h2 class="font-bold text-(--text) text-sm">Messages épinglés</h2>
                        <span v-if="pinnedMessages.length" class="text-xs text-(--text2)">{{ pinnedMessages.length }}</span>
                        <button
                            @click="closePanel"
                            class="ml-auto p-1 rounded-lg text-(--text2) hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                            aria-label="Fermer"
                        >
                            <i class="bi bi-x-lg" />
                        </button>
                    </header>

                    <div class="flex-1 overflow-y-auto overscroll-contain custom-scrollbar p-1.5">

                        <template v-if="panelLoading && !pinnedMessages.length">
                            <div v-for="n in 3" :key="n" class="px-3 py-3 animate-pulse flex gap-3">
                                <div class="bg-(--text)/5 rounded-full w-8 h-8 shrink-0" />
                                <div class="flex-1 space-y-2">
                                    <div class="bg-(--text)/5 w-24 h-3 rounded-full" />
                                    <div class="bg-(--text)/5 w-3/4 h-4 rounded-lg" />
                                </div>
                            </div>
                        </template>

                        <p v-else-if="panelError" class="px-4 py-8 text-sm text-red-400 text-center">
                            {{ panelError }}
                        </p>

                        <div v-else-if="!pinnedMessages.length" class="px-6 py-10 flex flex-col items-center text-center gap-3">
                            <div class="w-14 h-14 rounded-full bg-(--text)/5 flex items-center justify-center">
                                <i class="bi bi-pin-angle text-2xl text-(--text2)" />
                            </div>
                            <p class="text-sm text-(--text) font-semibold">Aucun message épinglé</p>
                            <p class="text-xs text-(--text2) leading-relaxed max-w-64">
                                {{ canPin
                                    ? 'Survolez un message et cliquez sur l’épingle pour le retrouver ici.'
                                    : 'Les messages importants épinglés dans cette conversation apparaîtront ici.' }}
                            </p>
                        </div>

                        <article
                            v-for="msg in pinnedMessages"
                            v-else
                            :key="msg.id"
                            class="group relative flex gap-3 px-3 py-2.5 rounded-lg hover:bg-(--text)/5 transition-colors cursor-pointer"
                            tabindex="0"
                            @click="jumpTo(msg.id)"
                            @keydown.enter.prevent="jumpTo(msg.id)"
                        >
                            <img
                                :src="avatarOf(msg)"
                                :alt="$p(authorOf(msg))"
                                @error="(e: any) => e.target.src = defaultAvatar(authorOf(msg))"
                                class="w-8 h-8 rounded-full object-cover shrink-0"
                            />

                            <div class="min-w-0 flex-1">
                                <div class="flex items-baseline gap-2 pr-14">
                                    <span class="text-sm font-bold text-(--text) truncate">{{ $p(authorOf(msg)) }}</span>
                                    <span class="text-[11px] text-(--text2) shrink-0">{{ formatDate(msg.createdAt) }}</span>
                                </div>

                                <p
                                    v-if="textOf(msg)"
                                    class="text-sm text-(--text) whitespace-pre-line break-words line-clamp-3 mt-0.5"
                                >{{ textOf(msg) }}</p>

                                <p v-if="msg.files?.length" class="mt-1 text-xs text-(--text2) flex items-center gap-1.5 min-w-0">
                                    <i class="bi bi-paperclip shrink-0" />
                                    <span class="truncate">{{ filesLabel(msg) }}</span>
                                </p>

                                <p v-if="pinnerName(msg)" class="mt-1 text-[11px] text-(--text2)">
                                    Épinglé par {{ $p(pinnerName(msg)) }}
                                </p>
                            </div>

                            <div class="absolute top-2 right-2 flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                                <button
                                    @click.stop="jumpTo(msg.id)"
                                    class="p-1.5 rounded-lg text-(--text2) hover:text-(--text) hover:bg-(--text)/10 transition-colors"
                                    v-tooltip="'Aller au message'"
                                    aria-label="Aller au message"
                                >
                                    <i class="bi bi-arrow-right-short text-base" />
                                </button>
                                <button
                                    v-if="canPin"
                                    @click.stop="unpin(msg.id)"
                                    :disabled="busyId === msg.id"
                                    class="p-1.5 rounded-lg text-(--text2) hover:text-red-400 hover:bg-red-500/10 transition-colors disabled:opacity-50"
                                    v-tooltip="'Désépingler'"
                                    aria-label="Désépingler"
                                >
                                    <i class="bi bi-x-lg text-xs" />
                                </button>
                            </div>
                        </article>

                    </div>

                </section>
            </transition>
        </Teleport>

    </div>

</template>

<script setup lang="ts">

// Bouton « Messages épinglés » de l'en-tête d'une conversation (salon texte
// ou DM) et son panneau. Tout l'état vient de usePinnedMessages : la vue de
// la conversation s'y est enregistrée (déchiffrement, saut au message).

import { computed, onUnmounted, ref, watch } from 'vue';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { usePinnedMessages } from '@/composables/usePinnedMessages';
import { extractForwardedPayload } from '@/composables/useForwardedContent';
import { isLittleScreen, openedOrg, user } from '@/assets/var';
import { useToast } from '@/composables/useToast';

const {
    host, hasUnseen, canPin, panelOpen, panelLoading, panelError, pinnedMessages,
    openPanel, closePanel, togglePin, jumpTo,
} = usePinnedMessages();

const toast = useToast();

const triggerRef = ref<HTMLElement | null>(null);
const panelRef = ref<HTMLElement | null>(null);
const busyId = ref<string | null>(null);

const toggle = () => panelOpen.value ? closePanel() : openPanel();

// Ancré sous le bouton, aligné sur son bord droit ; sur petit écran, toute
// la largeur moins les marges.
const anchor = ref({ top: 0, right: 0 });
const measure = () => {
    const r = triggerRef.value?.getBoundingClientRect();
    if (r) anchor.value = { top: r.bottom + 10, right: Math.max(12, window.innerWidth - r.right) };
};
const panelStyle = computed(() => isLittleScreen.value
    ? { top: `${anchor.value.top}px`, left: '12px', right: '12px', zIndex: 1000 }
    : { top: `${anchor.value.top}px`, right: `${anchor.value.right}px`, width: '26rem', zIndex: 1000 });

const onPointerDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (panelRef.value?.contains(t) || triggerRef.value?.contains(t)) return;
    closePanel();
};
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePanel(); };

const detach = () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', measure);
};

watch(panelOpen, (open) => {
    detach();
    if (!open) return;
    measure();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', measure);
});

onUnmounted(() => {
    detach();
    closePanel();
});

// ── Rendu d'une épingle ─────────────────────────────────────────────────

const memberUser = (id?: string | null) =>
    id ? openedOrg.value?.members?.find((m: any) => m.userId === id || m.user?.id === id)?.user : undefined;

const authorOf = (msg: any): string => {
    if (msg.isWebhook) return msg.webhookName || 'Webhook';
    return msg.sender?.name || memberUser(msg.senderId)?.name || 'Anonyme';
};

const avatarOf = (msg: any): string => {
    if (msg.isWebhook) return msg.webhookAvatar || defaultAvatar(authorOf(msg), '#7c3aed');
    return msg.sender?.avatarUrl || memberUser(msg.senderId)?.avatarUrl || defaultAvatar(authorOf(msg));
};

const textOf = (msg: any): string => {
    if (msg.type === 'voice_invite') return `Invitation au salon vocal ${msg.voiceInviteThreadName || ''}`.trim();
    const forwarded = extractForwardedPayload(msg.content || '');
    return (forwarded ? forwarded.payload.text : msg.content) || '';
};

const filesLabel = (msg: any): string => {
    const files = msg.files ?? [];
    if (files.length === 1) return files[0].originalName || '1 pièce jointe';
    return `${files.length} pièces jointes`;
};

const pinnerName = (msg: any): string | null => {
    if (!msg.pinnedById) return null;
    if (msg.pinnedById === user.value?.id) return 'vous';
    return memberUser(msg.pinnedById)?.name ?? null;
};

const dateFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const formatDate = (d: string | Date) => dateFmt.format(new Date(d));

const unpin = async (messageId: string) => {
    if (!host.value) return;
    busyId.value = messageId;
    const error = await togglePin(host.value.kind, messageId, false);
    busyId.value = null;
    if (error) toast.show(error, 'error');
};

</script>
