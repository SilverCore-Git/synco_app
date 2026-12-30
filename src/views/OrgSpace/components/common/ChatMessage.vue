<template>

                <div
                    v-bind="$attrs"
                    :key="msg.id"
                    class="group relative px-4 flex flex-col justify-start items-start rounded-lg transition-colors w-full"
                    :class="[
                        isStacked ? 'mt-1' : 'mt-6',
                        (msg as any).isSending ? 'opacity-50' : '',
                        selectedMessage == msg.id ? ' border border-(--primary) border-dashed animate-pulse' : '',
                        user?.id == msg.replyMessage?.senderId || isTagMe
                            ? 'border-l-2 border-(--primary-dark) bg-(--primary-dark)/30 hover:bg-(--primary-dark)/50' 
                            : 'hover:bg-(--text)/5',
                        showReactionPicker ? 'z-100' : 'z-10',
                        showActionSheet ? 'bg-(--text)/10' : ''
                    ]"
                    @touchstart.passive="longPress.onTouchstart"
                    @touchmove.passive="longPress.onTouchmove"
                    @touchend="longPress.onTouchend"
                    @touchcancel="longPress.onTouchend"
                    @contextmenu="longPress.onContextmenu"
                    @mouseenter="hovered = true"
                    @mouseleave="hovered = false"
                >

                    <!-- Espacement entre messages : en marge (`mt-*`), jamais
                         en padding. Ce conteneur porte le fond coloré d'une
                         mention, d'une réponse ou du survol : un écart mis en
                         padding serait peint avec, et le bloc coloré traînerait
                         sous son propre texte. En marge il reste dehors — le
                         fond épouse le message, l'air le sépare des voisins.
                         `mt-1` entre messages empilés (même auteur à moins
                         d'une minute), `mt-6` entre deux blocs d'auteurs. -->

                    <div 
                        v-if="msg.replyToId && msg.replyMessage" 
                        @click="router.push({ query: { ...route.query, select: msg.replyMessage?.id } })"
                        class="group/reply reply-context flex items-center gap-2 mb-1 text-xs text-(--text2) relative pl-13 cursor-pointer"
                    >
                        
                        <div class="z-10 absolute left-4 top-2.5 w-7 h-13 border-l-2 border-t-2 border-(--text)/20 group-hover/reply:border-(--text)/40 rounded-tl-md" />

                        <img 
                            :src="msg.replyMessage?.sender?.avatarUrl || defaultAvatar($p(msg.replyMessage?.sender?.name))"
                            :alt="$p(msg.replyMessage?.sender?.name)"
                            @error="(e: any) => e.target.src = defaultAvatar($p(msg.replyMessage?.sender?.name))"
                            class="w-4 h-4 rounded-full opacity-80 shrink-0"
                        />
                        
                        <span class="font-semibold text-(--primary)/80 ">
                            @{{ $p(msg.replyMessage?.sender?.name) || 'Anonyme' }}
                        </span>

                        <!-- Citation encore chiffrée : déchiffrée en dernier (palier 3, cf. ChatView.vue). -->
                        <div v-if="msg.replyMessage.decrypting" class="flex items-center gap-1.5 opacity-60" title="Déchiffrement…">
                            <i class="bi bi-lock-fill text-[10px]" />
                            <div class="h-2.5 w-32 rounded-full bg-(--text)/10 animate-pulse" />
                        </div>
                        <div v-else class="max-w-md opacity-70 pointer-events-none text-[11px] truncate">
                            {{ messagePreview(msg.replyMessage?.content) }}
                        </div>
                        <i v-if="replyAgentMark" class="bi bi-stars shrink-0 text-[10px] text-(--primary)/70" :title="replyAgentMark.title" />

                    </div>

                    <!-- Transféré depuis un autre salon/DM : la ForwardedMessageCard
                         ci-dessus montre déjà l'auteur et le texte d'origine,
                         ce lien ne sert qu'à retrouver l'original lui-même. -->
                    <button
                        v-if="transferOrigin"
                        @click="navigateToTransferOrigin(router, transferOrigin)"
                        class="flex items-center gap-1.5 mb-1 text-[11px] text-(--text2) hover:text-(--primary) transition-colors"
                    >
                        <i class="bi bi-arrow-return-right" />
                        Message transféré — voir l'original
                    </button>

                    <!-- Montée seulement au survol : chaque bouton porte un
                         v-tooltip, et floating-vue monte un composant Popper
                         complet par tooltip dès le montage du bouton. 6 par
                         message × 40 messages coûtaient ~100 ms de gel à
                         l'ouverture d'une conversation (~50 ms à la fermeture). -->
                    <div 
                        v-if="!msg.decrypting && (hovered || showPlusDropdown)"
                        class="
                            absolute -top-5 right-3 sdropdown 
                            flex-raw items-start z-80
                            rounded-xl border border-(--text)/10
                            bg-(--bg) shadow-xl ring-1 ring-(--text)/5 focus:outline-none
                        "
                        :class="showPlusDropdown ? 'flex' : 'hidden group-hover:flex'"
                    >

                        <button
                            v-for="(btn, index) in dropdownBtns"
                            v-show="btn.show(msg)"
                            :key="'dropdownBtns-' + index"
                            v-tooltip="btn.tooltip" 
                            class="dropdown-item-annimate dropdown-item-style"
                            :class="btn.class"
                            @click="btn.func(msg, $event)"
                        >
                            <i :key="btn.icon" class="bi text-lg" :class="btn.icon" />
                        </button>

                        <!-- <button @click="showPlusDropdown = !showPlusDropdown" class="dropdown-item-annimate dropdown-item-style">
                            <i class="bi bi-three-dots text-lg" />
                        </button> -->

                        <div 
                            v-if="showPlusDropdown"
                            class="
                                flex flex-col items-start absolute top-full mt-2 right-0
                                rounded-xl border border-(--text)/10 sdropdown w-56 z-90
                                bg-(--bg) shadow-xl ring-1 ring-(--text)/5 focus:outline-none
                            "
                        >

                            <button 
                                v-if="msg.senderId == user?.id"
                                @click="openDeleteConfirm" 
                                class="dropdown-item-annimate dropdown-item-style  text-red-400! hover:bg-red-500/10!"
                            >
                                Supprimer le message
                            </button>
                        
                        </div>
                    
                    </div>

                    <div class="z-20 flex justify-start items-start gap-3 min-w-0 w-full">

                        <div v-if="msg.sender && !isStacked" class="relative shrink-0">
                            <img
                                :src="msg.sender?.avatarUrl || defaultAvatar($p(msg.sender?.name))"
                                :alt="$p(msg.sender?.name)"
                                @error="(e: any) => e.target.src = defaultAvatar($p(msg.sender?.name))"
                                @click.stop="(e) => msg.sender && openProfile(msg.sender, e)"
                                class="rounded-full w-9 h-9 object-cover cursor-pointer hover:ring-2 hover:ring-(--primary)/50 transition-all"
                            />
                            <span
                                v-if="senderStatus(msg.sender)"
                                class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-(--bg)"
                                :class="getColorByStatus(senderStatus(msg.sender)!)"
                            />
                        </div>
                        <div 
                            v-else-if="isStacked"
                            class="w-9 shrink-0 flex items-start justify-center opacity-0 group-hover:opacity-100 transition-opacity select-none"
                        >
                            <!-- Pas de `h-9` ici : cette gouttière ne fait que
                                 réserver la colonne de l'avatar (w-9) et
                                 montrer l'heure au survol. Lui fixer 36px de
                                 haut imposait cette hauteur à toute la ligne
                                 flex, alors qu'un message empilé d'une seule
                                 ligne en fait ~23 — d'où un vide sous le
                                 texte, bien visible dans le fond coloré d'une
                                 mention. La hauteur vient du contenu. -->
                            <span class="text-[10px] text-(--text2) font-medium text-center mt-1.5">{{ formatTimeOnly(msg.createdAt as any) }}</span>
                        </div>

                        <div class="min-w-0 flex-1">

                            <div v-if="!isStacked" class="flex items-baseline gap-2 mb-0.5">

                                <span 
                                    class="text-(--primary) font-bold text-xs tracking-tighter truncate cursor-pointer hover:underline"
                                    @click.stop="(e) => msg.sender && openProfile(msg.sender, e)"
                                >
                                    {{ $p(msg.sender?.name) || 'Anonyme' }}
                                </span>

                                <span class="text-(--text2) text-[10px] whitespace-nowrap">
                                    {{ formatTime(msg.createdAt as any) }}
                                </span>

                                <i
                                    v-if="msg.pinnedAt"
                                    class="bi bi-pin-angle-fill text-[11px] text-(--text2)"
                                    v-tooltip="'Message épinglé'"
                                    aria-label="Message épinglé"
                                />

                            </div>

                            <template v-if="msg.type !== 'voice_invite'">
                                <div v-if="isEditing" class="w-full" @keydown.esc.prevent="cancelEdit">
                                    <ThreadTextarea
                                        ref="editTextareaRef"
                                        :model-value="editContent"
                                        @update:model-value="editContent = $event"
                                        @send="saveEdit"
                                        class="w-full bg-(--bg) border border-(--primary)/60 rounded-lg px-2 outline-none focus-within:border-(--primary)"
                                    />
                                    <p class="text-[10px] text-(--text2) mt-1">
                                        échap pour annuler • entrée pour enregistrer
                                    </p>
                                </div>
                                <!-- Contenu encore chiffré (palier 2, cf. ChatView.vue) : jamais afficher msg.content ici. -->
                                <div v-else-if="msg.decrypting" class="py-1 space-y-1.5" title="Déchiffrement…">
                                    <div class="h-3.5 w-3/4 max-w-md rounded-lg bg-(--text)/5 animate-pulse" />
                                </div>
                                <div v-else class="text-(--text) text-sm leading-relaxed wrap-break-word">
                                    <CryptoErrorCard v-if="msg.cryptoError" :error="msg.cryptoError" class="mt-1" />
                                    <PollCard v-else-if="msg.type === 'poll'" :msg="msg" :question="msg.content" />
                                    <!-- Message vocal : son texte réservé (« 🎤 Message vocal ») laisse place au lecteur. -->
                                    <template v-else-if="!isVoiceNote">
                                        <ForwardedMessageCard v-if="forwarded" :payload="forwarded.payload" class="mb-1.5" />
                                        <MarkdownRender
                                            :content="forwarded ? forwarded.note : msg.content"
                                            @user-click="(u: User, e: MouseEvent) => openProfile(u, e)"
                                            @reference-click="onReferenceClick"
                                        />
                                        <LinkPreview :content="forwarded ? forwarded.note : msg.content" />
                                    </template>
                                    <span v-if="msg.edited" class="text-[10px] text-(--text2)"> (modifié)</span>
                                    <MessageAuthBadge v-if="!(msg as any).securityState" :state="(msg as any).authState" />
                                    <AgentMessageMark v-if="!(msg as any).securityState" :nonce="msg.nonce" :auth-state="(msg as any).authState" :sender-name="msg.sender?.name" />
                                    <!-- Reçu en clair : jamais rendu comme un message chiffré (audit FC7) -->
                                    <span
                                        v-if="(msg as any).securityState === 'plaintext'"
                                        class="ml-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-500"
                                        title="Ce message n'est pas chiffré de bout en bout : son contenu a pu être lu ou fourni par le serveur."
                                    >
                                        <i class="bi bi-unlock-fill" /> Non chiffré
                                    </span>
                                </div>
                                <div v-if="(msg as any).sendFailed" class="mt-1 flex items-center gap-2 text-[11px] text-red-400">
                                    <i class="bi bi-exclamation-circle-fill" />
                                    <span>Non envoyé</span>
                                    <button @click="emit('retry-send')" class="font-semibold hover:underline">Réessayer</button>
                                    <span class="text-(--text2)">·</span>
                                    <button @click="emit('discard-send')" class="text-(--text2) hover:underline">Supprimer</button>
                                </div>
                            </template>

                            <div v-else class="mt-1 flex items-center gap-3 p-3 rounded-lg border border-(--text)/10 bg-(--text)/3 max-w-sm">
                                <div class="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-(--primary)/15 text-(--primary)">
                                    <i class="bi bi-volume-up-fill text-lg" />
                                </div>
                                <div class="min-w-0 flex-1">
                                    <div class="text-xs text-(--text2)">Invitation à un salon vocal</div>
                                    <div class="text-sm font-semibold truncate">{{ msg.voiceInviteThreadName || 'Salon vocal' }}</div>
                                </div>
                                <button
                                    @click="joinVoiceInvite(msg)"
                                    class="px-3 py-1.5 rounded-lg bg-(--primary) text-white text-xs font-medium hover:opacity-90 shrink-0"
                                >
                                    Rejoindre
                                </button>
                            </div>

                            <!-- Message reactions -->
                            <MessageReactions
                                ref="reactionsRef"
                                :message-id="msg.id"
                                :reactions="formatDMReactions(msg.reactions)"
                                :is-dm="true"
                                :showReactionPicker="showReactionPicker"
                                @reaction-updated="(newReactions: any) => msg.reactions = newReactions"
                                @add-reaction="(payload) => handleAddReaction(payload)"
                                @reaction-picker-closed="showReactionPicker = false"
                                :pickerCoords="pickerCoords"
                                :alignRight="msg.senderId === user?.id"
                            />

                            <MessageAttachments v-if="msg.files && msg.files.length > 0" :files="msg.files" :voice="isVoiceNote" />

                        </div>

                    </div>

                </div>

        <ConfirmDelete
            :show="showDeleteConfirm"
            itemType="le message"
            :itemName="(forwarded ? forwarded.payload.text : msg.content).substring(0, 50)"
            @confirm="deleteMessage"
            @cancel="showDeleteConfirm = false"
        />

        <ShareToTargetModal
            :show="showForwardModal"
            :preview="{ icon: 'bi-send-fill', title: messagePreview(forwarded ? forwarded.payload.text : msg.content) }"
            :send="confirmForward"
            @close="showForwardModal = false"
        />

        <MessageActionSheet
            :show="showActionSheet"
            :actions="sheetActions"
            :preview-name="$p(msg.sender?.name) || 'Anonyme'"
            :preview-content="msg.content.substring(0, 120)"
            :quick-reactions="QUICK_REACTIONS"
            @close="showActionSheet = false"
            @react="reactFromSheet"
            @more-reactions="openPickerFromSheet"
        />


</template>

<script setup lang="ts">

// Le composant a 2 racines (la bulle de message + ConfirmDelete, tout en
// bas) : Vue ne peut pas reporter automatiquement les attrs "orphelins"
// (ex. l'`id="msg-..."` passé par ChatView.vue) sur un composant multi-racine
// — d'où l'avertissement "Extraneous non-props attributes". On désactive
// l'héritage auto et on le reporte nous-mêmes sur la bulle, seule racine
// pour laquelle un id a du sens.
defineOptions({ inheritAttrs: false });

import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import getColorByStatus from '@/assets/utils/getColorByStatus';
import { computed, nextTick, ref, watch } from 'vue';
import { looksLikeVoiceMessage } from '@/services/voice/voiceFormat';

/** Message vocal (texte réservé et une seule pièce jointe) : ni modification, ni copie, ni transfert. */
const isVoiceMessage = (m: { content?: string | null; files?: unknown[] | null }) => looksLikeVoiceMessage(m.content, m.files?.length ?? 0);
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import useResponse from '@/composables/useResponse';
import { askSynco, canAskSynco } from '@/composables/useAskSynco';
import useWSocket from '@/composables/useWSocket';
import MessageReactions from '@/components/common/MessageReactions.vue';
import MessageActionSheet, { type SheetAction } from '@/components/common/MessageActionSheet.vue';
import { useLongPress } from '@/composables/useLongPress';
import type { DMMessage, DMMessageReaction, ReactionUser } from '@/types/types';
import MessageAttachments from './MessageAttachments.vue';
import PollCard from '@/components/polls/PollCard.vue';
import MarkdownRender from '../../views/MarkdownRender.vue';
import ThreadTextarea from './ThreadTextarea.vue';
import { useRoute, useRouter } from 'vue-router';
import { user, openedOrg } from '@/assets/var';
import { encryptForPeer } from '@/assets/utils/crypto';
import MessageAuthBadge from './MessageAuthBadge.vue';
import CryptoErrorCard from '@/components/common/CryptoErrorCard.vue';
import AgentMessageMark from './AgentMessageMark.vue';
import { agentPreviewMark } from './agentMessageMark';
import { dmClientMsgIdOf, dmMessageSeal, dmRevisionOf, encryptAgentDm, encryptDm, isAgentDmNonce } from '@/assets/utils/messageAuth';
import { requireTrustedKey } from '@/assets/utils/keyTrust';
import { useToast } from '@/composables/useToast';
import { usePinnedMessages } from '@/composables/usePinnedMessages';
import { messagePreview } from '@/assets/utils/messagePreview';
import { openProfile } from '@/composables/useProfile';
import useSettingsItem from '@/composables/useSettingsItem';
import LinkPreview from './LinkPreview.vue';
import { orgMentionLookup, isUserMentioned } from '@/composables/useMentions';
import { extractReferenceTokens } from '@/composables/useReferences';
import { navigateToReference, navigateToTransferOrigin } from '@/composables/useReferenceNavigation';
import ShareToTargetModal from '@/components/common/ShareToTargetModal.vue';
import ForwardedMessageCard from '@/components/common/ForwardedMessageCard.vue';
import { forwardMessage, type ShareTarget, type ShareReferenceResult, type TransferOrigin } from '@/composables/useShareReference';
import { buildForwardToken, extractForwardedPayload } from '@/composables/useForwardedContent';
import type { User } from '@/types/types';

// msg.sender est une copie figée au moment de la réception du message : son
// data.status n'est jamais mis à jour par le socket `user-status-changed`
// (cf. OrgLayout.vue), contrairement à openedOrg.members qui lui est réactif.
const senderStatus = (sender?: User | null): string | undefined => {
    if (!sender) return undefined;
    const member = openedOrg.value?.members?.find(m => m.userId === sender.id);
    return member?.user?.data?.status || sender.data?.status;
};

const toast = useToast();
const showReactionPicker = ref<boolean>(false);
const pickerCoords = ref<{ x: number, y: number } | null>(null);
const { Item: devMode } = useSettingsItem('devMode', false);

// Format DM reactions to match MessageReactions expected format
const formatDMReactions = (reactions: DMMessageReaction[] | Record<string, { count: number; users: ReactionUser[] }> | any[] | undefined): Record<string, { count: number; users: ReactionUser[] }> | undefined => {
    if (!reactions) return undefined;
    
    if (Array.isArray(reactions)) {
        // Transform array of DMMessageReaction to grouped Record
        const grouped: Record<string, { count: number; users: ReactionUser[] }> = {};
        for (const reaction of reactions as any[]) {
            const emoji = reaction?.emoji;
            if (!emoji) continue;
            if (!grouped[emoji]) {
                grouped[emoji] = { count: 0, users: [] };
            }
            grouped[emoji].count++;
            const reactionUser = reaction?.user as ReactionUser | undefined;
            if (reactionUser?.id) {
                grouped[emoji].users.push({
                    id: reactionUser.id,
                    name: reactionUser.name || '',
                    avatarUrl: reactionUser.avatarUrl
                });
            }
        }
        return grouped;
    }
    
    return reactions as Record<string, { count: number; users: ReactionUser[] }>;
};

const props = defineProps<{
    msg: DMMessage;
    selectedMessage: string | null;
    messages: DMMessage[];
    currentThreadKey?: CryptoKey | null;
    isStacked?: boolean;
    isEditing?: boolean;
}>();

/** Marque « avec Synco AI » du MP cité (aperçu, 12 §4.3). */
const replyAgentMark = computed(() => {
    const r = props.msg.replyMessage as { nonce?: string; authState?: 'legacy' | 'unsigned' | 'verified' | 'invalid'; sender?: { name?: string } } | null | undefined;
    return r ? agentPreviewMark({ nonce: r.nonce, authState: r.authState, senderName: r.sender?.name }) : null;
});

const emit = defineEmits<{
    (e: 'edit-start'): void;
    (e: 'edit-end'): void;
    (e: 'retry-send'): void;
    (e: 'discard-send'): void;
}>();

interface DropdownBtn {
    icon: string,
    tooltip: string,
    label: string,
    inSheet?: boolean,
    danger?: boolean,
    func: (msg: DMMessage, e?: Event) => void,
    class?: string;
    show: (msg: DMMessage) => boolean;
}

const copied = ref<boolean>(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const copyMessage = async (msg: DMMessage) => {
    try {
        const forwardedMsg = extractForwardedPayload(msg.content);
        await navigator.clipboard.writeText(forwardedMsg ? forwardedMsg.payload.text : msg.content);
        copied.value = true;
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => copied.value = false, 1500);
        // Sans survol (tactile), la coche de la barre d'actions n'est jamais
        // visible — la copie part du sheet mobile, qui se ferme aussitôt.
        if (!window.matchMedia('(hover: hover)').matches) toast.show("Message copié", "success");
    } catch {
        toast.show("Échec de la copie", "error");
    }
};

const pins = usePinnedMessages();

const togglePinned = async (msg: DMMessage) => {
    const pinned = !msg.pinnedAt;
    const error = await pins.togglePin('dm', msg.id, pinned);
    if (error) toast.show(error, 'error');
    else toast.show(pinned ? 'Message épinglé' : 'Message désépinglé', 'success');
};

const dropdownBtns: DropdownBtn[] = [
    {
        // Getter : l'icône bascule sur une coche le temps du feedback, et la
        // `:key` sur l'<i> relance l'animation `copy-pop` à chaque bascule.
        get icon() { return copied.value ? "bi-check-lg copy-pop text-(--primary)" : "bi-clipboard-fill"; },
        tooltip: "copier",
        label: "Copier le texte",
        func: (msg: DMMessage) => copyMessage(msg),
        show: (msg: DMMessage) => !isVoiceMessage(msg)
    },
    {
        icon: "bi-hash",
        tooltip: "copier l'id",
        label: "Copier l'ID",
        func: (msg: DMMessage) => {
            navigator.clipboard.writeText(msg.id);
            toast.show("ID copié", "success");
        },
        class: "text-(--primary)! hover:bg-(--primary)/10!",
        show: () => devMode.value
    },
    {
        icon: "bi-pencil-fill",
        tooltip: "modifier",
        label: "Modifier",
        func: () => startEdit(),
        show: (msg: DMMessage) => msg.senderId == user.value?.id && msg.type !== 'voice_invite' && msg.type !== 'poll' && !isVoiceMessage(msg)
    },
    {
        icon: "bi-arrow-90deg-left",
        tooltip: "répondre",
        label: "Répondre",
        func: (msg: DMMessage) => setMessageWillBeResponded(msg),
        show: () => true
    },
    {
        icon: "bi-stars",
        tooltip: "demander à Synco AI",
        label: "Demander à Synco AI",
        func: (msg: DMMessage) => { askSynco({ kind: 'message', id: String(msg.id), name: 'Message de ' + (msg.sender?.name ?? 'un membre'), detail: 'Message privé', content: msg.content }); },
        show: (msg: DMMessage) => canAskSynco() && !!msg.content && !isVoiceMessage(msg)
    },
    {
        icon: "bi-send-fill",
        tooltip: "transférer",
        label: "Transférer",
        func: () => { showForwardModal.value = true; },
        // Le transfert recopie le texte, pas les pièces jointes : un vocal transféré n'arriverait qu'en texte.
        show: (msg: DMMessage) => !msg.decrypting && !isVoiceMessage(msg)
    },
    {
        icon: "bi-emoji-grin-fill",
        tooltip: "réagir",
        label: "Réagir",
        // Remplacé dans le sheet mobile par la rangée de réactions rapides.
        inSheet: false,
        func: (_msg: DMMessage, e?: Event) => {
            showReactionPicker.value = !showReactionPicker.value;
            if (showReactionPicker.value && e) {
                const target = e.currentTarget as HTMLElement;
                const rect = target.getBoundingClientRect();
                pickerCoords.value = { x: rect.right, y: rect.top };
            } else {
                pickerCoords.value = null;
            }
        },
        show: () => true
    },
    {
        // Getters : l'action bascule entre épingler et désépingler.
        get icon() { return props.msg.pinnedAt ? "bi-pin-angle-fill text-(--primary)" : "bi-pin-angle-fill"; },
        get tooltip() { return props.msg.pinnedAt ? "désépingler" : "épingler"; },
        get label() { return props.msg.pinnedAt ? "Désépingler" : "Épingler"; },
        func: (msg: DMMessage) => togglePinned(msg),
        show: (msg: DMMessage) => !msg.decrypting && pins.canPinMessage('dm', msg)
    },
    {
        icon: "bi-trash-fill",
        tooltip: "supprimer",
        label: "Supprimer",
        func: () => openDeleteConfirm(),
        class: "text-red-400! hover:bg-red-500/10!",
        danger: true,
        show: (msg: DMMessage) => msg.senderId == user.value?.id
    }
];

// ── Sheet d'actions mobile ──────────────────────────────────────────────
// Sur écran tactile il n'y a pas de survol, donc pas de barre d'actions :
// un appui long ouvre à la place un sheet qui glisse du bas, avec les mêmes
// actions (mêmes `show`) en liste libellée.
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const showActionSheet = ref<boolean>(false);
const reactionsRef = ref<InstanceType<typeof MessageReactions> | null>(null);

const longPress = useLongPress(() => {
    if (props.isEditing || props.msg.decrypting) return;
    showActionSheet.value = true;
});

const sheetActions = computed<SheetAction[]>(() => dropdownBtns
    .filter(btn => btn.inSheet !== false && btn.show(props.msg))
    .map(btn => ({
        icon: btn.icon,
        label: btn.label,
        danger: btn.danger,
        onClick: () => {
            showActionSheet.value = false;
            btn.func(props.msg);
        },
    }))
);

const reactFromSheet = (emoji: string) => {
    showActionSheet.value = false;
    reactionsRef.value?.toggleReaction(emoji);
};

const openPickerFromSheet = () => {
    showActionSheet.value = false;
    // Sans coordonnées, MessageReactions centre le sélecteur à l'écran.
    pickerCoords.value = null;
    showReactionPicker.value = true;
};

const router = useRouter();
const route = useRoute();
const { setMessageWillBeResponded } = useResponse();

const showPlusDropdown = ref<boolean>(false);
const hovered = ref<boolean>(false);
const showDeleteConfirm = ref<boolean>(false);
const showForwardModal = ref<boolean>(false);
const editContent = ref<string>('');
const editTextareaRef = ref<InstanceType<typeof ThreadTextarea> | null>(null);

// Ce message est-il lui-même le résultat d'un transfert ? Les deux champs
// sont mutuellement exclusifs (voir Message/DMMessage dans schema.prisma) :
// transferId pointe vers une autre DMMessage (DM -> DM), transferOriginMessageId
// vers un Message de salon (salon -> DM).
const transferOrigin = computed<TransferOrigin | null>(() => {
    if (props.msg.transferId) return { kind: 'dm', id: props.msg.transferId };
    if (props.msg.transferOriginMessageId) return { kind: 'thread', id: props.msg.transferOriginMessageId };
    return null;
});

// Ce message EST-il un transfert reçu ? Rendu en carte (ForwardedMessageCard)
// plutôt qu'un "X a écrit :" tapé en dur dans le texte — voir
// useForwardedContent.ts. `forwarded.note` est ce que l'expéditeur a ajouté
// autour (peut être vide), affiché/formaté normalement par MarkdownRender.
const forwarded = computed(() => extractForwardedPayload(props.msg.content));
const isVoiceNote = computed(() => isVoiceMessage(props.msg));

// Le message transféré est rechiffré pour la destination, donc son contenu
// doit déjà porter tout ce qu'il faut pour afficher la carte (nom/avatar de
// l'auteur original, texte) — voir buildForwardToken. Transférer un message
// déjà transféré repart de SON origine (payload.senderId/text), pas du
// message courant : sinon chaque relais ajoute une couche d'encodage de plus
// et "qui a écrit ça" finit par désigner le dernier relais, pas l'auteur.
const confirmForward = (target: ShareTarget, note: string): Promise<ShareReferenceResult> => {
    const msg = props.msg;
    const original = forwarded.value?.payload ?? {
        senderId: msg.senderId,
        senderName: msg.sender?.name || 'Anonyme',
        senderAvatar: msg.sender?.avatarUrl,
        text: msg.content,
    };
    const content = note.trim() ? `${note.trim()}\n${buildForwardToken(original)}` : buildForwardToken(original);
    return forwardMessage(target, content, { kind: 'dm', id: msg.id });
};

watch(() => props.isEditing, (editing) => {
    if (!editing) return;
    editContent.value = props.msg.content;
    nextTick(() => {
        editTextareaRef.value?.textarea?.focus();
        editTextareaRef.value?.textarea?.select();
    });
});

const mentionLookup = orgMentionLookup;

// Couvre l'ancien format @pseudo (isUserMentioned) ET le nouveau <@:id> — un
// message envoyé après cette feature ne matchera jamais le premier.
const isTagMe = computed(() => {
    // Contenu encore chiffré : rien à y chercher.
    if (props.msg.decrypting) return false;
    if (isUserMentioned(props.msg.content, user.value, mentionLookup.value)) return true;
    if (!user.value) return false;
    return extractReferenceTokens(props.msg.content).some(r => r.type === 'user' && r.id === user.value!.id);
});

const handleAddReaction = async (payload: { messageId: string; emoji: string; isDM: boolean }) => {
   
    const socket = await useWSocket();
   
    if (!user.value?.id) {
        toast.show('Veuillez vous connecter pour ajouter une réaction', 'error');
        return;
    }
    
    // Send to server via WebSocket
    const eventName = payload.isDM ? 'add-dm-reaction' : 'add-message-reaction';
    socket.value?.emit(eventName, { 
        messageId: payload.messageId,
        emoji: payload.emoji
    }, (response: any) => {
        if (response.error) {
            toast.show(response.error, 'error');
        }
    });
};

// Reaction updates are handled centrally in ChatView.vue — no per-instance socket listener needed

const onReferenceClick = (ref: { kind: 'thread' | 'task' | 'file' | 'folder'; id: string; spaceId?: string }) => {
    navigateToReference(router, ref);
};

const formatTime = (d: string) => {
  return new Date(d).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatTimeOnly = (d: string) => {
  return new Date(d).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  });
};

