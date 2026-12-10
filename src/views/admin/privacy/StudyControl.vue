<template>
    <div class="bg-(--bg) border border-(--text)/5 rounded-2xl shadow-lg flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div class="min-w-[16rem] flex-1 text-sm">
            <template v-if="running && current">
                <p class="font-bold">Étude de taille en cours : {{ current.typesDone }} type{{ current.typesDone > 1 ? 's' : '' }} sur {{ current.typesTotal }}{{ current.cancelRequested ? ' (annulation demandée)' : '' }}</p>
                <progress class="mt-2 h-2 w-full max-w-sm accent-(--primary)" :max="Math.max(1, current.typesTotal)" :value="current.typesDone" aria-label="Avancement de l’étude de taille"></progress>
                <p class="mt-1 text-(--text2)">{{ formatCount(current.rowsMeasured) }} éléments, {{ formatBytes(current.bytesMeasured) }} mesurés.</p>
            </template>
            <template v-else>
                <p>Tailles : estimations (± 30 %) mesurées chaque nuit.</p>
                <p class="text-(--text2)">
                    {{ lastStudy ? `Dernière étude précise : ${formatDateTime(lastStudy.finishedAt)}.` : 'Aucune étude précise n’a encore été faite.' }}
                    {{ current?.status === 'FAILED' ? ' La dernière tentative a échoué.' : '' }}{{ current?.status === 'CANCELED' ? ' La dernière tentative a été annulée.' : '' }}
                </p>
            </template>
        </div>
        <template v-if="access.referent">
            <button v-if="running" type="button" class="second" :disabled="current?.cancelRequested" @click="confirm = 'cancel'">Annuler l’étude</button>
            <button v-else type="button" class="primary" @click="confirm = 'start'">Lancer une étude de taille</button>
        </template>
        <div v-if="study.error.value || error" class="w-full"><ErrorLine :message="error ?? study.error.value" /></div>

        <ConfirmDelete :show="confirm !== null" itemName="étude" :title="confirm === 'cancel' ? 'Annuler l’étude de taille ?' : 'Lancer une étude de taille précise ?'"
            :message="confirm === 'cancel' ? 'La mesure s’arrête au prochain type. Les totaux exacts précédents restent affichés.' : 'Elle compte exactement les éléments et leur taille, type par type, par petits lots. Elle peut durer plusieurs minutes et sollicite la base : lancez-la hors des heures de pointe.'"
            :buttonText="confirm === 'cancel' ? 'Annuler l’étude' : 'Lancer l’étude'" :loading="busy" @confirm="act" @cancel="confirm = null" />
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { errorMessage, formatBytes, formatCount, formatDateTime, useResource, type StudyView } from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import { usePrivacy } from './usePrivacy';

/**
 * Étude de taille précise (PC125) : à la demande seulement. Réservé au référent ; les autres admins voient
 * seulement la date de la dernière étude.
 */
defineProps<{ lastStudy: { id: string; finishedAt: string } | null }>();
const emit = defineEmits<{ finished: [] }>();
const { call, access } = usePrivacy();

const study = useResource(async () => (await call<{ study: StudyView | null }>('/size-study')).study);
const current = computed(() => study.data.value);
const running = computed(() => current.value?.status === 'RUNNING');
const confirm = ref<'start' | 'cancel' | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);

let timer: ReturnType<typeof setInterval> | undefined;
watch(running, (value) => {
    clearInterval(timer);
    if (value) timer = setInterval(() => void study.load(), 3000);
});
onMounted(() => { if (access.referent) void study.load(); });
onBeforeUnmount(() => clearInterval(timer));

// Une étude terminée met les totaux exacts à jour : l'aperçu se recharge une fois.
const finishedId = computed(() => (current.value?.status === 'DONE' ? current.value.id : null));
watch(finishedId, (id, before) => { if (id && before !== undefined) emit('finished'); });

const act = async () => {
    const kind = confirm.value;
    if (!kind) return;
    busy.value = true;
    try {
        await call<unknown>(kind === 'start' ? '/size-study' : '/size-study/cancel', { method: 'POST' });
        confirm.value = null;
        error.value = null;
        await study.load();
    } catch (e) {
        confirm.value = null;
        error.value = errorMessage(e);
    } finally {
        busy.value = false;
    }
};
</script>
