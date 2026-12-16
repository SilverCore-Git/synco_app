<template>
    <div
        v-if="transcript && transcript.status !== 'done'"
        class="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 mx-3 mt-3 mb-0 pl-12 pr-3 py-2 rounded-xl bg-(--bg2) border border-(--border-color) text-sm"
        role="status"
    >
        <template v-if="transcript.status === 'active'">
            <span class="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
                <span class="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-60 animate-ping" />
                <span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
            </span>
            <span class="text-(--text) font-medium">Transcription en cours</span>
            <span class="text-(--text2) text-xs">démarrée par {{ nameOf(transcript.startedBy) }}</span>
            <span class="flex-1" />
            <button
                v-if="canStop"
                type="button"
                @click="stop()"
                :disabled="busy"
                class="px-3 py-1 rounded-lg text-xs font-medium text-red-500 border border-red-500/30 hover:bg-red-500/10 transition-colors disabled:opacity-50"
            >
                Arrêter
            </button>
        </template>
        <template v-else>
            <i class="bi bi-arrow-repeat text-(--text2)" :class="{ 'animate-spin': finalizeStatus === 'running' }" aria-hidden="true" />
            <span class="text-(--text) font-medium">
                {{ finalizeStatus === 'error' ? "Le dossier de la transcription n'a pas pu être enregistré" : 'Enregistrement de la transcription dans les fichiers' }}
            </span>
            <span class="flex-1" />
            <button
                v-if="finalizeStatus === 'error'"
                type="button"
                @click="retryFinalize()"
                class="px-3 py-1 rounded-lg text-xs font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors"
            >
                Réessayer
            </button>
        </template>
    </div>
</template>

<script setup lang="ts">
import { useCallTranscription } from '@/composables/useCallTranscription';

const { transcript, canStop, busy, finalizeStatus, nameOf, stop, retryFinalize } = useCallTranscription();
</script>
