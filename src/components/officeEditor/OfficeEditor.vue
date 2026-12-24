<template>
  <div class="office-editor relative h-full w-full overflow-hidden">
    <WordEditor
      v-if="kind === 'docx'"
      ref="wordEditor"
      class="block h-full w-full"
      :read-only="!editable"
      :file-name="fileName"
      :review-author="displayName(userId)"
      locale="fr"
      :theme="resolvedTheme"
      :theme-colors="SYNCO_THEME"
      :storage="storage"
      :customization="customization"
      @document-change="onDocumentChange"
      @document-error="onDocumentError"
    />
    <SpreadsheetEditor
      v-else
      ref="sheetEditor"
      class="block h-full w-full"
      :read-only="!editable"
      :file-name="fileName"
      :author-name="displayName(userId)"
      locale="fr"
      :theme="resolvedTheme"
      :theme-colors="SYNCO_THEME"
      :storage="storage"
      :customization="excelCustomization"
      @workbook-change="onDocumentChange"
      @workbook-error="onDocumentError"
    />
    <div
      v-if="!opened"
      class="absolute inset-0 flex items-center justify-center bg-(--bg)"
      role="status"
    >
      <span class="flex items-center gap-2 text-sm text-(--text2)">
        <i class="bi bi-arrow-repeat animate-spin" />{{ kind === 'docx' ? 'Ouverture du document…' : 'Ouverture du classeur…' }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Éditeurs Word (.docx) et Excel (.xlsx) natifs, module Office (bêta) : composants WordEditor et
 * SpreadsheetEditor d'ooxml (Apache-2.0), rendus dans la page, sans serveur ni service tiers.
 *
 * Collaboration : la session Synco du fichier (useDocSession, salle `board:<fileId>`, chiffrée de bout en
 * bout) sert de fournisseur Yjs à la session ooxml (docSessionProvider). Word : le premier arrivé, qui part
 * du fichier enregistré, initialise la salle ; les suivants reprennent son état. Excel : le modèle fusionne,
 * l'éditeur amorce lui-même une salle vide et reprend sinon le classeur de la salle. L'enregistreur élu
 * écrit le fichier, comme pour le Markdown et le PDF.
 *
 * Rien n'est gardé en clair sur le poste : la récupération automatique de l'éditeur passe par un
 * stockage qui ne garde rien (sinon une copie du document irait dans IndexedDB). Les macros (VBA) des
 * fichiers ne s'exécutent jamais (`disable-macros`).
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import * as Y from 'yjs';
import { WordEditor, type EditorHandle as WordHandle, type EditorTheme, type WordCustomization } from 'docx-vue-viewer';
import { SpreadsheetEditor, type EditorHandle as SheetHandle, type ExcelCustomization } from 'xlsx-vue-viewer';
import { createCollabSession, type ProviderFactory, type SessionOptions } from 'ooxml-core/collab';
import { sanitizeXlsxPresence, type XlsxPresence } from 'ooxml-core/xlsx/collab';
import type { DocumentStorage } from 'ooxml-core/embedding';
import { useDocSession, type DocSession } from '@/composables/useDocSession';
import { docSessionProvider } from '@/services/officeEditor/docSessionProvider';
import type { DocEditorStatus } from '@/components/docEditor/DocEditor.vue';
import { avatarColor } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import useTheme from '@/composables/useTheme';

export type OfficeKind = 'docx' | 'xlsx';

const props = defineProps<{
  kind: OfficeKind;
  fileId: string;
  userId: string;
  /** Contenu du fichier enregistré, déchiffré. */
  bytes: Uint8Array;
  fileName: string;
  canWrite: boolean;
  /** Session en direct possible (fichier de space ou de salon). */
  collaborative: boolean;
  kekAt: (keyVersion: number) => Promise<CryptoKey>;
  keyVersion: () => number;
  displayName: (userId: string) => string;
  /**
   * Chiffre et remplace le fichier, rend l'identifiant de la version écrite ; rejette avec
   * `code: 'file_changed'` s'il a changé ailleurs.
   */
  saveFile: (bytes: Uint8Array) => Promise<string | null>;
  /** Un autre participant a enregistré cette version : c'est elle que le prochain enregistrement remplace. */
  onPeerSaved?: (blobId: string) => void;
}>();

const emit = defineEmits<{
  (e: 'status', status: DocEditorStatus): void;
  /** Le fichier a été enregistré ailleurs entre-temps : nos modifications ne l'ont pas écrasé. */
  (e: 'conflict'): void;
  /** À recharger : la session suit une autre version du fichier. */
  (e: 'reload'): void;
  (e: 'error', message: string): void;
}>();

const toast = useToast();
const { resolvedTheme } = useTheme();

const wordEditor = ref<WordHandle | null>(null);
const sheetEditor = ref<SheetHandle | null>(null);
const handle = (): WordHandle | SheetHandle | null => (props.kind === 'docx' ? wordEditor.value : sheetEditor.value);
const opened = ref(false);
const canWrite = ref(props.canWrite);
const saving = ref(false);
const blocked = ref(false); // conflit : plus d'enregistrement automatique
/** Modifications vues (locales ou d'un pair) et dernière valeur enregistrée. */
const changes = ref(0);
const savedAt = ref(0);
const dirty = computed(() => changes.value !== savedAt.value);

const doc = new Y.Doc();
const session = shallowRef<DocSession | null>(null);
let collab: { destroy: () => void } | null = null;
/** Ce poste est parti du fichier enregistré : c'est lui qui initialise la salle. */
let creator = false;
let destroyed = false;

const synced = computed(() => (session.value ? session.value.synced.value : opened.value));
const live = computed(() => session.value?.live.value ?? false);
const isSaver = computed(() => session.value?.isSaver.value ?? true);
const editable = computed(() => opened.value && canWrite.value && !blocked.value);
const canSave = computed(() => canWrite.value && isSaver.value && !blocked.value);

// Couleurs de Synco (style.css) : des références aux variables, pas des valeurs, pour que l'éditeur suive la
// palette et le thème choisis sans être recréé. L'éditeur les pose en `--dve-*` sur son élément.
const SYNCO_THEME: Partial<EditorTheme> = {
  background: 'var(--bg)',
  foreground: 'var(--text)',
  card: 'var(--bg)',
  cardForeground: 'var(--text)',
  popover: 'var(--bg)',
  popoverForeground: 'var(--text)',
  primary: 'var(--primary)',
  primaryForeground: 'var(--white)',
  primaryInk: 'var(--primary)',
  secondary: 'var(--bg2)',
  secondaryForeground: 'var(--text)',
  muted: 'var(--surface-sunken)',
  mutedForeground: 'var(--text2)',
  accent: 'rgba(var(--primary-rgb), 0.14)',
  accentForeground: 'var(--text)',
  destructive: '#ef4444',
  destructiveForeground: 'var(--white)',
  border: 'var(--border-color)',
  input: 'var(--border-color)',
  ring: 'var(--primary)',
  radius: '8px',
};

// Ouvrir, Partager : Synco s'en charge (fichiers des espaces, droits du dossier). Objet stable : l'éditeur
// ne le réapplique que quand son identité change.
const customization: WordCustomization = { capabilities: { open: false, share: false } };
const excelCustomization: ExcelCustomization = { capabilities: { open: false, share: false } };

const storage: DocumentStorage = {
  // Fichier > Enregistrer, Ctrl+S dans l'éditeur.
  save: async () => {
    if (!canWrite.value) throw new Error("Vous n'avez pas le droit de modifier ce document.");
    if (!(await save())) throw new Error("Le document n'a pas pu être enregistré.");
  },
  readRecovery: async () => undefined,
  writeRecovery: async () => {},
  clearRecovery: async () => {},
};

function onDocumentChange() {
  if (opened.value) changes.value += 1;
}

function onDocumentError(error: unknown) {
  console.error('[OfficeEditor] lecture du document', error instanceof Error ? error.name : 'erreur');
  emit('error', props.kind === 'docx' ? "Ce document Word n'a pas pu être lu par l'éditeur." : "Ce classeur Excel n'a pas pu être lu par l'éditeur.");
}

/** Identifiant de version annoncé par un pair (message chiffré, mais vérifié quand même). */
const BLOB_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Empreinte de l'état Yjs : deux postes au même état ont la même. */
async function fingerprint(): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(Y.encodeStateVector(doc))));
  return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