const openDeleteConfirm = () => {
    showPlusDropdown.value = false;
    showDeleteConfirm.value = true;
};

const startEdit = () => {
    showPlusDropdown.value = false;
    emit('edit-start');
}

const cancelEdit = () => {
    emit('edit-end');
}

const deleteMessage = async () => {
    const socket = await useWSocket();
    socket.value?.emit('dm:delete-message', props.msg.id);
    showDeleteConfirm.value = false;
};

const joinVoiceInvite = (msg: DMMessage) => {
    if (!msg.voiceInviteThreadId || !msg.voiceInviteOrgId) {
        toast.show("Ce salon vocal n'existe plus.", "error");
        return;
    }

    const path = msg.voiceInviteSpaceId
        ? `/${msg.voiceInviteOrgId}/${msg.voiceInviteSpaceId}/${msg.voiceInviteThreadId}`
        : `/${msg.voiceInviteOrgId}/home/${msg.voiceInviteThreadId}`;

    try {
        if (msg.voiceInviteOrgId === route.params.orgId) {
            router.push({ path, query: { autojoin: '1' } });
        } else {
            // Org différente de celle actuellement ouverte : navigation dure pour forcer
            // le rechargement d'openedOrg et du contexte socket (OrgLayout.vue ne réagit
            // pas à un changement de orgId sur une instance déjà montée).
            window.location.href = `${path}?autojoin=1`;
        }
    } catch (e) {
        toast.show('Impossible de rejoindre le salon vocal.', 'error');
    }
};

