<template>

                <div
                    :key="msg.id" 
                    class="group relative px-4 flex flex-col justify-start items-start rounded-lg transition-colors w-full"
                    :class="[
                        isStacked ? 'mt-1' : 'mt-6',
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
                        @click="msg.replyMessage && emit('jump-to', msg.replyMessage.id)"
                        class="group/reply reply-context flex items-center gap-2 mb-1 text-xs text-(--text2) relative pl-13 cursor-pointer"
                    >
                        
                        <div class="z-10 absolute left-4 top-2.5 w-7 h-13 border-l-2 border-t-2 border-(--text)/20 group-hover/reply:border-(--text)/40 rounded-tl-md"></div>

                        <img
                            v-if="msg.replyMessage?.isWebhook"
                            :src="msg.replyMessage?.webhookAvatar || defaultAvatar(msg.replyMessage?.webhookName || 'Webhook', '#7c3aed')"
                            :alt="msg.replyMessage?.webhookName || 'Webhook'"
                            @error="(e: any) => e.target.src = defaultAvatar(msg.replyMessage?.webhookName || 'Webhook', '#7c3aed')"
                            class="w-4 h-4 rounded-full opacity-80 shrink-0"
                        />
                        <img
                            v-else
                            :src="msg.replyMessage?.sender?.avatarUrl || defaultAvatar($p(msg.replyMessage?.sender?.name))"
                            :alt="$p(msg.replyMessage?.sender?.name)"
                            @error="(e: any) => e.target.src = defaultAvatar($p(msg.replyMessage?.sender?.name))"
                            class="w-4 h-4 rounded-full opacity-80 shrink-0"
                        />

                        <span v-if="msg.replyMessage?.isWebhook" class="font-semibold text-(--primary)/80 ">
                            @{{ msg.replyMessage?.webhookName || 'Webhook' }}
                        </span>
                        <span v-else class="font-semibold text-(--primary)/80 ">
                            @{{ $p(msg.replyMessage?.sender?.name) || 'Anonyme' }}
                        </span>

                        <div class="max-w-md opacity-70 pointer-events-none text-[11px] truncate">
                            {{ messagePreview(msg.replyMessage?.content) }}
                        </div>
                        <i
                            v-if="replyAgentMark"
                            class="bi shrink-0 text-[10px]"
                            :class="replyAgentMark.warning ? 'bi-exclamation-triangle-fill text-amber-500' : 'bi-stars text-(--primary)/70'"
                            :title="replyAgentMark.title"
                        />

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
                         complet par tooltip dès le montage du bouton (cf. le
                         même correctif dans ChatMessage.vue). -->
                    <div
                        v-if="hovered || showPlusDropdown"
                        class="
                            absolute -top-5 right-3 sdropdown
                            flex-raw items-start z-80
                            rounded-xl border border-(--text)/10
                            bg-(--bg) shadow-xl ring-1 ring-(--text)/5 focus:outline-none
                        "
                        :class="(showPlusDropdown ? 'flex' : 'hidden group-hover:flex') + (locked ? ' !hidden' : '')"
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
                                v-if="channel.canDelete(msg) || channel.canModerate.value"
                                @click="openDeleteConfirm"
                                class="dropdown-item-annimate dropdown-item-style  text-red-400! hover:bg-red-500/10!"
                            >
                                Supprimer le message
                            </button>
                        
                        </div>
                    
                    </div>
                    
                    <!-- Emoji reaction picker dropdown - REMOVED: using MessageReactions component instead -->

                    <div class="z-20 flex justify-start items-start gap-3 min-w-0 w-full">

                        <img 
                            v-if="msg.isWebhook && !isStacked"
                            :src="msg.webhookAvatar || defaultAvatar(msg.webhookName || 'Webhook', '#7c3aed')"
                            :alt="msg.webhookName || 'Webhook'"
                            @error="(e: any) => e.target.src = defaultAvatar(msg.webhookName || 'Webhook', '#7c3aed')"
                            class="rounded-full w-9 h-9 object-cover shrink-0 cursor-default"
                        />
                        <div v-else-if="msg.sender && !isStacked" class="relative shrink-0">
                            <img
                                :src="msg.sender?.avatarUrl || defaultAvatar($p(msg.sender?.name))"
                                :alt="$p(msg.sender?.name)"
                                @error="(e: any) => e.target.src = defaultAvatar($p(msg.sender?.name))"
                                @click.stop="(e) => profileClickable && msg.sender && channel.openProfile!(msg.sender, e)"
                                class="rounded-full w-9 h-9 object-cover"
                                :class="profileClickable ? 'cursor-pointer hover:ring-2 hover:ring-(--primary)/50 transition-all' : ''"
                            />
                            <span
                                v-if="channel.senderStatus(msg.sender)"
                                class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-(--bg)"
                                :class="getColorByStatus(channel.senderStatus(msg.sender)!)"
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
                                    v-if="msg.isWebhook"
                                    class="text-(--text) font-bold text-xs tracking-tighter truncate"
                                >
                                    {{ msg.webhookName || 'Webhook' }}
                                    <span class="ml-1 bg-(--primary) text-white text-[9px] px-1.5 py-0.5 rounded uppercase font-bold tracking-wider inline-flex items-center">
                                        <i class="bi bi-robot mr-1 text-[8px]"></i> BOT
                                    </span>
                                    <!-- Contenu de webhook : en clair, non authentifié (audit FC7) -->
                                    <span
                                        class="ml-1 inline-flex items-center gap-1 text-[9px] font-semibold text-amber-500"
                                        title="Message de webhook : non chiffré de bout en bout, son contenu est visible par le serveur."
                                    >
                                        <i class="bi bi-unlock-fill" /> Non chiffré
                                    </span>
                                </span>
                                <span 
                                    v-else
                                    class="text-(--text) font-bold text-xs tracking-tighter truncate"
                                    :class="profileClickable ? 'cursor-pointer hover:underline' : ''"
                                    @click.stop="(e) => profileClickable && msg.sender && channel.openProfile!(msg.sender, e)"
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
                            <div v-else class="text-(--text) text-sm leading-relaxed wrap-break-word">
                                <CryptoErrorCard v-if="msg.cryptoError" :error="msg.cryptoError" class="mt-1" />
                                <PollCard v-else-if="msg.isPoll" :msg="msg" :question="msg.content" />
                                <!-- Message vocal : son texte réservé (« 🎤 Message vocal ») laisse place au lecteur. -->
                                <template v-else-if="!isVoiceNote">
                                    <ForwardedMessageCard v-if="forwarded" :payload="forwarded.payload" class="mb-1.5" />
                                    <MarkdownRender
                                        :content="forwarded ? forwarded.note : msg.content"
                                        :mention-source="channel.mentions"
                                        :show-reference-cards="channel.referencesEnabled"
                                        @user-click="(u: User, e: MouseEvent) => channel.openProfile?.(u, e)"
                                        @reference-click="onReferenceClick"
                                    />
                                    <WebhookEmbed v-if="msg.isWebhook && msg.embeds && msg.embeds.length > 0" :embeds="msg.embeds" />
                                    <LinkPreview v-else :content="forwarded ? forwarded.note : msg.content" />
                                </template>
                                <span v-if="msg.edited" class="text-[10px] text-(--text2)"> (modifié)</span>
                                <MessageAuthBadge v-if="!msg.isWebhook && channel.authenticatedMessages" :state="msg.authState" />
                                <AgentMessageMark v-if="!msg.isWebhook" :mark="msg.agentMark" :auth-state="msg.authState" :sender-name="msg.sender?.name" />
                                <p
                                    v-if="staleKey"
                                    class="mt-0.5 flex items-center gap-1 text-[11px] text-(--text2)/80"
                                    title="Ce message a été écrit après un renouvellement de la clé du salon, avec une clé antérieure. Le serveur aurait dû le refuser : il peut venir d'un ancien membre."
                                >
                                    <i class="bi bi-key" /> Chiffré avec une ancienne clé du salon
                                </p>
                            </div>
                            
                            <!-- Message reactions -->
                            <MessageReactions
                                ref="reactionsRef"
                                v-if="!locked || (msg.reactions && Object.keys(msg.reactions).length > 0)"
                                :message-id="msg.id"
                                :reactions="(msg.reactions as any)"
                                :is-dm="false"
                                @reaction-updated="(newReactions: any) => msg.reactions = newReactions"
                                @add-reaction="handleAddReaction"
                                @reaction-picker-closed="showReactionPicker = false"
                                :showReactionPicker="showReactionPicker"
                                :pickerCoords="pickerCoords"
                                :alignRight="msg.senderId === user?.id"
                                :isReadOnly="locked"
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
            :preview-name="msg.isWebhook ? (msg.webhookName || 'Webhook') : ($p(msg.sender?.name) || 'Anonyme')"
            :preview-content="msg.content.substring(0, 120)"
            :quick-reactions="QUICK_REACTIONS"
            @close="showActionSheet = false"
            @react="reactFromSheet"
            @more-reactions="openPickerFromSheet"
        />


