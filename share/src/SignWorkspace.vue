<template>
    <div class="absolute inset-0 flex flex-col">
        <SignatureBanner />
        <div class="sign-bar shrink-0 flex items-center gap-3 px-4 py-2">
            <span class="flex-1 min-w-0 text-sm text-(--text2)">
                <template v-if="status !== 'ready'">Lecture des zones de signature…</template>
                <template v-else-if="unsignedFields.length">{{ unsignedFields.length }} zone{{ unsignedFields.length > 1 ? 's' : '' }} à signer, surlignée{{ unsignedFields.length > 1 ? 's' : '' }} dans le document.</template>
                <template v-else>Ce document n'a plus de zone à signer.</template>
            </span>
            <button
                type="button"
                class="sign-primary"
                :disabled="status !== 'ready' || !unsignedFields.length || busy"
                @click="dialogOpen = true"
            >
                <i class="bi bi-pen" aria-hidden="true" />Signer le document
            </button>
        </div>
        <div class="relative flex-1 min-h-0">
            <Stage class="w-full h-full">
                <template #page>
                    <RenderLayer />
                    <FormLayer />
                </template>
            </Stage>
        </div>

        <SignDialog
            v-if="dialogOpen"
            title="Signer le document"
            :zone-count="unsignedFields.length"
            :busy="busy"
            :error="error"
            @submit="sign"
            @cancel="dialogOpen = false"
        />
    </div>
</template>

<script setup lang="ts">
/**
 * Lecture et signature du PDF d'une demande, dans le <Viewer> de la page : zones, dessin, cachet
 * Synco (par l'API, pour cette demande), horodatage. Rend le PDF signé au parent, qui l'envoie.
 */
import { computed, ref } from 'vue';
import { useDocuments } from '@embedpdf/vue/runtime';
import { Stage } from '@embedpdf/vue/stage';
import { RenderLayer } from '@embedpdf/vue/render';
import { FormLayer, useFormState } from '@embedpdf/vue/form';
import { useSignature, useSignatureState } from '@embedpdf/vue/signature';
import SignatureBanner from '@/components/pdfEditor/signature/SignatureBanner.vue';
import SignDialog from '@/components/pdfEditor/signature/SignDialog.vue';
import { sealSigner, signFields, signingErrorMessage } from '@/services/pdfEditor/pdfSigning';
import { publicSeal, publicSigningErrorMessage, SignRequestApiError, SignRequestUnavailableError, type OpenedSignRequest } from '@/services/pdfEditor/publicSigning';

const props = defineProps<{ request: OpenedSignRequest }>();
const emit = defineEmits<{ signed: [pdf: Uint8Array] }>();

const documents = useDocuments();
const signature = useSignature();
const { signatures, status, busy: engineBusy } = useSignatureState();
const { fields } = useFormState();

const unsignedFields = computed(() => {
    void fields.value;
    void signatures.value;
    return signature.listUnsignedFields();
});
const alreadySigned = computed(() => signatures.value.some((s) => s.signed && s.kind === 'signature'));

const dialogOpen = ref(false);
const signing = ref(false);
const error = ref<string | null>(null);
const busy = computed(() => signing.value || engineBusy.value);

async function sign({ name, png }: { name: string; png: Uint8Array }): Promise<void> {
    signing.value = true;
    error.value = null;
    try {
        await signFields(signature, {
            fields: unsignedFields.value,
            mark: png,
            signerName: name,
            reason: 'Signé via un lien Synco',
            signingKey: sealSigner(publicSeal(props.request, () => name), props.request.seal.maxCmsBytes),
            certify: !alreadySigned.value,
        });
        const pdf = await documents.download();
        dialogOpen.value = false;
        emit('signed', pdf);
    } catch (err) {
        error.value = err instanceof SignRequestApiError || err instanceof SignRequestUnavailableError
            ? publicSigningErrorMessage(err, '')
            : signingErrorMessage(err);
    } finally {
        signing.value = false;
    }
}
</script>

<style scoped>
.sign-bar {
    background: var(--card);
    border-bottom: 1px solid var(--border);
}
.sign-primary {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.25rem;
    padding: 0 1rem;
    border-radius: 0.5rem;
    background: var(--primary);
    color: #ffffff;
    font-size: 0.875rem;
    font-weight: 600;
    white-space: nowrap;
}
.sign-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.sign-primary:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
