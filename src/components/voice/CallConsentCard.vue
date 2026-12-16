<template>
    <div
        v-if="transcript && transcript.status === 'active' && myConsent === 'pending'"
        class="shrink-0 mx-3 mt-3 p-4 rounded-xl bg-(--bg2) border border-(--primary)/40"
        role="group"
        aria-labelledby="call-consent-title"
    >
        <div class="flex flex-wrap items-start gap-x-6 gap-y-3">
            <div class="flex-1 min-w-[16rem]">
                <h3 id="call-consent-title" class="text-base font-semibold text-(--text)">Transcrire ma voix ?</h3>
                <p class="mt-1 text-sm text-(--text2) leading-relaxed">
                    {{ nameOf(transcript.startedBy) }} a démarré la transcription de cet appel. Rien n'est transcrit tant que vous n'avez pas répondu.
                    Votre voix est transcrite sur votre appareil ; aucun audio ne quitte votre appareil ni n'est conservé.
                    Le texte, chiffré de bout en bout, est rangé dans un dossier réservé aux personnes présentes, vous compris si vous refusez.
                </p>
                <label class="mt-3 flex items-center gap-2 text-xs text-(--text2)">
                    Langue de ma voix
                    <select v-model="lang" @change="saveLang" class="voice-select">
                        <option v-for="l in TRANSCRIPTION_LANGS" :key="l.code" :value="l.code">{{ l.label }}</option>
                    </select>
                </label>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <button
                    type="button"
                    @click="answer(true)"
                    class="px-4 py-2 rounded-xl text-sm font-medium bg-(--primary) text-white hover:bg-(--primary)/90 transition-colors"
                >
                    Accepter
                </button>
                <button
                    type="button"
                    @click="answer(false)"
                    class="px-4 py-2 rounded-xl text-sm font-medium text-(--text) border border-(--border-color) hover:bg-(--text)/5 transition-colors"
                >
                    Refuser
                </button>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { getTranscriptionLang, saveVoicePrefs, TRANSCRIPTION_LANGS } from '@/assets/utils/voicePrefs';

const { transcript, myConsent, nameOf, answer } = useCallTranscription();
const lang = ref(getTranscriptionLang());
const saveLang = () => saveVoicePrefs({ transcriptionLang: lang.value });
</script>

<style scoped>
@reference "@/style.css";

.voice-select {
    @apply bg-(--bg) border border-(--border-color) rounded-lg px-2 py-1.5 text-xs text-(--text) outline-none focus:border-(--primary)/50 transition-colors;
}
</style>
