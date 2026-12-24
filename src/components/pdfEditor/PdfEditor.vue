<template>
    <div class="pdf-editor relative w-full h-full">
        <div v-if="!initialDocuments" class="absolute inset-0 flex items-center justify-center text-sm text-(--text2) gap-3">
            <span class="w-5 h-5 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
            Ouverture du PDF…
        </div>
        <Viewer
            v-else
            :key="baseKey"
            :engine="engine"
            :plugins="plugins"
            :initial-documents="initialDocuments"
            :identity="{ userId, displayName: displayName(userId) }"
            :scope="writable ? null : signable ? SIGN_ONLY_SYNC_SCOPE : READ_ONLY_SYNC_SCOPE"
        >
            <DocumentGate>
                <template #fallback>
                    <div class="absolute inset-0 flex items-center justify-center text-sm text-(--text2) gap-3">
                        <span class="w-5 h-5 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
                        Ouverture du PDF…
                    </div>
                </template>
                <template #locked>
                    <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
                        <i class="bi bi-lock text-5xl text-(--text2)" />
                        <p class="text-(--text2)">Ce PDF est protégé par un mot de passe : il ne peut pas encore être ouvert dans Synco.</p>
                    </div>
                </template>
                <template #error>
                    <div class="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
                        <i class="bi bi-file-earmark-x text-5xl text-(--text2)" />
                        <p class="text-(--text2)">Ce PDF n'a pas pu être ouvert : il est peut-être endommagé.</p>
                    </div>
                </template>
                <PdfWorkspace
                    ref="workspace"
                    :can-write="writable"
                    :can-sign="signable"
                    :reserved-zones="reservedZones ?? NO_RESERVED_ZONES"
                    :user-id="userId"
                    :collaborative="collaborative"
                    :panel="panel ?? null"
                    :file-info="fileInfo"
                    :can-manage-access="!!canManageAccess"
                    :display-name="displayName"
                    @update:panel="(p) => emit('update:panel', p)"
                    :file-id="fileId"
                    :signer-name="displayName(userId)"
                    :sign-blocked="signBlocked"
                    :can-request-signature="canRequestSignature"
                    @change="onChange"
                    @ready="onWorkspaceReady"
                    @signed="onSigned"
                    @request-signature="emit('requestSignature')"
                    @zones="(z) => emit('zones', z)"
                />
            </DocumentGate>
        </Viewer>
    </div>
</template>

<script setup lang="ts">
/**
 * Éditeur PDF : PDFium (WebAssembly, dans un worker) via EmbedPDF. Le PDF arrive déchiffré en mémoire et
 * repart en octets : le parent le rechiffre et l'envoie. Rien ne quitte l'appareil en clair, aucun CDN n'est
 * contacté (le WASM fait partie du build).
 *
 * Enregistrement automatique (peu après la dernière modification, au plus tard au bout de SAVE_MAX_MS) ; à
 * plusieurs, un seul participant enregistre (usePdfSession.ts). L'annulation (Ctrl+Z) ne touche que nos
 * propres modifications : celles des autres arrivent comme écritures distantes, hors historique.
 */
