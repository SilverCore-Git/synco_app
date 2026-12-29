<template>
    <Transition name="consent-card" :css="animationsEnabled">
        <div
            v-if="transcript && transcript.status === 'active' && myConsent === 'pending'"
            class="pointer-events-auto w-full max-w-md rounded-2xl bg-(--bg2) border border-(--primary)/40 shadow-lg p-3"
            role="group"
            aria-labelledby="call-consent-title"
        >
            <div class="min-w-0">
                <h3 id="call-consent-title" class="text-sm font-semibold text-(--text)">Transcrire votre voix ?</h3>
                <p class="flex items-center gap-1 text-xs text-(--text2)">
                    <span class="truncate">Demandé par {{ nameOf(transcript.startedBy) }}</span>
                    <span aria-hidden="true">·</span>
                    <button
                        type="button"
                        @click="more = !more"
                        class="shrink-0 text-(--primary) hover:underline"
                        :aria-expanded="more"
                        aria-controls="call-consent-more"
                    >
                        {{ more ? 'Moins' : 'En savoir plus' }}
                    </button>
                </p>
            </div>

            <!-- Où part ma voix, et le moteur si l'org laisse choisir : dit avant d'accepter. -->
            <TranscriptEngineChoice class="mt-2" />

            <!-- La langue de ma voix est toujours visible : on la corrige avant d'accepter, sans rien déplier. -->
            <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label class="flex items-center gap-2 text-xs text-(--text2)">
                    Langue de ma voix
                    <select :value="voiceLang" @change="onLang" class="voice-select">
                        <option v-for="l in TRANSCRIPTION_LANGS" :key="l.code" :value="l.code">{{ l.label }}</option>
                    </select>
                </label>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        @click="answer(false)"
                        class="px-3 py-1.5 rounded-lg text-xs font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors"
                    >
                        Refuser
                    </button>
                    <button
                        type="button"
                        @click="answer(true)"
                        class="px-3 py-1.5 rounded-lg text-xs font-medium bg-(--primary) text-white hover:bg-(--primary)/90 transition-colors"
                    >
                        Accepter
                    </button>
                </div>
            </div>

            <!-- Détails : hauteur animée (grille 0fr → 1fr), inertes une fois repliés. -->
            <div
                id="call-consent-more"
                class="grid"
                :class="animationsEnabled ? 'transition-[grid-template-rows,opacity] duration-200 ease-out' : ''"
                :style="{ gridTemplateRows: more ? '1fr' : '0fr', opacity: more ? 1 : 0 }"
                :inert="!more"
            >
                <div class="overflow-hidden">
                    <div class="pt-3 space-y-2 text-xs text-(--text2) leading-relaxed">
                        <p>Rien n'est transcrit tant que vous n'avez pas répondu.</p>
                        <p>{{ engineTarget?.location === 'device' || !engineTarget
                            ? 'Votre voix est transcrite sur votre appareil : aucun audio ne le quitte ni n\'est conservé.'
                            : 'Seule votre voix part vers le moteur indiqué ci-dessus, pendant que vous parlez ; aucun audio n\'est conservé par Synco.' }}</p>
                        <p>Le texte, chiffré de bout en bout, est rangé dans un dossier réservé aux personnes présentes, vous compris si vous refusez.</p>
                    </div>
                </div>
            </div>
        </div>
    </Transition>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useMotion from '@/composables/useMotion';
import { TRANSCRIPTION_LANGS } from '@/assets/utils/voicePrefs';
import TranscriptEngineChoice from './transcript/TranscriptEngineChoice.vue';

const { transcript, myConsent, voiceLang, nameOf, answer, setLanguage, engineTarget } = useCallTranscription();
const { animationsEnabled } = useMotion();
const onLang = (e: Event) => setLanguage((e.target as HTMLSelectElement).value);

const more = ref(false);
watch(() => transcript.value?.transcriptId, () => { more.value = false; });
</script>

<style scoped>
@reference "@/style.css";

.voice-select {
    @apply bg-(--bg) border border-(--border-color) rounded-lg px-2 py-1 text-xs text-(--text) outline-none focus:border-(--primary)/50 transition-colors;
}

.consent-card-enter-active { transition: opacity 0.24s ease-out, transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1); }
.consent-card-leave-active { transition: opacity 0.16s ease-out, transform 0.16s ease-out; }
.consent-card-enter-from { opacity: 0; transform: translateY(-12px) scale(0.97); }
.consent-card-leave-to { opacity: 0; transform: translateY(-6px) scale(0.98); }
</style>
