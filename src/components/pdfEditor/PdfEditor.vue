<template>
    <div class="pdf-editor relative w-full h-full">
        <Viewer
            :engine="engine"
            :plugins="plugins"
            :initial-documents="initialDocuments"
            :identity="{ userId, displayName }"
            :scope="canWrite ? null : READ_ONLY_SCOPE"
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
                    :can-write="canWrite"
                    @change="onChange"
                />
            </DocumentGate>
        </Viewer>
    </div>
</template>

<script setup lang="ts">
/**
 * Éditeur PDF : PDFium (WebAssembly, dans un worker) via EmbedPDF. Le PDF arrive déchiffré en
 * mémoire et repart en octets par `saveNow()` : le parent le rechiffre et l'envoie. Rien ne
 * quitte l'appareil en clair, aucun CDN n'est contacté (le WASM fait partie du build).
 */
import { computed, ref } from 'vue';
import { DocumentGate, Viewer } from '@embedpdf/vue/runtime';
import { localEngine } from '@embedpdf/engine';
import { stagePlugin } from '@embedpdf/vue/stage';
import { renderPlugin } from '@embedpdf/vue/render';
import { interactionPlugin } from '@embedpdf/vue/interaction';
import { selectionPlugin } from '@embedpdf/vue/selection';
import { searchPlugin } from '@embedpdf/vue/search';
import { annotationPlugin } from '@embedpdf/vue/annotation';
import { historyPlugin } from '@embedpdf/vue/history';
import PdfWorkspace from './PdfWorkspace.vue';
import { PDF_TOOL_DEFAULTS, READ_ONLY_SCOPE } from './pdfTools';
import { THUMBS_STAGE_ID, ThumbsToken } from './pdfThumbsToken';

export interface PdfEditorStatus {
    /** Des modifications ne sont pas encore enregistrées. */
    dirty: boolean;
    saving: boolean;
}

const props = defineProps<{
    bytes: Uint8Array;
    fileName: string;
    canWrite: boolean;
    userId: string;
    displayName: string;
    /** Rechiffre et envoie le PDF ; rejette avec `{ code: 'file_changed' }` si le fichier a changé entre-temps. */
    savePdf: (bytes: Uint8Array) => Promise<void>;
}>();

const emit = defineEmits<{
    status: [status: PdfEditorStatus];
    conflict: [];
}>();

// Un moteur par éditeur : il s'arrête (worker et mémoire WASM libérés) quand la fenêtre se ferme.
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
];

// Copie : le moteur prend possession des octets qu'on lui donne.
const initialDocuments = [{ source: { kind: 'bytes' as const, id: 'pdf', bytes: props.bytes.slice() }, name: props.fileName }];

const workspace = ref<InstanceType<typeof PdfWorkspace> | null>(null);

// Compteur de modifications : une modification faite pendant un enregistrement le laisse « modifié ».
const changeSeq = ref(0);
const savedSeq = ref(0);
const saving = ref(false);
const dirty = computed(() => changeSeq.value !== savedSeq.value);

const report = () => emit('status', { dirty: dirty.value, saving: saving.value });

const onChange = () => {
    changeSeq.value++;
    report();
};

/** Enregistre le PDF avec toutes ses annotations (sauvegarde incrémentale : signatures existantes conservées). */
const saveNow = async (): Promise<void> => {
    if (!props.canWrite || saving.value || !workspace.value) return;
    const pending = await workspace.value.flushPending();
    if (!dirty.value && !pending) return;
    saving.value = true;
    report();
    try {
        // download() attend les écritures en attente : leurs évènements sont arrivés quand il rend la main.
        const bytes = await workspace.value.download();
        const seq = changeSeq.value;
        await props.savePdf(bytes);
        savedSeq.value = seq;
    } catch (err) {
        if ((err as { code?: unknown } | null)?.code === 'file_changed') emit('conflict');
        else throw err;
    } finally {
        saving.value = false;
        report();
    }
};

defineExpose({
    saveNow,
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