import { computed, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue';
import { DocumentGate, Viewer } from '@embedpdf/vue/runtime';
import { localEngine, type ClientDocumentSync } from '@embedpdf/engine';
import { stagePlugin } from '@embedpdf/vue/stage';
import { renderPlugin } from '@embedpdf/vue/render';
import { interactionPlugin } from '@embedpdf/vue/interaction';
import { selectionPlugin } from '@embedpdf/vue/selection';
import { searchPlugin } from '@embedpdf/vue/search';
import { annotationPlugin } from '@embedpdf/vue/annotation';
import { historyPlugin } from '@embedpdf/vue/history';
import { formPlugin } from '@embedpdf/vue/form';
import { appSignatureRoutes } from '@/services/pdfEditor/signatureApi';
import { syncoSignaturePlugin } from '@/services/pdfEditor/pdfSigning';
import { avatarColor } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import { usePdfSession } from '@/composables/usePdfSession';
import { namePrefixOf } from '@/services/pdfEditor/pdfSync';
import PdfWorkspace from './PdfWorkspace.vue';
import type { PdfPanelMode } from './PdfSidePanel.vue';
import type { PanelFileInfo } from '@/components/collab/panelFormat';
import { outlinePlugin } from '@embedpdf/vue/outline';
import { metadataPlugin } from '@embedpdf/vue/metadata';
import type { WorkspaceZone } from './signature/signatureZones';
import { PDF_TOOL_DEFAULTS, READ_ONLY_SYNC_SCOPE, SIGN_ONLY_SYNC_SCOPE } from './pdfTools';
import { THUMBS_STAGE_ID, ThumbsToken } from './pdfThumbsToken';
import { pdfSyncPlugin } from './pdfSyncPlugin';
import { PdfPresenceKey } from './pdfPresence';

export interface PdfEditorStatus {
    /** Une base est ouverte (fichier ou session). */
    synced: boolean;
    /** Des modifications ne sont pas encore enregistrées. */
    dirty: boolean;
    saving: boolean;
    canWrite: boolean;
    /** Session en direct avec au moins un autre participant. */
    live: boolean;
    peerCount: number;
    /** Ce poste enregistre (seul, ou élu de la session). */
    isSaver: boolean;
}

const props = defineProps<{
    fileId: string;
    bytes: Uint8Array;
    fileName: string;
    canWrite: boolean;
    userId: string;
    /** Session en direct possible (fichier de space ou de salon). */
    collaborative: boolean;
    kekAt: (keyVersion: number) => Promise<CryptoKey>;
    keyVersion: () => number;
    displayName: (userId: string) => string;
    /**
     * Rechiffre et envoie le PDF ; rend la nouvelle version (blobId). Rejette avec `{ code: 'file_changed' }`
     * si le fichier a changé entre-temps.
     */
    savePdf: (bytes: Uint8Array) => Promise<string | null>;
    /** Un autre participant a enregistré la version `blobId`. */
    onPeerSaved?: (blobId: string) => void;
    /** Le fichier peut recevoir une demande de signature par lien (fichier d'espace). Absent : non. */
    canRequestSignature?: boolean;
    /** Peut signer une zone même quand l'écriture est retirée (PDF verrouillé par une demande). Absent : canWrite. */
    canSign?: boolean;
    /** Zones réservées par une demande en attente : nom de champ → pour qui. */
    reservedZones?: ReadonlyMap<string, string | null>;
    /**
     * Enregistre un PDF que l'on vient de signer sous la même clé, en prolongeant la version courante
     * (permis même sous verrou) ; rend la nouvelle version. Absent : enregistrement ordinaire.
     */
    saveSignedPdf?: (bytes: Uint8Array) => Promise<string | null>;
    /** Barre latérale ouverte, sur cet onglet (pilotée par la fenêtre), ou null. */
    panel?: PdfPanelMode | null;
    /** Ce que la fenêtre sait du fichier : taille, dates. */
    fileInfo?: PanelFileInfo;
    /** Le lecteur peut régler les droits des présents (propriétaire). */
    canManageAccess?: boolean;
}>();
const NO_RESERVED_ZONES: ReadonlyMap<string, string | null> = new Map();

const emit = defineEmits<{
    status: [status: PdfEditorStatus];
    conflict: [];
    /** « Demander une signature » : le parent prépare la demande (prepareSignatureBase). */
    requestSignature: [];
    /** Les zones de signature du document (pour attribuer une zone à une demande). */
    zones: [zones: WorkspaceZone[]];
    'update:panel': [panel: PdfPanelMode | null];
}>();

const toast = useToast();

const SAVE_IDLE_MS = 2000;
const SAVE_MAX_MS = 10_000;

// Un moteur par ouverture de base : il s'arrête (worker et mémoire WASM libérés) avec la vue.
const engine = () => localEngine();

// Lus une seule fois par <Viewer> : créés avec le composant.
const plugins = [
    stagePlugin({ zoom: { mode: 'fit-width' }, maxZoom: 8 }),
    stagePlugin({
        id: THUMBS_STAGE_ID,
        token: ThumbsToken,
        interaction: false,
        zoomGestures: false,
        zoom: { pageWidth: 112 },
        gap: { px: 12 },
        padding: 12,
        pageFrame: { bottom: 20 },
    }),
    renderPlugin(),
    interactionPlugin(),
    selectionPlugin(),
    searchPlugin(),
    annotationPlugin({ tools: PDF_TOOL_DEFAULTS }),
    historyPlugin(),
    // Barre latérale : signets et métadonnées du PDF (lecture seule ici).
    outlinePlugin(),
    metadataPlugin(),
    // Zones de signature (champs de formulaire) et signature PAdES par le cachet Synco.
    formPlugin(),
    syncoSignaturePlugin(appSignatureRoutes()),
    pdfSyncPlugin,
];

// ── Base et session ──────────────────────────────────────────────────────────

const baseBytes = shallowRef<Uint8Array | null>(null);
const baseKey = ref(0);
const sessionCanWrite = ref<boolean | null>(null);
// Le parent peut retirer l'écriture (PDF verrouillé par une demande de signature) même si la session la permet.
const writable = computed(() => props.canWrite && (sessionCanWrite.value ?? true));
const signable = computed(() => (props.canSign ?? props.canWrite) && (sessionCanWrite.value ?? true));

// Copie : le moteur prend possession des octets qu'on lui donne. Synchronisation en mode client, noms
// d'annotations préfixés par auteur (un pair ne peut créer que sous son propre préfixe).
const initialDocuments = computed(() => baseBytes.value && [{
    source: { kind: 'bytes' as const, id: 'pdf', bytes: baseBytes.value.slice() },
    name: props.fileName,
    sync: 'client' as const,
    annotationNamePrefix: namePrefixOf(props.userId),
}]);

const session = usePdfSession({
    fileId: props.fileId,
    userId: props.userId,
    fileBytes: props.bytes,
    collaborative: props.collaborative,
    kekAt: props.kekAt,
    keyVersion: props.keyVersion,
    displayName: props.displayName,
    onBase: (bytes) => {
        // Nouvelle base (arrivée dans une session déjà ouverte, ou session qui suit une autre version) : le
        // moteur rouvre ces octets-là, l'état des autres est appliqué par-dessus.
        baseBytes.value = bytes;
        baseKey.value++;
        // Une autre base que le fichier lu : ses octets exacts tels qu'enregistrés ne sont plus connus ici.
        knownBytes = bytes === props.bytes ? props.bytes : null;
        changeSeq.value = savedSeq.value = 0;
        report();
    },
    // Le serveur fait foi pendant la session (rôle changé, accès au dossier retiré…).
    onCanWrite: (v) => { sessionCanWrite.value = v; },
    onEvicted: (reason) => {
        sessionCanWrite.value = false;
        toast.show(reason === 'deleted' ? 'Ce PDF a été supprimé.' : "Vous n'avez plus accès à ce PDF.", 'warning');
    },
    onFailure: (message) => toast.show(message, 'warning'),
    onRemoteChange: () => onChange(),
    save: async () => { await save(); },
    isDirty: () => dirty.value,
    onPeerSaved: (blobId) => {
        // Même état chez l'enregistreur (à ce qui est encore en route près) : plus rien à enregistrer ici.
        savedSeq.value = changeSeq.value;
        knownBytes = null;
        report();
        props.onPeerSaved?.(blobId);
    },
});

provide(PdfPresenceKey, {
    peers: session.peers,
    cursors: session.cursors,
    displayName: props.displayName,
    colorOf: (id) => avatarColor(props.displayName(id)),
    setCursor: session.setCursor,
});

const workspace = ref<InstanceType<typeof PdfWorkspace> | null>(null);
const onWorkspaceReady = (sync: ClientDocumentSync | null) => { void session.attach(sync); };

onMounted(() => { void session.start().catch(() => undefined); });
onBeforeUnmount(() => {
    if (saveTimer) clearTimeout(saveTimer);
    session.stop(true, false);
});

// ── Modifications et enregistrement ──────────────────────────────────────────

// Compteur de modifications (les nôtres et celles des autres) : une modification faite pendant un
// enregistrement le laisse « modifié ».
const changeSeq = ref(0);
const savedSeq = ref(0);
const saving = ref(false);
const blocked = ref(false);
const dirty = computed(() => changeSeq.value !== savedSeq.value);
// Les octets de la version enregistrée, s'ils sont connus ici (lus, ou enregistrés par ce poste).
let knownBytes: Uint8Array | null = props.bytes;
const canSave = computed(() => writable.value && session.isSaver.value && !blocked.value);

const report = () => emit('status', {
    synced: !!baseBytes.value,
    dirty: dirty.value,
    saving: saving.value,
    canWrite: writable.value,
    live: session.live.value,
    peerCount: session.peers.value.size,
    isSaver: session.isSaver.value,
});
watch([writable, () => session.live.value, () => session.peers.value.size, () => session.isSaver.value], report);

const onChange = () => {
    changeSeq.value++;
    report();
};

// Enregistrement automatique : peu après la dernière modification, au plus tard SAVE_MAX_MS après la première.
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirtySince = 0;
watch([changeSeq, canSave], () => {
    if (!dirty.value || !canSave.value) {
        if (!dirty.value) dirtySince = 0;
        return;
    }
    dirtySince ||= Date.now();
    if (saveTimer) clearTimeout(saveTimer);
    const wait = Math.max(0, Math.min(SAVE_IDLE_MS, dirtySince + SAVE_MAX_MS - Date.now()));
    saveTimer = setTimeout(() => { saveTimer = null; void save(); }, wait);
});

/** Enregistre le PDF avec toutes ses annotations (sauvegarde incrémentale : signatures existantes conservées). */
async function save(force = false): Promise<boolean> {
    if (!canSave.value || saving.value || !workspace.value) return false;
    const pending = await workspace.value.flushPending();
    if (!dirty.value && !pending && !force) return true;
    saving.value = true;
    report();
    try {
        // download() attend les écritures en attente : leurs évènements sont arrivés quand il rend la main.
        const bytes = await workspace.value.download();
        const seq = changeSeq.value;
        const blobId = await props.savePdf(bytes);
        knownBytes = bytes;
        savedSeq.value = seq;
        dirtySince = 0;
        if (blobId) void session.announceSaved(blobId);
        return true;
    } catch (err) {
        if ((err as { code?: unknown } | null)?.code === 'file_changed') {
            blocked.value = true;
            emit('conflict');
        } else {
            console.error('[PdfEditor] enregistrement', err);
            toast.show(err instanceof Error && err.message ? err.message : "Le PDF n'a pas pu être enregistré.", 'error');
        }
        return false;
    } finally {
        saving.value = false;
        report();
        // Une modification pendant l'envoi : nouvel essai au prochain passage.
        if (dirty.value && canSave.value && !saveTimer) saveTimer = setTimeout(() => { saveTimer = null; void save(); }, SAVE_IDLE_MS);
    }
}

/** Ctrl+S : enregistre tout de suite (l'élu de la session s'en charge sinon). */
async function saveNow(): Promise<void> {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!writable.value) return;
    if (!session.isSaver.value) return void toast.show('Le PDF est enregistré automatiquement par un autre participant.', 'info');
    if (await save()) toast.show('PDF enregistré', 'success');
}

