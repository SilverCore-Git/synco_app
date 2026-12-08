<template>
    <PrivacyPanel title="Purge manuelle" icon="bi-trash3">
        <div class="space-y-4 px-5 pb-5">
            <p class="text-sm text-(--text2)">Supprime maintenant ce qui dépasse déjà la durée de conservation. Rien n’est supprimé avant l’aperçu, votre confirmation et la confirmation de cet appareil.</p>
            <div>
                <span :class="UI.label">Organisation</span>
                <OrgPicker v-model="org" empty-label="Toutes les organisations" label="Organisation à purger" @update:modelValue="preview = null" />
                <p class="mt-1 text-xs text-(--text2)">Facultatif : sans choix, toutes les organisations.</p>
            </div>
            <button type="button" class="second" :disabled="computing" @click="compute">{{ computing ? 'Calcul…' : 'Calculer l’aperçu' }}</button>
            <div v-if="preview" class="space-y-3 rounded-xl bg-(--bg2) p-4 text-sm">
                <p><span class="font-black">{{ formatCount(preview.count) }}</span> élément{{ preview.count > 1 ? 's' : '' }}<template v-if="preview.estimatedBytes !== null">, ≈ {{ formatBytes(preview.estimatedBytes) }}</template>, plus ancien{{ preview.count > 1 ? 's' : '' }} que le {{ formatDate(preview.cutoff) }}.</p>
                <p class="text-(--text2)">Aperçu valable jusqu’à {{ formatDateTime(preview.expiresAt) }}.</p>
                <div>
                    <label :for="reasonId" :class="UI.label">Motif (obligatoire, journalisé)</label>
                    <textarea :id="reasonId" v-model="reason" :class="UI.input" rows="2" maxlength="500"></textarea>
                </div>
                <button type="button" class="danger" :disabled="reason.trim().length < 3 || preview.count <= 0" @click="confirm = true">Purger…</button>
            </div>
            <p v-if="done" role="status" :class="UI.ok">{{ formatCount(done.deleted) }} supprimé{{ done.deleted > 1 ? 's' : '' }}{{ done.remaining > 0 ? `, ${formatCount(done.remaining)} restant${done.remaining > 1 ? 's' : ''} pour la prochaine passe` : '' }}.</p>
            <ErrorLine :message="error" />
        </div>
        <ConfirmDelete :show="confirm" :itemName="phrase" checkbox checktext :loading="busy" :title="`Purger « ${entry.label} » ?`" buttonText="Purger définitivement"
            :message="preview ? `Suppression définitive de ${formatCount(preview.count)} élément${preview.count > 1 ? 's' : ''} antérieurs au ${formatDate(preview.cutoff)}${org ? ` dans l’organisation « ${org.name} »` : ''}. Au plus ce nombre sera supprimé. Votre appareil vous demandera ensuite de confirmer.` : ''"
            @confirm="execute" @cancel="confirm = false" />
    </PrivacyPanel>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { errorMessage, formatBytes, formatCount, formatDate, formatDateTime, guardedCall, type CatalogDataType, type PurgeExecution, type PurgePreview } from '@/services/adminPrivacy';
import ErrorLine from './ErrorLine.vue';
import OrgPicker, { type OrgChoice } from './OrgPicker.vue';
import PrivacyPanel from './PrivacyPanel.vue';
import { UI, usePrivacy } from './usePrivacy';

/** Purge manuelle : aperçu obligatoire (jeton signé, 10 min), motif, phrase tapée, puis confirmation de l'appareil. */
const props = defineProps<{ entry: CatalogDataType; scopeOrg: OrgChoice | null }>();
const emit = defineEmits<{ changed: [] }>();
const { call, confirm: confirmDevice } = usePrivacy();

const reasonId = `purge-reason-${props.entry.id}`;
const org = ref<OrgChoice | null>(props.scopeOrg);
const preview = ref<PurgePreview | null>(null);
const reason = ref('');
const confirm = ref(false);
const computing = ref(false);
const busy = ref(false);
const error = ref<string | null>(null);
const done = ref<PurgeExecution | null>(null);
const phrase = computed(() => `PURGER ${props.entry.id}`);

const compute = async () => {
    computing.value = true;
    try {
        preview.value = await call<PurgePreview>('/purge/preview', { method: 'POST', body: { dataTypeId: props.entry.id, ...(org.value ? { orgId: org.value.id } : {}) } });
        done.value = null;
        error.value = null;
    } catch (e) {
        preview.value = null;
        error.value = errorMessage(e);
    } finally {
        computing.value = false;
    }
};

const execute = async () => {
    if (!preview.value) return;
    const body = { previewToken: preview.value.previewToken, reason: reason.value.trim() };
    busy.value = true;
    confirm.value = false;
    try {
        done.value = await guardedCall<PurgeExecution>(confirmDevice, `Confirmez la purge de « ${props.entry.label} ».`, '/purge/execute', { method: 'POST', body });
        preview.value = null;
        reason.value = '';
        error.value = null;
        emit('changed');
    } catch (e) {
        error.value = errorMessage(e);
    } finally {
        busy.value = false;
    }
};
</script>
