<template>
    <div class="flex-1 min-h-0 flex flex-col">
        <!-- Recherche : seulement quand la liste devient longue. -->
        <div v-if="people.length > SEARCH_FROM" class="shrink-0 px-3 py-2">
            <label class="relative block">
                <span class="sr-only">Rechercher un participant</span>
                <i class="bi bi-search absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-(--text2)" aria-hidden="true" />
                <input
                    v-model="query"
                    type="search"
                    placeholder="Rechercher"
                    class="w-full h-8 pl-8 pr-2 rounded-lg bg-(--bg) border border-(--border-color) text-xs text-(--text) placeholder:text-(--text2) outline-none focus:border-(--primary)/50 transition-colors"
                    @keydown.esc="query = ''"
                />
            </label>
        </div>

        <ul class="flex-1 min-h-0 overflow-y-auto px-2 py-2" aria-label="Participants de l'appel">
            <li
                v-for="p in shown"
                :key="p.identity"
                class="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-(--text)/5 transition-colors"
                @contextmenu.prevent="openMenu($event, p.identity)"
            >
                <!-- Avatar : anneau quand la personne parle, comme sur les tuiles de l'appel. -->
                <span class="relative shrink-0">
                    <img
                        :src="avatarOf(p.identity)"
                        alt=""
                        class="w-8 h-8 rounded-full ring-2 transition-[box-shadow,--tw-ring-color]"
                        :class="speakingIds.has(p.identity) ? 'ring-(--primary)' : 'ring-transparent'"
                    />
                </span>

                <span class="flex-1 min-w-0">
                    <span class="block truncate text-sm text-(--text)">
                        {{ nameOf(p.identity) }}<span v-if="p.self" class="text-(--text2)"> (vous)</span>
                    </span>
                    <span v-if="voiceOf(p) || notes(p).length" class="flex items-center gap-1 min-w-0 text-[11px] text-(--text2)">
                        <!-- État de transcription de sa voix, seulement pendant une transcription qui capte. -->
                        <span
                            v-if="voiceOf(p)"
                            class="inline-flex shrink-0 items-center gap-1"
                            :class="VOICE[voiceOf(p)!].tone"
                            :title="VOICE[voiceOf(p)!].title"
                        >
                            <i class="bi" :class="VOICE[voiceOf(p)!].icon" aria-hidden="true" />{{ VOICE[voiceOf(p)!].label }}
                        </span>
                        <span v-if="voiceOf(p) && notes(p).length" aria-hidden="true">·</span>
                        <span v-if="notes(p).length" class="truncate">{{ notes(p).join(' · ') }}</span>
                    </span>
                </span>

                <!-- États, de gauche à droite : vidéo, partage, son coupé pour moi, micro. -->
                <span class="flex shrink-0 items-center gap-1.5 text-xs text-(--text2)">
                    <i v-if="p.screen" class="bi bi-display" title="Partage son écran" aria-label="Partage son écran" />
                    <i v-if="p.camera && !hiddenForMe.has(p.identity)" class="bi bi-camera-video" title="Caméra allumée" aria-label="Caméra allumée" />
                    <i v-if="mutedForMe.has(p.identity)" class="bi bi-volume-mute" title="Son coupé pour vous" aria-label="Son coupé pour vous" />
                    <i
                        class="bi"
                        :class="p.mic ? 'bi-mic' : 'bi-mic-mute-fill text-red-500'"
                        :title="p.mic ? 'Micro ouvert' : 'Micro coupé'"
                        :aria-label="p.mic ? 'Micro ouvert' : 'Micro coupé'"
                    />
                    <ConnectionSignal :quality="p.quality" size="sm" />
                </span>

                <!-- Ma ligne n'a pas de menu : la place est gardée pour que les icônes restent alignées en colonne. -->
                <span v-if="p.self" class="w-7 shrink-0" aria-hidden="true" />
                <button
                    v-else
                    type="button"
                    @click="openMenu($event, p.identity)"
                    class="shrink-0 w-7 h-7 rounded-lg text-(--text2) hover:text-(--text) hover:bg-(--text)/10 transition-colors opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100"
                    :title="`Actions pour ${nameOf(p.identity)}`"
                    :aria-label="`Actions pour ${nameOf(p.identity)}`"
                >
                    <i class="bi bi-three-dots" />
                </button>

                <VoiceParticipantMenu
                    v-if="!p.self"
                    :ref="menuSetter(p.identity)"
                    :participant="p.raw"
                    :threadId="threadId"
                    :isSelf="false"
                    :canMute="canMuteOthers"
                    :canDisconnect="canDisconnectOthers"
                    :getName="(x: { identity: string }) => nameOf(x.identity)"
                />
            </li>
            <li v-if="!shown.length" class="px-2 py-4 text-xs text-(--text2)">Personne ne correspond à « {{ query.trim() }} ».</li>
        </ul>
    </div>