/**
 * Fermeture : les dernières modifications partent aux autres, puis l'enregistreur écrit le fichier. Rend `true`
 * si rien de ce qu'on a fait ne reste sans enregistrement (ou si un autre participant s'en charge).
 */
async function leave(): Promise<boolean> {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    await workspace.value?.flushPending();
    const othersWillSave = session.live.value && !session.isSaver.value;
    await session.leave();
    if (othersWillSave || !writable.value || !dirty.value) return true;
    return save();
}

// ── Signature ────────────────────────────────────────────────────────────────

// Une signature scelle une révision précise : personne d'autre ne doit écrire en même temps.
const signBlocked = computed<string | null>(() => {
    if (!signable.value) return "Vous n'avez pas le droit de signer ce PDF.";
    if (session.peers.value.size > 0) return "Pas de signature pendant une modification à plusieurs : attendez d'être seul sur ce PDF.";
    if (blocked.value) return 'Le PDF a été modifié entre-temps : rechargez-le avant de signer.';
    return null;
});

/** Après une signature : enregistrée tout de suite, la signature n'existe qu'une fois dans le fichier. */
async function onSigned(): Promise<void> {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (await saveSigned()) toast.show('PDF signé et enregistré', 'success');
}

/**
 * Le PDF signé part sous la même clé et doit prolonger la version enregistrée : les signatures déjà
 * apposées (et les demandes en attente) restent valides. Sans route dédiée : enregistrement ordinaire.
 */