// ── Enregistrement ───────────────────────────────────────────────────────────

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let dirtySince = 0;
const SAVE_IDLE_MS = 1500;
const SAVE_MAX_MS = 10_000;

watch([changes, canSave], () => {
  if (!dirty.value || !canSave.value) {
    if (!dirty.value) dirtySince = 0;
    return;
  }
  dirtySince ||= Date.now();
  if (saveTimer) clearTimeout(saveTimer);
  const wait = Math.max(0, Math.min(SAVE_IDLE_MS, dirtySince + SAVE_MAX_MS - Date.now()));
  saveTimer = setTimeout(() => { saveTimer = null; void save(); }, wait);
});

let pending: Promise<boolean> | null = null;

/** Un enregistrement à la fois : un appel pendant l'envoi (Ctrl+S, minuteur) attend le même. */
function save(): Promise<boolean> {
  pending ??= writeFile().finally(() => { pending = null; });
  return pending;
}

async function writeFile(): Promise<boolean> {
  const editor = handle();
  if (!editor || !opened.value || !canWrite.value || blocked.value) return false;
  if (!dirty.value) return true;
  saving.value = true;
  const at = changes.value;
  try {
    const fp = session.value ? await fingerprint() : '';
    const bytes = await editor.element.saveBytes();
    const blobId = await props.saveFile(bytes);
    savedAt.value = at;
    dirtySince = 0;
    if (changes.value === at) editor.markClean();
    if (session.value) void session.value.announceSaved(blobId && BLOB_ID.test(blobId) ? `${fp}:${blobId}` : fp);
    return true;
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code === 'file_changed') {
      blocked.value = true;
      emit('conflict');
    } else {
      console.error('[OfficeEditor] enregistrement', err instanceof Error ? err.name : 'erreur');
      toast.show(err instanceof Error && err.message ? err.message : "Le document n'a pas pu être enregistré.", 'error');
    }
    return false;
  } finally {
    saving.value = false;
    // Une modification pendant l'envoi : nouvel essai au prochain passage du minuteur.
    if (dirty.value && canSave.value && !saveTimer) saveTimer = setTimeout(() => { saveTimer = null; void save(); }, SAVE_IDLE_MS);
  }
}

