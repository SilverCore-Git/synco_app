<template>
    <!-- Demande en attente : le PDF est verrouillé jusqu'à la signature ou l'annulation. -->
    <div v-if="pending" class="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm bg-(--primary)/8 border-b border-(--text)/10" role="status">
        <i class="bi bi-hourglass-split text-(--primary)" aria-hidden="true" />
        <span class="min-w-0 flex-1 text-(--text)">
            Signature demandée par <strong>{{ pending.createdBy.name }}</strong>, en attente jusqu'au {{ formatDate(pending.expiresAt) }}.
            <span class="text-(--text2)">Le PDF ne peut pas être modifié d'ici là.</span>
        </span>
        <template v-if="pending.canManage">
            <button type="button" class="default text-xs gap-1.5" :disabled="working" @click="copyPendingLink">
                <i class="bi bi-link-45deg" aria-hidden="true" />Copier le lien
            </button>
            <button type="button" class="default text-xs gap-1.5" :disabled="working" @click="cancelPending">
                <i class="bi bi-x-circle" aria-hidden="true" />Annuler la demande
            </button>
        </template>
    </div>

    <Popup :is-open="dialogOpen" :z-index="2600" @close="closeDialog">
        <template #title>{{ createdUrl ? 'Lien de signature' : 'Demander une signature' }}</template>

        <div v-if="!createdUrl" class="flex flex-col gap-4 text-sm">
            <p class="text-(--text2)">
                La personne qui reçoit le lien voit le PDF et signe les zones prévues, sans compte Synco.
                Le PDF est verrouillé jusqu'à sa signature.
            </p>
            <label class="flex flex-col gap-1.5">
                <span class="text-(--text)">Message (facultatif)</span>
                <textarea
                    v-model="message"
                    rows="3"
                    :maxlength="SIGN_MESSAGE_MAX"
                    class="w-full rounded-lg border border-(--text)/10 bg-(--bg2)/30 px-3 py-2 text-(--text) focus:outline-none focus:border-(--primary)/50 resize-y"
                    placeholder="Bonjour, merci de signer ce document."
                />
            </label>
            <label class="flex flex-col gap-1.5">
                <span class="text-(--text)">Valable</span>
                <select
                    v-model.number="days"
                    class="w-full rounded-lg border border-(--text)/10 bg-(--bg2)/30 px-3 py-2 text-(--text) focus:outline-none focus:border-(--primary)/50"
                >
                    <option v-for="d in DURATIONS" :key="d" :value="d">{{ d }} jour{{ d > 1 ? 's' : '' }}</option>
                </select>
            </label>
            <p class="flex gap-2 text-xs text-(--text2)">
                <i class="bi bi-shield-lock" aria-hidden="true" />
                Le lien contient la clé du document : Synco ne peut pas le lire, ni l'envoyer à votre place.
                Transmettez-le vous-même ; quiconque l'a en main peut signer.
            </p>
            <p v-if="error" class="text-sm text-red-500" role="alert">{{ error }}</p>
        </div>

        <div v-else class="flex flex-col gap-3 text-sm">
            <p class="text-(--text2)">Envoyez ce lien à la personne qui doit signer. Vous le retrouverez dans le bandeau du PDF.</p>
            <div class="flex items-center gap-2">
                <input
                    :value="createdUrl"
                    readonly
                    aria-label="Lien de signature"
                    class="flex-1 min-w-0 rounded-lg border border-(--text)/10 bg-(--bg2)/30 px-3 py-2 text-xs text-(--text) font-mono"
                    @focus="($event.target as HTMLInputElement).select()"
                />
                <button type="button" class="primary gap-1.5" @click="copy(createdUrl)">
                    <i class="bi bi-clipboard" aria-hidden="true" />Copier
                </button>
            </div>
        </div>

        <template #footer>
            <template v-if="!createdUrl">
                <button type="button" class="default" :disabled="working" @click="closeDialog">Annuler</button>
                <button type="button" class="primary gap-1.5" :disabled="working" @click="create">
                    <i v-if="working" class="bi bi-arrow-repeat animate-spin" aria-hidden="true" />
                    Créer le lien
                </button>
            </template>
            <button v-else type="button" class="primary" @click="closeDialog">Terminé</button>
        </template>
    </Popup>
