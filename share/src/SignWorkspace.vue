<template>
    <div class="absolute inset-0 flex flex-col">
        <SignatureBanner />
        <div class="sign-bar shrink-0 flex items-center gap-3 px-4 py-2">
            <span class="flex-1 min-w-0 text-sm text-(--text2)" role="status">
                <template v-if="notice"><span class="text-(--text)">{{ notice }}</span></template>
                <template v-else-if="status !== 'ready'">Lecture des zones de signature…</template>
                <template v-else-if="!target">La zone qui vous est attribuée est introuvable dans ce document : contactez {{ request.meta.from || 'la personne qui vous l’a envoyé' }}.</template>
                <template v-else-if="target.signed">Votre zone est déjà signée.</template>
                <template v-else>
                    Signez la <strong class="text-(--text)">zone {{ target.number }}</strong>, marquée « Signer ici ».
                    <template v-if="others === 1"> L'autre zone revient à un autre signataire.</template>
                    <template v-else-if="others > 1"> Les {{ others }} autres zones reviennent à d'autres signataires.</template>
                </template>
            </span>
            <button
                type="button"
                class="sign-primary"
                :disabled="status !== 'ready' || !target || target.signed || busy"
                @click="openDialog"
            >
                <i class="bi bi-pen" aria-hidden="true" />Signer
            </button>
        </div>
        <div class="relative flex-1 min-h-0">
            <Stage class="w-full h-full">
                <template #page>
                    <RenderLayer />
                    <FormLayer :controls="zoneControls" />
                </template>
            </Stage>
        </div>

        <SignDialog
            v-if="dialogOpen && target"
            :title="`Signer la zone ${target.number}`"
            :zone-count="1"
            :default-name="request.meta.signerLabel ?? ''"
            :busy="busy"
            :error="error"
            @submit="sign"
            @cancel="dialogOpen = false"
        />
    </div>
</template>

<script setup lang="ts">
/**
 * Lecture et signature du PDF d'une demande, dans le <Viewer> de la page : la zone attribuée à cette
 * demande et elle seule (multisignature : chaque zone a son signataire), dessin, cachet Synco (par
 * l'API, pour cette demande), horodatage. Rend le PDF signé au parent, qui l'envoie.
 */
import { computed, provide, ref } from 'vue';
import { useDocuments } from '@embedpdf/vue/runtime';
import { Stage } from '@embedpdf/vue/stage';
import { RenderLayer } from '@embedpdf/vue/render';
import { FormLayer, useFormState, type FieldControl } from '@embedpdf/vue/form';
import { useSignature, useSignatureState } from '@embedpdf/vue/signature';
import SignatureBanner from '@/components/pdfEditor/signature/SignatureBanner.vue';
import SignDialog from '@/components/pdfEditor/signature/SignDialog.vue';
import SignatureZoneControl from '@/components/pdfEditor/signature/SignatureZoneControl.vue';
import { SignatureZoneKey, sameFieldRef, signatureZonesOf } from '@/components/pdfEditor/signature/signatureZones';
import { sealSigner, signField, signingErrorMessage } from '@/services/pdfEditor/pdfSigning';
import { publicSeal, publicSigningErrorMessage, SignRequestApiError, SignRequestUnavailableError, type OpenedSignRequest } from '@/services/pdfEditor/publicSigning';

const props = defineProps<{
    request: OpenedSignRequest;
    /** Message à montrer dans la barre (document rechargé après une autre signature…). */
    notice?: string;
}>();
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

const zones = computed(() => signatureZonesOf(fields.value).map((z) => ({
    ...z,
    signed: !unsignedFields.value.some((ref) => sameFieldRef(ref, z.ref)),
})));
/** La zone de cette demande : la seule que ce lien peut signer. */
const target = computed(() => zones.value.find((z) => z.name === props.request.meta.field) ?? null);
const others = computed(() => zones.value.filter((z) => !z.signed && z.name !== props.request.meta.field).length);

provide(SignatureZoneKey, {
    zoneOf: (ref) => {
        const zone = zones.value.find((z) => sameFieldRef(z.ref, ref));
        if (!zone) return null;
        const mine = zone.name === props.request.meta.field;
        return { name: zone.name, number: zone.number, action: mine ? { kind: 'sign' } : { kind: 'reserved', label: null } };
    },
    activate: () => openDialog(),
});
const zoneControls: FieldControl[] = [
    { for: (w) => w.control === 'signature' && !w.signed, component: SignatureZoneControl },
];

const dialogOpen = ref(false);
const signing = ref(false);
const error = ref<string | null>(null);
const busy = computed(() => signing.value || engineBusy.value);

const openDialog = () => {
    if (!target.value || target.value.signed) return;
    error.value = null;
    dialogOpen.value = true;
};

async function sign({ name, png }: { name: string; png: Uint8Array }): Promise<void> {
    const zone = target.value;
    if (!zone || zone.signed) return;
    signing.value = true;
    error.value = null;
    try {
        await signField(signature, {
            field: zone.ref,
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