</template>

<script setup lang="ts">
// Onglet « Participants » de la barre de l'appel (VoiceCallPanel.vue) : qui est là, qui parle, micros, caméras et
// partages, qualité de connexion, et — pendant une transcription — si sa voix est transcrite. Le menu ⋯ (ou un clic droit) de chaque ligne est celui des tuiles
// (VoiceParticipantMenu.vue) : volume, couper le son ou masquer la vidéo pour moi, et — selon les droits vocaux de
// l'espace — couper le micro pour tous ou expulser.
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { openedOrg, user } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import useLiveKit from '@/composables/useLiveKit';
import { usePermissions } from '@/composables/usePermissions';
import VoiceParticipantMenu from '@/views/OrgSpace/components/dropdown/VoiceParticipantMenu.vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { voiceStatusOf, type VoiceStatus } from '@/services/callTranscript/types';
import ConnectionSignal from './ConnectionSignal.vue';

/** Au-delà, une recherche apparaît au-dessus de la liste. */
const SEARCH_FROM = 8;

const route = useRoute();
const { room, allParticipants, speakingIds, mutedForMe, hiddenForMe } = useLiveKit();
const orgId = computed(() => String(route.params.orgId || ''));
const spaceId = computed(() => String(route.params.spaceId || ''));
const { can } = usePermissions(orgId);
const canMuteOthers = computed(() => can('VOICE_MUTE_OTHERS', spaceId.value));
const canDisconnectOthers = computed(() => can('VOICE_DISCONNECT', spaceId.value));
const threadId = computed(() => room.value?.name ?? '');

const memberOf = (identity: string) => openedOrg.value?.members?.find(m => String(m.user?.id ?? m.userId) === identity)?.user;
const nameOf = (identity: string): string => memberOf(identity)?.name || 'Invité';
const avatarOf = (identity: string): string => memberOf(identity)?.avatarUrl || defaultAvatar(nameOf(identity));

interface Row { identity: string; self: boolean; mic: boolean; camera: boolean; screen: boolean; quality: string; raw: unknown }

/** Moi d'abord, puis par ordre alphabétique. */
const people = computed<Row[]>(() => {
    const me = user.value?.id;
    return allParticipants.value
        .map(p => ({
            identity: p.identity,
            self: p.identity === me,
            mic: p.isMicrophoneEnabled,
            camera: p.isCameraEnabled,
            screen: p.isScreenShareEnabled,
            quality: p.connectionQuality,
            raw: p,
        }))
        .sort((a, b) => Number(b.self) - Number(a.self) || nameOf(a.identity).localeCompare(nameOf(b.identity), 'fr'));
});

const query = ref('');
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const shown = computed(() => {
    const q = fold(query.value.trim());
    return q ? people.value.filter(p => fold(nameOf(p.identity)).includes(q)) : people.value;
});

// --- Transcription : l'état de la voix de chacun, tant qu'une transcription capte (ni en pause, ni terminée) ---
const { transcript, participants: voices } = useCallTranscription();
const VOICE: Record<VoiceStatus, { label: string; title: string; icon: string; tone: string }> = {
    transcribed: { label: 'transcrit', title: 'Sa voix est transcrite sur son appareil', icon: 'bi-check2', tone: 'text-green-500' },
    pending: { label: 'en attente', title: "N'a pas encore répondu à la demande de transcription", icon: 'bi-hourglass-split', tone: 'text-amber-500' },
    refused: { label: 'non transcrit', title: "A refusé que sa voix soit transcrite", icon: 'bi-mic-mute', tone: 'text-(--text2)' },
    device_unable: { label: 'non transcrit (appareil)', title: 'Son appareil ne peut pas transcrire sa voix', icon: 'bi-cpu', tone: 'text-(--text2)' },
};
const voiceOf = (p: Row): VoiceStatus | null => {
    const t = transcript.value;
    if (!t || t.status !== 'active' || t.paused) return null;
    return voiceStatusOf(voices.value[p.identity]);
};

/** Ce qui ne se voit pas dans les icônes : ce que j'ai choisi pour cette personne. */
const notes = (p: Row): string[] => {
    const out: string[] = [];
    if (hiddenForMe.has(p.identity)) out.push('vidéo masquée pour vous');
    return out;
};

// Un menu par ligne, ouvert à la position du clic (bouton ⋯ ou clic droit).
const menus = new Map<string, { open: (e: MouseEvent) => void }>();
const setters = new Map<string, (el: unknown) => void>();
const menuSetter = (identity: string) => {
    let s = setters.get(identity);
    if (!s) {
        s = (el: unknown) => { if (el) menus.set(identity, el as { open: (e: MouseEvent) => void }); else menus.delete(identity); };
        setters.set(identity, s);
    }
    return s;
};
const openMenu = (e: MouseEvent, identity: string) => menus.get(identity)?.open(e);
</script>
