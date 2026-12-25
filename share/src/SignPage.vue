<template>
  <main class="min-h-screen flex flex-col">
    <!-- En-tête : qui demande, quoi, jusqu'à quand. Aucun contenu interprété (texte seul). -->
    <header class="shrink-0 px-5 py-4 bg-(--card) border-b border-(--border) flex items-start gap-4">
      <div class="w-11 h-11 rounded-2xl bg-(--primary)/12 text-(--primary) flex items-center justify-center shrink-0">
        <i class="bi bi-pen text-xl" aria-hidden="true" />
      </div>
      <div class="min-w-0 flex-1">
        <h1 class="text-base font-bold tracking-tight truncate">
          {{ request ? request.meta.fileName : 'Signature électronique' }}
        </h1>
        <p v-if="request" class="text-xs text-(--text2)">
          Demandé par <strong class="text-(--text)">{{ request.meta.from }}</strong>
          <template v-if="request.organization.name"> ({{ request.organization.name }})</template>
          · lien valable jusqu'au {{ formatDate(request.expiresAt) }}
        </p>
        <p v-else class="text-xs text-(--text2)">Chiffré de bout en bout · déchiffré sur votre appareil</p>
        <p v-if="request?.meta.message && state === 'ready'" class="mt-2 text-sm text-(--text) whitespace-pre-line break-words">{{ request.meta.message }}</p>
      </div>
    </header>

    <!-- Chargement du document -->
    <div v-if="state === 'loading'" class="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-(--text2)">
      <span class="w-7 h-7 border-2 border-(--primary)/25 border-t-(--primary) rounded-full animate-spin" />
      {{ progressLabel || 'Ouverture du document…' }}
    </div>

    <!-- Indisponible -->
    <div v-else-if="state === 'unavailable'" class="flex-1 flex items-center justify-center px-6">
      <p class="max-w-md text-sm text-(--text2) leading-relaxed text-center">
        {{ message || 'Ce lien de signature est invalide, a expiré ou a déjà servi.' }}
        Contactez la personne qui vous l'a envoyé.
      </p>
    </div>

    <!-- Document et signature -->
    <div v-else-if="state === 'ready' && request" class="relative flex-1 min-h-0 sign-viewer">
      <Viewer :key="viewerKey" :engine="engine" :plugins="plugins!" :initial-documents="initialDocuments">
        <DocumentGate>
          <template #fallback>
            <div class="absolute inset-0 flex items-center justify-center text-sm text-(--text2)">Ouverture du PDF…</div>
          </template>
          <template #error>
            <div class="absolute inset-0 flex items-center justify-center text-sm text-(--text2)">Ce PDF n'a pas pu être ouvert.</div>
          </template>
          <SignWorkspace :request="request" :notice="notice" @signed="upload" />
        </DocumentGate>
      </Viewer>
    </div>

    <!-- Envoi du PDF signé -->
    <div v-else-if="state === 'uploading'" class="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-(--text2)">
      <span class="w-7 h-7 border-2 border-(--primary)/25 border-t-(--primary) rounded-full animate-spin" />
      {{ progressLabel || 'Envoi du document signé…' }}
    </div>

    <!-- Envoi échoué : la signature est faite, on peut réessayer -->
    <div v-else-if="state === 'upload-failed'" class="flex-1 flex items-center justify-center px-6">
      <div class="max-w-md flex flex-col items-center gap-4 text-center">
        <p class="text-sm text-(--text)">Le document est signé, mais il n'a pas pu être envoyé.</p>
        <p v-if="message" class="text-xs text-red-500">{{ message }}</p>
        <div class="flex flex-wrap justify-center gap-2">
          <button type="button" class="sign-btn sign-btn-primary" @click="retryUpload">Réessayer l'envoi</button>
          <button type="button" class="sign-btn" @click="downloadSigned">Télécharger une copie</button>
        </div>
      </div>
    </div>

    <!-- Terminé -->
    <div v-else-if="state === 'done'" class="flex-1 flex items-center justify-center px-6">
      <div class="max-w-md flex flex-col items-center gap-4 text-center">
        <div class="w-14 h-14 rounded-full bg-(--primary)/12 text-(--primary) flex items-center justify-center">
          <i class="bi bi-check2 text-3xl" aria-hidden="true" />
        </div>
        <h2 class="text-lg font-bold">Document signé</h2>
        <p class="text-sm text-(--text2) leading-relaxed">
          Merci. Le document signé a été remis à {{ request?.meta.from || 'la personne qui vous l’a demandé' }}.
          Ce lien ne sert plus. Gardez une copie si vous le souhaitez.
        </p>
        <button type="button" class="sign-btn sign-btn-primary" @click="downloadSigned">
          <i class="bi bi-download" aria-hidden="true" />Télécharger le PDF signé
        </button>
      </div>
    </div>
  </main>
</template>

<script lang="ts" setup>
/**
 * share.synco.one/s/<id>#<S> : signature d'un PDF par lien, sans compte (E_SIGNATURE_FEATURE.md §4).
 * Le secret quitte la barre d'adresse dès la lecture ; le PDF n'existe en clair que sur l'appareil.
 */
