<template>
    <!-- Demandes en attente : une par zone. Le PDF n'est plus modifiable, chacun signe sa zone. -->
    <div v-if="pendingList.length" class="shrink-0 px-4 py-2 text-sm bg-(--primary)/8 border-b border-(--text)/10" role="status">
        <div class="flex items-center gap-2 text-(--text)">
            <i class="bi bi-hourglass-split text-(--primary)" aria-hidden="true" />
            <span class="min-w-0 flex-1">
                <strong>{{ pendingList.length }} signature{{ pendingList.length > 1 ? 's' : '' }} en attente.</strong>
                <span class="text-(--text2)"> Le PDF ne peut plus être modifié ; chaque zone se signe séparément.</span>
            </span>
            <button
                v-if="pendingList.length > 1"
                type="button"
                class="pdf-panel-toggle"
                :aria-expanded="expanded"
                @click="expanded = !expanded"
            >
                {{ expanded ? 'Masquer' : 'Détails' }}
                <i class="bi" :class="expanded ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true" />
            </button>
        </div>
        <ul v-if="expanded || pendingList.length === 1" class="mt-1.5 flex flex-col gap-1">
            <li v-for="r in pendingList" :key="r.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 pl-6">
                <span class="min-w-0 flex-1 text-(--text)">
                    <span class="sig-zone-chip">{{ zoneLabel(r.fieldName) }}</span>
                    {{ r.signerLabel || 'Signataire' }}
                    <span class="text-(--text2)">· demandé par {{ r.createdBy.name }}, jusqu'au {{ formatDate(r.expiresAt) }}</span>
                </span>
                <template v-if="r.canManage">
                    <button type="button" class="default text-xs gap-1.5" :disabled="working" @click="copyLink(r.id)">
                        <i class="bi bi-link-45deg" aria-hidden="true" />Copier le lien
                    </button>
                    <button type="button" class="default text-xs gap-1.5" :disabled="working" @click="cancel(r.id)">
                        <i class="bi bi-x-circle" aria-hidden="true" />Annuler
                    </button>
                </template>
            </li>
        </ul>
    </div>

    <Popup :is-open="dialogOpen" :z-index="2600" @close="closeDialog">
        <template #title>{{ createdUrl ? 'Lien de signature' : 'Demander une signature' }}</template>

        <div v-if="!createdUrl" class="flex flex-col gap-4 text-sm">
            <p class="text-(--text2)">
                Un lien = un signataire = une zone. La personne qui le reçoit signe cette zone seulement, sans compte Synco.
                Le PDF n'est plus modifiable tant que des signatures sont attendues.
            </p>
            <label class="flex flex-col gap-1.5">
                <span class="text-(--text)">Zone à signer</span>
                <select
                    v-model="field"
                    class="w-full rounded-lg border border-(--text)/10 bg-(--bg2)/30 px-3 py-2 text-(--text) focus:outline-none focus:border-(--primary)/50"
                >
                    <option v-for="z in freeZones" :key="z.name" :value="z.name">Zone {{ z.number }}</option>
                </select>
                <span class="text-xs text-(--text2)">Les zones sont numérotées sur la page. Pour d'autres signataires, placez d'autres zones avant d'envoyer le premier lien.</span>
            </label>
            <label class="flex flex-col gap-1.5">
                <span class="text-(--text)">Signataire</span>
                <input
                    v-model="signerLabel"
                    type="text"
                    :maxlength="SIGNER_LABEL_MAX"
                    autocomplete="off"
                    class="w-full rounded-lg border border-(--text)/10 bg-(--bg2)/30 px-3 py-2 text-(--text) focus:outline-none focus:border-(--primary)/50"
                    placeholder="Ex. Jean Dupont"
                />
                <span class="text-xs text-(--text2)">Affiché sur la zone et proposé comme nom au signataire.</span>
            </label>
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
            <p class="text-(--text2)">Envoyez ce lien à {{ createdFor || 'la personne qui doit signer' }}. Vous le retrouverez dans le bandeau du PDF.</p>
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
                <button type="button" class="primary gap-1.5" :disabled="working || !field" @click="create">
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
 * Demandes de signature d'un PDF, côté app : bandeau des demandes en attente (une par zone : copier le
 * lien, annuler) et fenêtre de création (zone, signataire). Les clés restent dans signatureRequests.ts.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import { useToast } from '@/composables/useToast';