// ── Ouverture et session ─────────────────────────────────────────────────────

function whenSynced(s: DocSession): Promise<void> {
  if (s.synced.value) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = watch(s.synced, (v) => { if (v) { stop(); resolve(); } });
  });
}

function docSessionFactory(made: { session: DocSession | null }, presence: (raw: Record<string, unknown>) => object): ProviderFactory {
  return (ctx) => {
    const docSession = useDocSession({
      fileId: props.fileId,
      userId: props.userId,
      doc: ctx.doc,
      awareness: ctx.awareness,
      collaborative: true,
      ooxmlPresence: presence,
      // Le contenu vient de l'éditeur (paquet chargé) au démarrage de la collaboration.
      seed: async () => {
        creator = true;
        return crypto.getRandomValues(new Uint32Array(1))[0]!;
      },
      kekAt: props.kekAt,
      keyVersion: props.keyVersion,
      displayName: props.displayName,
      colorOf: (id) => avatarColor(props.displayName(id)),
      // Le serveur fait foi pendant la session (rôle changé, accès au dossier retiré…).
      onCanWrite: (v) => { canWrite.value = v; },
      onEvicted: (reason) => {
        canWrite.value = false;
        toast.show(reason === 'deleted' ? 'Ce document a été supprimé.' : "Vous n'avez plus accès à ce document.", 'warning');
      },
      onFailure: (message) => toast.show(message, 'warning'),
      onDiverged: () => emit('reload'),
      save: async () => { await save(); },
      isDirty: () => dirty.value,
      onPeerSaved: (saved) => {
        const [fp, blobId] = saved.split(':', 2);
        if (blobId && BLOB_ID.test(blobId)) props.onPeerSaved?.(blobId);
        void fingerprint().then((mine) => {
          if (mine !== fp) return;
          savedAt.value = changes.value;
          handle()?.markClean();
        });
      },
    });
    made.session = docSession;
    return docSessionProvider(docSession);
  };
}

function sessionOptions(provider: ProviderFactory): SessionOptions {
  return {
    roomId: props.fileId,
    doc,
    user: { name: props.displayName(props.userId), color: avatarColor(props.displayName(props.userId)), role: 'collaborator' },
    // La salle s'ouvre quand le document a une base (état d'un pair, ou le fichier) : jamais sur un délai.
    syncGraceMs: 24 * 3600_000,
    connectionTimeoutMs: 120_000,
    // Départ géré par Synco (leave : envoi des dernières modifications, enregistrement).
    teardown: false,
    provider,
  };
}

