<template>
    <section class="mx-3 mt-3 rounded-xl bg-(--bg2) border border-(--border-color) p-3 space-y-2.5" aria-labelledby="tr-my-voice">
        <div class="flex items-start gap-2.5">
            <span class="relative mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-(--text)/5" aria-hidden="true">
                <i class="bi text-sm" :class="view.icon" />
                <span v-if="view.live" class="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-green-500 ring-2 ring-(--bg2)" />
            </span>
            <div class="min-w-0 flex-1">
                <h3 id="tr-my-voice" class="text-sm font-medium text-(--text)">{{ view.title }}</h3>
                <p class="text-xs text-(--text2)" :class="view.live ? 'truncate' : ''" :title="view.live ? view.detail : undefined">{{ view.detail }}</p>
            </div>
            <div v-if="myConsent !== 'pending'" class="flex shrink-0 items-center gap-1.5">
                <button v-if="myConsent === 'refused'" type="button" @click="answer(true)" class="tr-btn">
                    <i class="bi bi-mic-fill" aria-hidden="true" />Activer
                </button>
                <button v-else-if="engineStatus === 'error'" type="button" @click="answer(true)" class="tr-btn">Réessayer</button>
                <button v-else-if="engineStatus !== 'unable'" type="button" @click="answer(false)" class="tr-btn" title="Votre voix n'est plus transcrite jusqu'à ce que vous repreniez">
                    <i class="bi bi-pause-fill" aria-hidden="true" />Pause
                </button>
            </div>
        </div>

        <!-- En attente de ma réponse : les deux choix sur leur ligne, le titre garde toute la largeur. -->
        <div v-if="myConsent === 'pending'" class="flex justify-end gap-1.5">
            <button type="button" @click="answer(false)" class="tr-btn">Refuser</button>
            <button type="button" @click="answer(true)" class="tr-btn tr-btn-primary">Accepter</button>
        </div>

        <!-- Téléchargement du modèle : une seule barre, globale, qui ne recule jamais (transcriptionEngine.ts). -->
        <div v-if="myConsent === 'accepted' && engineStatus === 'downloading'" class="space-y-1">
            <div
                class="h-1.5 rounded-full bg-(--text)/10 overflow-hidden"
                role="progressbar" aria-label="Téléchargement du modèle vocal"
                :aria-valuenow="engineProgress ?? undefined" aria-valuemin="0" aria-valuemax="100"
            >
                <div
                    class="h-full rounded-full bg-(--primary)"
                    :class="animationsEnabled ? 'transition-[width] duration-500 ease-out' : ''"
                    :style="{ width: (engineProgress ?? 0) + '%' }"
                />
            </div>
            <p class="flex justify-between text-[11px] text-(--text2) tabular-nums">
                <span>Téléchargé une fois, il reste sur cet appareil</span>
                <span>{{ engineProgress === null ? '…' : engineProgress + ' %' }}</span>
            </p>
        </div>

        <!-- Mode développeur : le moteur réellement retenu (« Automatique » compris) et sa vitesse. -->
        <dl v-if="devMode && engineDebug && myConsent === 'accepted'" class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 rounded-lg bg-(--text)/5 px-2.5 py-1.5 font-mono text-[11px] text-(--text2)" aria-label="Moteur de transcription (mode développeur)">
            <dt>fournisseur</dt><dd class="text-(--text)">{{ engineDebug.provider }}</dd>
            <dt>modèle</dt><dd class="text-(--text) break-all">{{ engineDebug.model }}<span v-if="engineDebug.requested !== engineDebug.model" class="text-(--text2)"> (choix : {{ engineDebug.requested }})</span></dd>
            <template v-if="engineDebug.device"><dt>moteur</dt><dd class="text-(--text)">{{ engineDebug.device }} · {{ engineDebug.dtype }} · {{ engineDebug.revision }}</dd></template>
            <dt>vitesse</dt><dd class="text-(--text)">{{ speedText }}</dd>
            <dt>brouillons</dt><dd class="text-(--text)">{{ draftsOn ? 'oui' : 'non' }}</dd>
        </dl>
        <p v-if="engineError && myConsent === 'accepted'" class="text-xs text-red-500" role="status">{{ engineError }}</p>

        <TranscriptEngineChoice />

        <label class="flex items-center gap-2 text-xs text-(--text2)">
            Langue de ma voix
            <select :value="voiceLang" @change="onLang" class="tr-select">
                <option v-for="l in TRANSCRIPTION_LANGS" :key="l.code" :value="l.code">{{ l.label }}</option>
            </select>
        </label>
    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import useSettingsItem from '@/composables/useSettingsItem';