</template>

<script setup lang="ts">

import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import getColorByStatus from '@/assets/utils/getColorByStatus';
import { computed, nextTick, ref, watch } from 'vue';
import { looksLikeVoiceMessage } from '@/services/voice/voiceFormat';

/** Message vocal (texte réservé et une seule pièce jointe) : ni modification, ni copie, ni transfert. */
const isVoiceMessage = (m: { content?: string | null; files?: unknown[] | null }) => looksLikeVoiceMessage(m.content, m.files?.length ?? 0);
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import useResponse from '@/composables/useResponse';
import { askSynco, canAskSynco } from '@/composables/useAskSynco';
import MessageReactions from '@/components/common/MessageReactions.vue';
import MessageActionSheet, { type SheetAction } from '@/components/common/MessageActionSheet.vue';
import { useLongPress } from '@/composables/useLongPress';
import type { Message } from '@/types/types';
import MessageAttachments from './MessageAttachments.vue';
import PollCard from '@/components/polls/PollCard.vue';
import { encryptMessageWithContentKey } from '@/assets/utils/crypto';
import MessageAuthBadge from './MessageAuthBadge.vue';
import CryptoErrorCard from '@/components/common/CryptoErrorCard.vue';
import AgentMessageMark from './AgentMessageMark.vue';
import { agentPreviewMark } from './agentMessageMark';
import { clientMsgIdOf, encryptAgentThreadMessage, encryptThreadMessage, isAgentIv, revisionOf } from '@/assets/utils/messageAuth';
import MarkdownRender from '../../views/MarkdownRender.vue';
import ThreadTextarea from './ThreadTextarea.vue';
import { user } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { usePinnedMessages } from '@/composables/usePinnedMessages';
import { messagePreview } from '@/assets/utils/messagePreview';
import WebhookEmbed from './WebhookEmbed.vue';
import LinkPreview from './LinkPreview.vue';
import { isUserMentioned } from '@/composables/useMentions';
import { extractReferenceTokens } from '@/composables/useReferences';
import { useMessageChannel } from '@/composables/messageChannel';
import { useRouter } from 'vue-router';
import { navigateToTransferOrigin } from '@/composables/useReferenceNavigation';
import ShareToTargetModal from '@/components/common/ShareToTargetModal.vue';
import ForwardedMessageCard from '@/components/common/ForwardedMessageCard.vue';
import { forwardMessage, type ShareTarget, type ShareReferenceResult, type TransferOrigin } from '@/composables/useShareReference';
import { buildForwardToken, extractForwardedPayload } from '@/composables/useForwardedContent';
import type { User } from '@/types/types';