const saveEdit = async () => {

    const content = editContent.value.trim();
    if (!content || content === props.msg.content) {
        emit('edit-end');
        return;
    }

    const myPubKey = user.value?.publicKey;
    // Editing is only ever offered on your own messages (see dropdownBtns'
    // `show` guard above), so props.msg.sender is always the current user —
    // using it here as the "peer" key would re-wrap encryptedAesKey with our
    // own public key instead of the recipient's, leaving them unable to
    // decrypt the edited message.
    const peerPubKey = props.msg.recipient?.publicKey;

    if (!peerPubKey) {
        toast.show("Clé du destinataire introuvable.", "error");
        emit('edit-end');
        return;
    }

    // Même contrôle d'épinglage que l'envoi (audit FC1) : l'édition reprenait
    // la clé publique de l'historique sans vérification.
    let trustedPeerKey: string;
    try {
        trustedPeerKey = await requireTrustedKey(props.msg.recipientId, peerPubKey);
    } catch {
        toast.show("La clé de sécurité du destinataire a changé : vérifiez-la avant de modifier ce message.", "error");
        emit('edit-end');
        return;
    }

    // Une édition garde l'identifiant du message d'origine ; un DM ancien reste en ancien format.
    const originalId = dmClientMsgIdOf(props.msg.nonce);
    let encrypted: Awaited<ReturnType<typeof encryptDm>>;
    try {
        encrypted = originalId && user.value?.id
            // Révision d'un MP de l'agent (d3 / d5) : garde l'auteur `ai`, la mention « avec Synco AI » ne disparaît pas (12 §4.3, D31).
            ? await (isAgentDmNonce(props.msg.nonce) ? encryptAgentDm : encryptDm)(content, trustedPeerKey, myPubKey, { senderId: user.value.id, recipientId: props.msg.recipientId }, originalId, dmRevisionOf(props.msg.nonce) + 1)
            : await encryptForPeer(content, trustedPeerKey, dmMessageSeal({ senderId: props.msg.senderId, recipientId: props.msg.recipientId }), myPubKey);
    } catch (e) {
        // Le texte modifié reste dans le champ (clé de conversation en lecture seule sur cet appareil, par exemple).
        console.error('[E2EE] Modification non chiffrée :', e);
        toast.showError(e, 'Erreur lors du chiffrement.', 'send');
        return;
    }
    const { ciphertext, encryptedAesKey, iv, selfEncryptedAesKey } = encrypted;

    const socket = await useWSocket();

    socket.value?.emit('dm:edit-message', {
        id: props.msg.id,
        newContent: ciphertext,
        encryptedAesKey,
        selfEncryptedAesKey: selfEncryptedAesKey,
        nonce: iv,
        references: extractReferenceTokens(content),
    });

    emit('edit-end');

};

</script>

<style scoped>

.copy-pop {
    display: inline-block;
    animation: copy-pop 0.35s ease-out;
}

@keyframes copy-pop {
    0%   { transform: scale(0.4) rotate(-20deg); opacity: 0; }
    60%  { transform: scale(1.25) rotate(5deg); opacity: 1; }
    100% { transform: scale(1) rotate(0); }
}

:deep(.mention-tag) {
    display: inline-flex;
    align-items: center;
    padding: 0 0.4rem;
    margin: 0 0.1rem;
    border-radius: 0.375rem;
    font-weight: 600;
    background-color: var(--primary-dark);
    color: var(--text);
    cursor: pointer;
    transition: all 0.2s;
}

:deep(.mention-tag:hover) {
    filter: brightness(1.2);
}

:deep(.mention-tag[data-mention-kind="everyone"]),
:deep(.mention-tag[data-mention-kind="here"]) {
    background-color: color-mix(in srgb, orange 55%, var(--primary-dark));
    cursor: default;
}

</style>