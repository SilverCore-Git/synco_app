<template>
    <!-- Où part ma voix (toujours dit, avant d'accepter) et, si l'org le permet, le choix du moteur et du modèle. -->
    <div v-if="target" class="space-y-1.5">
        <p class="flex items-start gap-1.5 text-xs" :class="target.location === 'cloud' ? 'text-amber-500' : 'text-(--text2)'">
            <i class="bi mt-px" :class="ICON[target.location]" aria-hidden="true" />
            <span>{{ whereText }}</span>
        </p>
        <div v-if="canChoose" class="flex flex-wrap items-center gap-2 text-xs text-(--text2)">
            <label v-if="providers.length > 1" class="flex items-center gap-1.5">
                Moteur
                <select :value="target.provider" class="engine-select" @change="onProvider">
                    <option v-for="p in providers" :key="p" :value="p">{{ STT_PROVIDERS[p].name }}</option>
                </select>
            </label>
            <label v-if="models.length > 1" class="flex items-center gap-1.5">
                Modèle
                <select :value="target.model" class="engine-select" @change="onModel">
                    <option v-for="m in models" :key="m" :value="m">{{ modelLabel(m) }}</option>
                </select>
            </label>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useCallTranscription } from '@/composables/useCallTranscription';
import { cloudTranscriptionAllowed, sttConfigOf, useSttPrefs } from '@/services/transcription/engineFactory';
import { AUTO_MODEL, LOCAL_STT_MODELS, isLocalSttModelId } from '@/services/transcription/localModels';
import { OUTSIDE_EU_WARNING, STT_PROVIDERS, sttModelsOf, usableSttProviders, type SttProviderId } from '@/services/transcription/sttProviders';
import type { EngineLocation } from '@/services/transcription/speechEngine';

const { engineTarget: target, orgId, setEngineChoice, refreshEngineTarget } = useCallTranscription();
// Les choix du compte arrivent après coup (lecture réseau) : le moteur annoncé suit.
watch(() => (orgId.value ? JSON.stringify(useSttPrefs(orgId.value).prefs.value) : ''), () => { void refreshEngineTarget(); });

const ICON: Record<EngineLocation, string> = { device: 'bi-shield-lock', org: 'bi-hdd-rack', cloud: 'bi-cloud-arrow-up' };

const whereText = computed(() => {
    const t = target.value;
    if (!t) return '';
    if (t.location === 'device') return 'Votre voix est transcrite sur votre appareil : aucun audio ne le quitte.';
    if (t.location === 'org') return 'Votre voix est envoyée au serveur de transcription de votre organisation.';
    const m = STT_PROVIDERS[t.provider];
    return `Votre voix est envoyée à ${m.name}${m.origin ? ` (${m.origin})` : ''} par le serveur de Synco, hors du chiffrement de bout en bout. Synco n'en garde rien.${m.outsideEu ? ` ${OUTSIDE_EU_WARNING}` : ''}`;
});

const cloudAllowed = ref(false);
watch(orgId, async (id) => { cloudAllowed.value = id ? await cloudTranscriptionAllowed(id) : false; }, { immediate: true });

const config = computed(() => (orgId.value ? sttConfigOf(orgId.value) : null));
const providers = computed<SttProviderId[]>(() => (config.value ? usableSttProviders(config.value, 'calls', cloudAllowed.value) : []));
const models = computed(() => (config.value && target.value ? sttModelsOf(config.value, target.value.provider) : []));
const canChoose = computed(() => !!config.value?.allowMemberChoice && (providers.value.length > 1 || models.value.length > 1));

const modelLabel = (m: string) => (m === AUTO_MODEL ? 'Automatique' : isLocalSttModelId(m) ? LOCAL_STT_MODELS[m].name : m);

const onProvider = (e: Event) => { void setEngineChoice((e.target as HTMLSelectElement).value as SttProviderId); };
const onModel = (e: Event) => { if (target.value) void setEngineChoice(target.value.provider, (e.target as HTMLSelectElement).value); };
</script>

<style scoped>
@reference "@/style.css";

.engine-select {
    @apply bg-(--bg) border border-(--border-color) rounded-lg px-2 py-1 text-xs text-(--text) outline-none focus:border-(--primary)/50 transition-colors max-w-48;
}
</style>