// Tout ce qui dépend de la conversation (envoi sur le socket, droits,
// mentions, profils, statut des expéditeurs) passe par le canal fourni par
// ChatTimeline ; hors conversation, repli en lecture seule (cf.
// createOrgPreviewChannel).
const channel = useMessageChannel();

const toast = useToast();
const showReactionPicker = ref<boolean>(false);
const pickerCoords = ref<{ x: number, y: number } | null>(null);

const props = defineProps<{
    msg: Message;
    selectedMessage?: string | null;
    isReadOnly?: boolean;
    isStacked?: boolean;
    isEditing?: boolean;
    /** Écrit sous une clé plus ancienne qu'un message antérieur (docs/plan/14 §6) : ligne d'avertissement discrète. */
    staleKey?: boolean;
}>();

/** Marque « avec Synco AI » du message cité (aperçu, 12 §4.3). */
const replyAgentMark = computed(() => {
    const r = props.msg.replyMessage;
    return r ? agentPreviewMark({ mark: r.agentMark, authState: r.authState, senderName: r.sender?.name }) : null;
});

const emit = defineEmits<{
    (e: 'edit-start'): void;
    (e: 'edit-end'): void;
    // Clic sur l'encart de réponse : aller au message cité.
    (e: 'jump-to', messageId: string): void;
}>();