import { SIGN_MESSAGE_MAX } from '@/assets/utils/signCrypto';
import { signatureApi, type FileSignatures } from '@/services/pdfEditor/signatureApi';
import type { WorkspaceZone } from './signatureZones';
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
    /** Les zones de signature du document (éditeur). */
    zones: readonly WorkspaceZone[];
}>();

const emit = defineEmits<{
    /** Le PDF est verrouillé (demande en attente) ou ne l'est plus. */
    locked: [locked: boolean];
    /** Une demande a été annulée ou s'est terminée : le PDF peut avoir changé. */
    released: [];
    /** Zones réservées par les demandes en attente : nom de champ → pour qui. */
    reservations: [reserved: ReadonlyMap<string, string | null>];
}>();

const DURATIONS = [1, 3, 7, 14, 30, 90] as const;
const DEFAULT_DAYS = 14;
const SIGNER_LABEL_MAX = 120;

const toast = useToast();
const state = ref<FileSignatures | null>(null);
const working = ref(false);

const pendingList = computed(() => state.value?.requests.filter((r) => r.status === 'PENDING') ?? []);
const expanded = ref(false);
// Seulement une fois la liste lue : pas de « déverrouillé » provisoire à l'ouverture.
watch(() => state.value?.locked, (locked) => { if (locked !== undefined) emit('locked', locked); });

const reserved = computed(() => new Map(pendingList.value.flatMap((r) => (r.fieldName ? [[r.fieldName, r.signerLabel] as const] : []))));
watch(reserved, (map) => emit('reservations', map), { immediate: true });

const zoneLabel = (name: string | null) => {
    const zone = name ? props.zones.find((z) => z.name === name) : undefined;
    return zone ? `Zone ${zone.number}` : 'Zone';
};
const freeZones = computed(() => props.zones.filter((z) => !z.signed && !reserved.value.has(z.name)));

const refresh = async () => {
    // Une demande peut se clore ailleurs (signée par lien) : la liste se relit à chaque retour, et le
    // PDF est relu quand une demande a disparu (une signature l'a prolongé, ou elle a été annulée).
    const before = new Set(pendingList.value.map((r) => r.id));
    try {
        state.value = await signatureApi.list(props.orgId, props.fileId);
    } catch {
        // Signature indisponible (503) ou pas de droit de lecture des demandes : rien à montrer.
        state.value = null;
        return;
    }
    const now = new Set(pendingList.value.map((r) => r.id));
    if ([...before].some((id) => !now.has(id))) emit('released');
};
const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
onMounted(() => {
    void refresh();
    document.addEventListener('visibilitychange', onVisible);
});
onUnmounted(() => document.removeEventListener('visibilitychange', onVisible));

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

const copy = async (text: string) => {
    try {
        await navigator.clipboard.writeText(text);
        toast.show('Lien copié', 'success');
    } catch {
        toast.show("Le lien n'a pas pu être copié.", 'error');
    }
};

const copyLink = async (id: string) => {
    working.value = true;
    try {
        await copy(await revealSignatureUrl(id));
    } catch (err) {
        toast.show(requestErrorMessage(err), 'error');
    } finally {
        working.value = false;
    }
};

const cancel = async (id: string) => {
    working.value = true;
    try {
        await signatureApi.cancel(id);
        toast.show('Demande de signature annulée', 'success');
        await refresh();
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
const createdFor = ref('');
const field = ref('');
const signerLabel = ref('');

const openRequest = () => {
    const first = freeZones.value[0];
    if (!first) return void toast.show('Toutes les zones sont signées ou réservées : placez-en une autre.', 'info');
    field.value = first.name;
    signerLabel.value = '';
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
            field: field.value,
            ...(signerLabel.value.trim() ? { signerLabel: signerLabel.value.trim() } : {}),
        });
        createdFor.value = signerLabel.value.trim();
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

<style scoped>
.sig-zone-chip {
    display: inline-block;
    margin-right: 0.35rem;
    padding: 0 0.45rem;
    border-radius: 999px;
    font-size: 0.7rem;
    line-height: 1.25rem;
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 14%, transparent);
}
.pdf-panel-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.75rem;
    color: var(--text2);
}
.pdf-panel-toggle:hover { color: var(--text); }
</style>