</template>

<script setup lang="ts">
/**
 * Demandes de signature d'un PDF, côté app : bandeau de la demande en attente (copier le lien, annuler)
 * et fenêtre de création. Les clés restent dans signatureRequests.ts.
 */
import { computed, onMounted, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import { useToast } from '@/composables/useToast';
import { SIGN_MESSAGE_MAX } from '@/assets/utils/signCrypto';
import { signatureApi, type FileSignatures } from '@/services/pdfEditor/signatureApi';
import { createSignatureRequest, requestErrorMessage, revealSignatureUrl, type PreparedPdf } from '@/services/pdfEditor/signatureRequests';

const props = defineProps<{
    orgId: string;
    fileId: string;
    workspaceId: string;
    fileName: string;
    /** Nom du demandeur, montré au signataire. */
    fromName: string;
    /** Enregistre le PDF et rend la version exacte que le signataire prolongera. */
    prepare: () => Promise<PreparedPdf>;
}>();

const emit = defineEmits<{
    /** Le PDF est verrouillé (demande en attente) ou ne l'est plus. */
    locked: [locked: boolean];
    /** Une demande a été annulée ou s'est terminée : le PDF peut avoir changé. */
    released: [];
}>();

const DURATIONS = [1, 3, 7, 14, 30, 90] as const;
const DEFAULT_DAYS = 14;

const toast = useToast();
const state = ref<FileSignatures | null>(null);
const working = ref(false);

const pending = computed(() => state.value?.requests.find((r) => r.status === 'PENDING') ?? null);
// Seulement une fois la liste lue : pas de « déverrouillé » provisoire à l'ouverture.
watch(() => state.value?.locked, (locked) => { if (locked !== undefined) emit('locked', locked); });

const refresh = async () => {
    try {
        state.value = await signatureApi.list(props.orgId, props.fileId);
    } catch {
        // Signature indisponible (503) ou pas de droit de lecture des demandes : rien à montrer.
        state.value = null;
    }
};
onMounted(refresh);

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

const copy = async (text: string) => {
    try {
        await navigator.clipboard.writeText(text);
        toast.show('Lien copié', 'success');
    } catch {
        toast.show("Le lien n'a pas pu être copié.", 'error');
    }
};

const copyPendingLink = async () => {
    if (!pending.value) return;
    working.value = true;
    try {
        await copy(await revealSignatureUrl(pending.value.id));
    } catch (err) {
        toast.show(requestErrorMessage(err), 'error');
    } finally {
        working.value = false;
    }
};

const cancelPending = async () => {
    if (!pending.value) return;
    working.value = true;
    try {
        await signatureApi.cancel(pending.value.id);
        toast.show('Demande de signature annulée', 'success');
        await refresh();
        emit('released');
    } catch (err) {
        toast.show(requestErrorMessage(err), 'error');
    } finally {
        working.value = false;
    }
};

// ── Création ────────────────────────────────────────────────────────────────
const dialogOpen = ref(false);
const message = ref('');
const days = ref<number>(DEFAULT_DAYS);
const error = ref<string | null>(null);
const createdUrl = ref<string | null>(null);

const openRequest = () => {
    if (pending.value) return void toast.show('Une demande de signature est déjà en attente sur ce PDF.', 'info');
    message.value = '';
    days.value = DEFAULT_DAYS;
    error.value = null;
    createdUrl.value = null;
    dialogOpen.value = true;
};

const closeDialog = () => {
    if (working.value) return;
    dialogOpen.value = false;
    createdUrl.value = null;
};

const create = async () => {
    working.value = true;
    error.value = null;
    try {
        const pdf = await props.prepare();
        const { url } = await createSignatureRequest({
            orgId: props.orgId,
            fileId: props.fileId,
            workspaceId: props.workspaceId,
            fileName: props.fileName,
            from: props.fromName,
            message: message.value.trim(),
            expiresAt: new Date(Date.now() + days.value * 86_400_000),
            pdf,
        });
        createdUrl.value = url;
        await refresh();
    } catch (err) {
        error.value = err instanceof Error && !('status' in err) ? err.message : requestErrorMessage(err);
    } finally {
        working.value = false;
    }
};

defineExpose({ openRequest, refresh });
</script>