// Aperçu figé (prop) ou conversation en lecture seule (canal) : aucune action.
const locked = computed(() => !!props.isReadOnly || channel.readOnly.value);
const profileClickable = computed(() => !locked.value && !!channel.openProfile);

interface DropdownBtn {
    icon: string,
    tooltip: string,
    label: string,
    inSheet?: boolean,
    danger?: boolean,
    func: (msg: Message, e?: Event) => void,
    class?: string;
    show: (msg: Message) => boolean;
}

const copied = ref<boolean>(false);
let copiedTimer: ReturnType<typeof setTimeout> | undefined;

const copyMessage = async (msg: Message) => {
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

const togglePinned = async (msg: Message) => {
    const pinned = !msg.pinnedAt;
    const error = await pins.togglePin('thread', msg.id, pinned);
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
        func: (msg: Message) => copyMessage(msg),
        show: (msg: Message) => !isVoiceMessage(msg)
    },
    {
        icon: "bi-pencil-fill",
        tooltip: "modifier",
        label: "Modifier",
        func: () => startEdit(),
        show: (msg: Message) => channel.canEdit(msg) && !isVoiceMessage(msg)
    },
    {
        icon: "bi-arrow-90deg-left",
        tooltip: "répondre",
        label: "Répondre",
        func: (msg: Message) => setMessageWillBeResponded(msg),
        show: () => true
    },
    {
        icon: "bi-stars",
        tooltip: "demander à Synco AI",
        label: "Demander à Synco AI",
        func: (msg: Message) => { askSynco({ kind: 'message', id: String(msg.id), name: 'Message de ' + (msg.sender?.name ?? 'un membre'), detail: 'Salon', content: msg.content }); },
        show: (msg: Message) => canAskSynco() && !msg.isWebhook && !!msg.content && !isVoiceMessage(msg)
    },
    {
        icon: "bi-send-fill",
        tooltip: "transférer",
        label: "Transférer",
        func: () => { showForwardModal.value = true; },
        // Le transfert recopie le texte, pas les pièces jointes : un vocal transféré n'arriverait qu'en texte.
        show: (msg: Message) => !msg.isWebhook && !isVoiceMessage(msg)
    },
    {
        icon: "bi-emoji-grin-fill",
        tooltip: "réagir",
        label: "Réagir",
        // Remplacé dans le sheet mobile par la rangée de réactions rapides.
        inSheet: false,
        func: (_msg: Message, e?: Event) => {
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
        func: (msg: Message) => togglePinned(msg),
        show: (msg: Message) => !locked.value && pins.canPinMessage('thread', msg)
    },
    {
        icon: "bi-trash-fill",
        tooltip: "supprimer",
        label: "Supprimer",
        func: () => openDeleteConfirm(),
        class: "text-red-400! hover:bg-red-500/10!",
        danger: true,
        show: (msg: Message) => channel.canDelete(msg)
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
    if (props.isEditing || locked.value) return;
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

const { setMessageWillBeResponded } = useResponse();

// Les mises à jour de réactions sont reçues une seule fois par la timeline
// (MessageChannel.subscribe), plus par un écouteur socket par message.

const router = useRouter();

const showPlusDropdown = ref<boolean>(false);
const hovered = ref<boolean>(false);
const showDeleteConfirm = ref<boolean>(false);
const showForwardModal = ref<boolean>(false);
const editContent = ref<string>('');
const editTextareaRef = ref<InstanceType<typeof ThreadTextarea> | null>(null);

// Ce message est-il lui-même le résultat d'un transfert ? Mutuellement
// exclusifs (voir Message dans schema.prisma) : transferId pointe vers un
// autre Message (salon -> salon), transferOriginDmMessageId vers une
// DMMessage (DM -> salon).
const transferOrigin = computed<TransferOrigin | null>(() => {
    if (props.msg.transferId) return { kind: 'thread', id: props.msg.transferId };
    if (props.msg.transferOriginDmMessageId) return { kind: 'dm', id: props.msg.transferOriginDmMessageId };
    return null;
});

// Ce message EST-il un transfert reçu ? Rendu en carte (ForwardedMessageCard),
// voir ChatMessage.vue::forwarded (même logique côté salon).
const forwarded = computed(() => extractForwardedPayload(props.msg.content));
const isVoiceNote = computed(() => isVoiceMessage(props.msg));

// Le message transféré est rechiffré pour la destination, donc son contenu
// doit déjà porter tout ce qu'il faut pour afficher la carte. Transférer un
// message déjà transféré repart de SON origine, pas du message courant
// (voir ChatMessage.vue::confirmForward).
const confirmForward = (target: ShareTarget, note: string): Promise<ShareReferenceResult> => {
    const msg = props.msg;
    const original = forwarded.value?.payload ?? {
        senderId: msg.senderId || '',
        senderName: msg.isWebhook ? (msg.webhookName || 'Webhook') : (msg.sender?.name || 'Anonyme'),
        senderAvatar: msg.isWebhook ? msg.webhookAvatar : msg.sender?.avatarUrl,
        text: msg.content,
    };
    const content = note.trim() ? `${note.trim()}\n${buildForwardToken(original)}` : buildForwardToken(original);
    return forwardMessage(target, content, { kind: 'thread', id: msg.id });
};

watch(() => props.isEditing, (editing) => {
    if (!editing) return;
    editContent.value = props.msg.content;
    nextTick(() => {
        editTextareaRef.value?.textarea?.focus();
        editTextareaRef.value?.textarea?.select();
    });
});


const mentionLookup = channel.mentions.lookup;

// Couvre l'ancien format @pseudo (isUserMentioned) ET le nouveau <@:id> — un
// message envoyé après cette feature ne matchera jamais le premier.
const isTagMe = computed(() => {
    if (isUserMentioned(props.msg.content, user.value, mentionLookup.value)) return true;
    if (!user.value) return false;
    return extractReferenceTokens(props.msg.content).some(r => r.type === 'user' && r.id === user.value!.id);
});

const handleAddReaction = async (payload: { messageId: string; emoji: string }) => {

    if (!user.value?.id) {
        toast.show('Veuillez vous connecter pour ajouter une réaction', 'error');
        return;
    }

    const error = await channel.react(payload.messageId, payload.emoji);
    if (error) toast.show(error, 'error');
};

const onReferenceClick = (ref: { kind: 'thread' | 'task' | 'file' | 'folder'; id: string; spaceId?: string }) => {
    if (channel.referencesEnabled) channel.openReference?.(ref);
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

const deleteMessage = () => {
    channel.remove(props.msg.id);
    showDeleteConfirm.value = false;
};

const saveEdit = async () => {

    const content = editContent.value.trim();
    if (!content || content === props.msg.content) {
        emit('edit-end');
        return;
    }

    // Clé momentanément indisponible (changement de clé du salon en cours) :
    // on reste en édition plutôt que de perdre la saisie.
    const key = channel.encryptionKey.value;
    if (!key) return;

    // Une édition garde l'identifiant du message d'origine : même contexte d'AAD et de signature.
    const threadId = channel.id.value;
    const originalId = clientMsgIdOf(props.msg.iv);
    const { ciphertext, iv } = channel.authenticatedMessages && threadId && user.value?.id && originalId
        // Révision d'un message de l'agent (m3 / m5) : garde l'auteur `ai`, la mention ne disparaît pas (12 §4.3, D31).
        ? await (isAgentIv(props.msg.iv) ? encryptAgentThreadMessage : encryptThreadMessage)(content, key, { threadId, senderId: user.value.id }, originalId, revisionOf(props.msg.iv) + 1)
        : await encryptMessageWithContentKey(content, key);

    channel.edit(props.msg.id, ciphertext, iv, extractReferenceTokens(content));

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