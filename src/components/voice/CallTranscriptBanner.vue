<template>
    <Transition name="call-chip" :css="animationsEnabled">
        <div
            v-if="transcript && (transcript.status === 'active' || transcript.status === 'finalizing')"
            class="relative pointer-events-auto text-xs"
            role="status"
        >
            <button
                type="button"
                @click="open = !open"
                class="inline-flex items-center gap-1.5 h-7 pl-2.5 pr-2 rounded-full bg-(--bg2) border border-(--border-color) shadow-lg hover:bg-(--bg) transition-colors"
                :aria-expanded="open"
                aria-controls="call-transcript-details"
            >
                <template v-if="isPaused">
                    <i class="bi bi-pause-fill text-xs text-amber-500 shrink-0" aria-hidden="true" />
                    <span class="text-(--text) font-medium whitespace-nowrap">Transcription en pause</span>
                </template>
                <template v-else-if="isActive">
                    <span class="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        <span v-if="animationsEnabled" class="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-60 animate-ping" />
                        <span class="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                    </span>
                    <span class="text-(--text) font-medium whitespace-nowrap">Transcription en cours</span>
                </template>
                <template v-else>
                    <i
                        class="bi text-xs shrink-0"
                        :class="[
                            finalizeStatus === 'error' ? 'bi-exclamation-circle text-amber-500' : 'bi-arrow-repeat text-(--text2)',
                            { 'animate-spin': animationsEnabled && finalizeStatus === 'running' },
                        ]"
                        aria-hidden="true"
                    />
                    <span class="text-(--text) font-medium whitespace-nowrap">
                        {{ finalizeStatus === 'error' ? 'Transcription non enregistrée' : 'Enregistrement de la transcription' }}
                    </span>
                </template>
                <i
                    class="bi bi-chevron-down text-[9px] text-(--text2)"
                    :class="animationsEnabled ? 'transition-transform duration-200' : ''"
                    :style="{ transform: open ? 'rotate(180deg)' : '' }"
                    aria-hidden="true"
                />
            </button>

            <!-- Déroulé : panneau flottant sous la pastille (il ne l'élargit pas), hauteur animée 0fr → 1fr. -->
            <div class="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 w-72 max-w-[calc(100vw-2rem)]">
            <div
                id="call-transcript-details"
                class="grid rounded-xl bg-(--bg2) border border-(--border-color) shadow-lg"
                :class="animationsEnabled ? 'transition-[grid-template-rows,opacity,visibility] duration-200 ease-out' : ''"
                :style="{ gridTemplateRows: open ? '1fr' : '0fr', opacity: open ? 1 : 0, visibility: open ? 'visible' : 'hidden' }"
                :inert="!open"
            >
                <div class="overflow-hidden">
                    <div class="px-3 py-2.5 space-y-2.5 text-xs text-(--text2)">
                        <template v-if="isActive">
                            <p>Démarrée par <span class="text-(--text)">{{ nameOf(transcript.startedBy) }}</span></p>
                            <ul class="flex flex-wrap gap-x-3 gap-y-1">
                                <li v-for="c in counts" :key="c.label" class="flex items-center gap-1">
                                    <i class="bi" :class="c.icon" aria-hidden="true" />{{ c.n }} {{ c.label }}
                                </li>
                            </ul>
                            <div v-if="canStop" class="flex items-center gap-2 pt-0.5">
                                <button
                                    type="button"
                                    @click="isPaused ? resume() : pause()"
                                    :disabled="busy"
                                    class="px-2.5 py-1 rounded-lg font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors disabled:opacity-50"
                                >
                                    {{ isPaused ? 'Reprendre' : 'Pause' }}
                                </button>
                                <button
                                    type="button"
                                    @click="stop()"
                                    :disabled="busy"
                                    class="px-2.5 py-1 rounded-lg font-medium text-red-500 bg-red-500/10 hover:bg-red-500/20 transition-colors disabled:opacity-50"
                                >
                                    Terminer
                                </button>
                            </div>
                        </template>
                        <template v-else>
                            <p>
                                {{ finalizeStatus === 'error'
                                    ? "Le dossier de la transcription n'a pas pu être enregistré dans les fichiers."
                                    : 'Le texte est rangé dans les fichiers du salon, réservé aux personnes présentes.' }}
                            </p>
                            <button
                                v-if="finalizeStatus === 'error'"
                                type="button"
                                @click="retryFinalize()"
                                class="px-2.5 py-1 rounded-lg font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors"
                            >
                                Réessayer
                            </button>
                        </template>
                    </div>
                </div>
            </div>
            </div>
        </div>
    </Transition>
</template>

<script setup lang="ts">
// Pastille compacte, centrée en haut de l'appel, posée par-dessus la grille (elle ne la pousse plus).
// Un clic la déroule : qui a lancé la transcription, où en sont les participants (des totaux, jamais une
// rangée par personne : salons de centaines de membres), Pause / Reprendre et Terminer. Pas de commentaire HTML en racine du
// template : il en ferait un fragment.
import { computed, ref, watch } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { voiceStatusOf, type VoiceStatus } from '@/services/callTranscript/types';

const {
    transcript, participants, isActive, isPaused, canStop, busy, finalizeStatus, nameOf, stop, pause, resume, retryFinalize,
} = useCallTranscription();
const { animationsEnabled } = useMotion();

const open = ref(false);
// Nouvelle transcription ou fin d'appel : la pastille repart repliée.
watch(() => transcript.value?.transcriptId, () => { open.value = false; });
// Une erreur d'enregistrement se montre d'elle-même : il y a une action à faire.
watch(finalizeStatus, (s) => { if (s === 'error') open.value = true; });

const COUNT_META: Array<{ status: VoiceStatus; one: string; many: string; icon: string }> = [
    { status: 'transcribed', one: 'transcrit', many: 'transcrits', icon: 'bi-check2 text-green-400' },
    { status: 'pending', one: 'en attente', many: 'en attente', icon: 'bi-hourglass-split text-amber-400' },
    { status: 'refused', one: 'non transcrit', many: 'non transcrits', icon: 'bi-mic-mute' },
    { status: 'device_unable', one: 'appareil incompatible', many: 'appareils incompatibles', icon: 'bi-cpu' },
];
const counts = computed(() => {
    const n: Partial<Record<VoiceStatus, number>> = {};
    for (const p of Object.values(participants.value)) {
        const s = voiceStatusOf(p);
        n[s] = (n[s] ?? 0) + 1;
    }
    return COUNT_META.filter(m => n[m.status]).map(m => ({ ...m, n: n[m.status]!, label: n[m.status]! > 1 ? m.many : m.one }));
});
</script>

<style scoped>
.call-chip-enter-active { transition: opacity 0.22s ease-out, transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1); }
.call-chip-leave-active { transition: opacity 0.16s ease-out, transform 0.16s ease-out; }
.call-chip-enter-from, .call-chip-leave-to { opacity: 0; transform: translateY(-8px) scale(0.96); }
</style>