async function saveSigned(): Promise<boolean> {
    const saveSignedPdf = props.saveSignedPdf;
    if (!saveSignedPdf) {
        if (await save(true)) return true;
        toast.show("Le PDF signé n'a pas pu être enregistré : ne fermez pas la fenêtre et réessayez (Ctrl+S).", 'error');
        return false;
    }
    if (!workspace.value || saving.value) return false;
    saving.value = true;
    report();
    try {
        await workspace.value.flushPending();
        const bytes = await workspace.value.download();
        const seq = changeSeq.value;
        const blobId = await saveSignedPdf(bytes);
        knownBytes = bytes;
        savedSeq.value = seq;
        dirtySince = 0;
        if (blobId) void session.announceSaved(blobId);
        return true;
    } catch (err) {
        if ((err as { code?: unknown } | null)?.code === 'file_changed') {
            blocked.value = true;
            emit('conflict');
            toast.show("Quelqu'un vient de signer ou de modifier ce PDF : rechargez-le, puis signez à nouveau votre zone.", 'warning');
        } else {
            console.error('[PdfEditor] enregistrement signé', err instanceof Error ? err.message : 'erreur');
            toast.show(err instanceof Error && err.message ? err.message : "Le PDF signé n'a pas pu être enregistré.", 'error');
        }
        return false;
    } finally {
        saving.value = false;
        report();
    }
}

/**
 * Demande de signature : enregistre ce qui ne l'est pas encore et rend les octets exacts de la version
 * enregistrée (le signataire doit les prolonger octet pour octet). Rejette avec un message lisible.
 */
async function prepareSignatureBase(): Promise<Uint8Array> {
    if (signBlocked.value) throw new Error(signBlocked.value);
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    const pending = await workspace.value?.flushPending();
    if (dirty.value || pending || !knownBytes) {
        if (!(await save(true)) || !knownBytes) throw new Error("Le PDF n'a pas pu être enregistré avant la demande.");
    }
    return knownBytes;
}

defineExpose({
    prepareSignatureBase,
    saveNow,
    leave,
    isDirty: () => dirty.value,
    openSearch: () => workspace.value?.openSearch(),
    /** Échap : vrai si l'éditeur l'a utilisé (recherche, sélection, outil, saisie), sinon la fenêtre se ferme. */
    consumeEscape: (): boolean => workspace.value?.consumeEscape() ?? false,
});
</script>

<style scoped>
.pdf-editor {
    --epdf-accent: var(--primary);
    --epdf-page-background: #ffffff;
    --epdf-page-shadow: none;
}
</style>