/** Rejoint la salle chiffrée, puis y fait entrer l'éditeur une fois le document de base reçu. */
async function startCollaboration(): Promise<void> {
  const made: { session: DocSession | null } = { session: null };
  if (props.kind === 'docx') {
    const editor = wordEditor.value;
    // Word ne publie que l'identité : aucune charge n'est retenue.
    const s = createCollabSession(sessionOptions(docSessionFactory(made, () => ({}))));
    collab = s;
    if (!made.session) return;
    session.value = made.session;
    await whenSynced(made.session);
    if (destroyed || !editor) return;
    editor.element.startYjsCollaboration(s, { documentId: props.fileId, initializeIfEmpty: creator });
  } else {
    const editor = sheetEditor.value;
    // Excel publie la sélection (feuille, plage) : validée par l'éditeur avant d'être retenue.
    const s = createCollabSession<XlsxPresence>({
      ...sessionOptions(docSessionFactory(made, sanitizeXlsxPresence)),
      sanitizePayload: sanitizeXlsxPresence,
    });
    collab = s;
    if (!made.session) return;
    session.value = made.session;
    await whenSynced(made.session);
    if (destroyed || !editor) return;
    await editor.element.startCollaboration({ session: s });
  }
}

onMounted(async () => {
  const editor = handle();
  if (!editor) return;
  // Avant tout chargement : aucune macro d'un fichier ne s'exécute dans Synco.
  editor.element.setAttribute('disable-macros', '');
  try {
    await editor.load(props.bytes, props.fileName);
  } catch (err) {
    onDocumentError(err);
    return;
  }
  if (destroyed) return;
  if (props.collaborative) {
    try {
      await startCollaboration();
    } catch (err) {
      console.error('[OfficeEditor] collaboration', err instanceof Error ? err.name : 'erreur');
      toast.show("La modification à plusieurs n'a pas pu démarrer : le document s'ouvre pour vous seul.", 'warning');
      session.value?.stop();
      session.value = null;
      collab?.destroy();
      collab = null;
    }
    if (destroyed) return;
  }
  // Référence : le document tel que chargé (ou repris de la salle), pas encore modifié par ce poste.
  editor.markClean();
  opened.value = true;
});

watch(() => props.canWrite, (v) => { if (!session.value?.ready.value) canWrite.value = v; });

watch(
  () => ({ synced: synced.value, canWrite: canWrite.value, live: live.value, peerCount: session.value?.peers.value.size ?? 0, isSaver: isSaver.value, saving: saving.value, dirty: dirty.value }),
  (st) => emit('status', st),
  { immediate: true },
);

/**
 * Fermeture : les dernières modifications partent, puis l'enregistreur écrit le fichier. Rend `true` si rien
 * de ce qu'on a fait ne reste sans enregistrement (ou si un autre participant s'en charge).
 */
async function leave(): Promise<boolean> {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  const s = session.value;
  const othersWillSave = !!s?.live.value && !s.isSaver.value;
  if (s) await s.leave();
  if (othersWillSave || !canWrite.value || !dirty.value) return true;
  return save();
}

async function saveNow(): Promise<void> {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!canWrite.value) return;
  if (!isSaver.value) return void toast.show('Le document est enregistré automatiquement par un autre participant.', 'info');
  if (await save()) toast.show('Document enregistré', 'success');
}

defineExpose({ leave, saveNow });

onBeforeUnmount(() => {
  destroyed = true;
  if (saveTimer) clearTimeout(saveTimer);
  try { handle()?.element.stopCollaboration(); } catch { /* déjà arrêtée */ }
  collab?.destroy();
  session.value?.stop();
  doc.destroy();
});
</script>

<style scoped>
/*
 * Jetons internes de l'éditeur, posés sur son :host : les styles de la page l'emportent. Les icônes du ruban
 * prennent le vert de Synco au lieu des bleus et violets d'Office ; le rouge et l'orange gardent leur sens.
 */
.office-editor :deep(docx-editor),
.office-editor :deep(xlsx-editor) {
  --office-accent: var(--primary);
  --office-info: var(--primary);
}
</style>