import useMotion from '@/composables/useMotion';
import { TRANSCRIPTION_LANGS } from '@/assets/utils/voicePrefs';
import TranscriptEngineChoice from './TranscriptEngineChoice.vue';

const { myConsent, engineStatus, engineProgress, engineLabel, engineDebug, draftsOn, engineLocation, engineError, voiceLang, answer, setLanguage, isPaused } = useCallTranscription();
const { Item: devMode } = useSettingsItem('devMode', false);
/** RTF : secondes de calcul par seconde d'audio (sous 1 : plus vite que la parole). */
const speedText = computed(() => {
    const d = engineDebug.value;
    if (!d) return '';
    const parts: string[] = [];
    if (d.rtf !== null) parts.push(`test ${d.rtf.toFixed(2)}`);
    if (d.lastRtf) parts.push(`dernier ${d.lastRtf.kind === 'draft' ? 'brouillon' : 'final'} ${d.lastRtf.value.toFixed(2)}`);
    return parts.length ? `RTF ${parts.join(' · ')}` : '—';
});
const WHERE = { device: 'Sur cet appareil', org: 'Serveur de l\'organisation', cloud: 'Dans le cloud' } as const;
const { animationsEnabled } = useMotion();

const onLang = (e: Event) => setLanguage((e.target as HTMLSelectElement).value);

/** Ce que la carte dit de ma voix : un titre, un détail, une icône. */
const view = computed<{ title: string; detail: string; icon: string; live?: boolean }>(() => {
    if (myConsent.value === 'pending') return { title: 'Transcrire votre voix ?', detail: 'Rien n\'est transcrit tant que vous n\'avez pas répondu.', icon: 'bi-mic text-(--text2)' };
    if (myConsent.value === 'refused') return { title: 'Votre voix n\'est pas transcrite', detail: 'Vous pouvez changer d\'avis à tout moment.', icon: 'bi-mic-mute text-(--text2)' };
    if (isPaused.value) return { title: 'Transcription en pause', detail: 'Rien n\'est transcrit ; votre accord tient pour la reprise.', icon: 'bi-pause-fill text-amber-500' };
    switch (engineStatus.value) {
        case 'downloading': return { title: 'Préparation de votre voix', detail: 'Téléchargement du modèle vocal', icon: 'bi-cloud-arrow-down text-(--text2)' };
        case 'testing': return engineLocation.value === 'device' || !engineLocation.value
            ? { title: 'Préparation de votre voix', detail: 'Test de votre appareil…', icon: 'bi-cpu text-(--text2)' }
            : { title: 'Préparation de votre voix', detail: 'Connexion au moteur de transcription…', icon: 'bi-hdd-network text-(--text2)' };
        case 'running': return { title: 'Votre voix est transcrite', detail: `${WHERE[engineLocation.value ?? 'device']}${engineLabel.value ? ` · ${engineLabel.value}` : ''}`, icon: 'bi-mic-fill text-(--text)', live: true };
        case 'unable': return { title: 'Votre appareil ne peut pas transcrire', detail: 'Il n\'a pas la puissance nécessaire pour transcrire sur place. Les autres le voient.', icon: 'bi-exclamation-circle text-amber-500' };
        case 'error': return { title: 'La transcription n\'a pas démarré', detail: engineError.value ?? 'Le moteur n\'a pas pu se lancer sur cet appareil.', icon: 'bi-exclamation-circle text-amber-500' };
        default: return { title: 'Préparation de votre voix', detail: 'Un instant…', icon: 'bi-mic text-(--text2)' };
    }
});
</script>

<style scoped>
@reference "@/style.css";

.tr-btn {
    @apply inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium text-(--text) bg-(--text)/5 hover:bg-(--text)/10 transition-colors;
}
.tr-btn-primary {
    @apply bg-(--primary) text-white hover:bg-(--primary)/90;
}
.tr-select {
    @apply bg-(--bg) border border-(--border-color) rounded-lg px-2 py-1 text-xs text-(--text) outline-none focus:border-(--primary)/50 transition-colors;
}
</style>