import { computed, onMounted, ref, shallowRef } from 'vue';
import { DocumentGate, Viewer } from '@embedpdf/vue/runtime';
import { localEngine } from '@embedpdf/engine';
import { stagePlugin } from '@embedpdf/vue/stage';
import { renderPlugin } from '@embedpdf/vue/render';
import { interactionPlugin } from '@embedpdf/vue/interaction';
import { formPlugin } from '@embedpdf/vue/form';
import { safeFileName } from '@/assets/utils/linkCrypto';
import { syncoSignaturePlugin } from '@/services/pdfEditor/pdfSigning';
import {
  SignRequestUnavailableError, SignedVersionStaleError, openSignRequest, publicSignatureRoutes, publicSigningErrorMessage, readSignLocation,
  reopenSignRequest, uploadSignedPdf,
  type OpenedSignRequest,
} from '@/services/pdfEditor/publicSigning';
import SignWorkspace from './SignWorkspace.vue';

type State = 'loading' | 'unavailable' | 'ready' | 'uploading' | 'upload-failed' | 'done';

const state = ref<State>('loading');
const message = ref('');
const progressLabel = ref('');
const request = shallowRef<OpenedSignRequest | null>(null);
const signedPdf = shallowRef<Uint8Array | null>(null);
const notice = ref('');
const viewerKey = ref(0);

const engine = () => localEngine();
let plugins: ReturnType<typeof buildPlugins> | null = null;
const buildPlugins = (opened: OpenedSignRequest) => [
  stagePlugin({ zoom: { mode: 'fit-width' }, maxZoom: 6 }),
  renderPlugin(),
  interactionPlugin(),
  formPlugin(),
  syncoSignaturePlugin(publicSignatureRoutes(opened)),
];

const initialDocuments = computed(() => (request.value ? [{
  source: { kind: 'bytes' as const, id: 'pdf', bytes: request.value.pdf.slice() },
  name: request.value.meta.fileName,
}] : []));

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

const percent = (done: number, total: number) => (total ? Math.min(100, Math.round((done / total) * 100)) : 0);

onMounted(async () => {
  const parsed = readSignLocation(window.location);
  // Le secret quitte la barre d'adresse (historique, capture, copie) : il ne vit plus qu'en mémoire.
  if (window.location.hash) history.replaceState(null, '', window.location.pathname);
  if (!parsed) {
    state.value = 'unavailable';
    return;
  }
  try {
    const opened = await openSignRequest(parsed.requestId, parsed.secret, (loaded, total) => {
      progressLabel.value = `Déchiffrement du document… ${percent(loaded, total)} %`;
    });
    plugins = buildPlugins(opened);
    request.value = opened;
    state.value = 'ready';
  } catch (error) {
    state.value = 'unavailable';
    message.value = error instanceof SignRequestUnavailableError ? '' : publicSigningErrorMessage(error, "Le document n'a pas pu être ouvert.");
  } finally {
    parsed.secret.fill(0);
    progressLabel.value = '';
  }
});

async function upload(pdf: Uint8Array) {
  const opened = request.value;
  if (!opened) return;
  signedPdf.value = pdf;
  state.value = 'uploading';
  message.value = '';
  try {
    await uploadSignedPdf(opened, pdf, (sent, total) => {
      progressLabel.value = `Envoi du document signé… ${percent(sent, total)} %`;
    });
    state.value = 'done';
  } catch (error) {
    // Une autre personne a signé sa zone entre-temps : on reprend sa version, et l'on resigne la sienne.
    if (error instanceof SignedVersionStaleError && await reopen(opened)) {
      notice.value = error.message;
      return;
    }
    message.value = publicSigningErrorMessage(error, "L'envoi a échoué.");
    state.value = 'upload-failed';
  } finally {
    progressLabel.value = '';
  }
}

async function reopen(opened: OpenedSignRequest): Promise<boolean> {
  state.value = 'loading';
  try {
    request.value = await reopenSignRequest(opened, (loaded, total) => {
      progressLabel.value = `Rechargement du document… ${percent(loaded, total)} %`;
    });
    signedPdf.value = null;
    viewerKey.value++;
    state.value = 'ready';
    return true;
  } catch (error) {
    state.value = 'unavailable';
    message.value = error instanceof SignRequestUnavailableError ? '' : publicSigningErrorMessage(error, "Le document n'a pas pu être rouvert.");
    return true;
  }
}

const retryUpload = () => { if (signedPdf.value) void upload(signedPdf.value); };

function downloadSigned() {
  const pdf = signedPdf.value;
  if (!pdf) return;
  const name = safeFileName((request.value?.meta.fileName || 'document.pdf').replace(/(\.pdf)?$/i, ' (signé).pdf'));
  // Type générique : le navigateur enregistre, il n'interprète jamais le contenu.
  const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
</script>

<style scoped>
.sign-viewer {
  --epdf-accent: var(--primary);
  --epdf-page-background: #ffffff;
  --epdf-page-shadow: none;
}
.sign-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  height: 2.5rem;
  padding: 0 1rem;
  border-radius: 0.75rem;
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--text);
  font-size: 0.875rem;
  font-weight: 600;
}
.sign-btn-primary {
  border-color: transparent;
  background: var(--primary);
  color: #ffffff;
}
.sign-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
