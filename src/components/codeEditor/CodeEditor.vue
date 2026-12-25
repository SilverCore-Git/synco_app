<template>
  <div class="flex w-full h-full overflow-hidden">
    <div ref="host" class="code-editor flex-1 min-w-0" />
    <!-- Glisse depuis la droite comme les autres barres latérales ; coupé avec les animations. -->
    <Transition name="code-panel-slide" :css="animationsEnabled">
      <CodeSidePanel
        v-if="panel"
        :mode="panel"
        :has-symbols="hasSymbols"
        :symbols="panelData.symbols"
        :stats="panelData.stats"
        :language="CODE_LANGUAGE_LABELS[languageId]"
        :can-write="!readOnly"
        :info="info"
        @update:mode="emit('update:panel', $event)"
        @close="emit('update:panel', null)"
        @go="goTo"
      />
    </Transition>
  </div>
</template>

<script setup lang="ts">
// Éditeur des fichiers texte et code de FileViewer (CodeMirror 6). Chargé à la demande, avec la grammaire du
// langage ouvert seulement (codeLanguages.ts).
//
// Couleurs : variables de style.css pour l'interface, palette --hl-* de DocEditor pour les jetons ; l'éditeur suit
// donc le thème clair ou sombre sans reconfiguration.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  HighlightStyle, bracketMatching, ensureSyntaxTree, foldGutter, foldKeymap, indentOnInput, indentUnit, syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import { lintKeymap } from '@codemirror/lint';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState, Transaction, type Extension, type Text } from '@codemirror/state';
import {
  EditorView, crosshairCursor, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, keymap, lineNumbers, rectangularSelection,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { codeLanguageOf, detectIndentUnit, detectLineSeparator, loadCodeLanguage, type CodeLanguageId, type LineSeparator } from './codeLanguages';
import { CODE_LANGUAGE_LABELS, codeSymbols, codeTextStats, type CodeSymbol, type CodeTextStats } from './codeOutline';
import CodeSidePanel, { type CodePanelMode } from './CodeSidePanel.vue';
import type { PanelFileInfo } from '@/components/collab/panelFormat';
import useMotion from '@/composables/useMotion';

const props = defineProps<{
  modelValue: string;
  filename: string;
  mimeType: string;
  readOnly?: boolean;
  /** Barre latérale ouverte (symboles, informations), ou null. */
  panel?: CodePanelMode | null;
  info?: PanelFileInfo;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string]; 'update:panel': [panel: CodePanelMode | null] }>();
const { animationsEnabled } = useMotion();

const host = ref<HTMLDivElement | null>(null);
let view: EditorView | null = null;
// Dernier texte émis : distingue un écho de v-model d'un vrai remplacement venu du parent (rechargement).
let lastValue = props.modelValue;
let separator: LineSeparator = detectLineSeparator(props.modelValue);

const language = new Compartment();
const readOnly = new Compartment();
const indentation = new Compartment();
// Remplacement venu du parent : ni renvoyé par v-model (un fichier aux fins de ligne mixtes serait marqué modifié),
// ni annulable par Ctrl+Z.
const fromParent = Annotation.define<boolean>();

// Texte rendu au parent, avec la fin de ligne d'origine du fichier.
const serialize = (doc: Text) => (separator === '\n' ? doc.toString() : doc.toJSON().join(separator));

const PHRASES: Record<string, string> = {
  'Find': 'Rechercher',
  'Replace': 'Remplacer',
  'next': 'suivant',
  'previous': 'précédent',
  'all': 'tout',
  'match case': 'respecter la casse',
  'by word': 'mot entier',
  'regexp': 'expression régulière',
  'replace': 'remplacer',
  'replace all': 'tout remplacer',
  'close': 'fermer',
  'current match': 'résultat courant',
  'on line': 'à la ligne',
  'replaced match on line $': 'résultat remplacé à la ligne $',
  'replaced $ matches': '$ résultats remplacés',
  'Go to line': 'Aller à la ligne',
  'go': 'aller',
  'Folded lines': 'Lignes repliées',
  'Unfolded lines': 'Lignes dépliées',
  'to': 'à',
  'folded code': 'code replié',
  'unfold': 'déplier',
  'Fold line': 'Replier la ligne',
  'Unfold line': 'Déplier la ligne',
  'Diagnostics': 'Diagnostics',
  'No diagnostics': 'Aucun diagnostic',
  'Selection deleted': 'Sélection supprimée',
  'Control character': 'Caractère de contrôle',
};

const highlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--hl-comment)', fontStyle: 'italic' },
  { tag: [t.meta, t.processingInstruction], color: 'var(--hl-comment)' },
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier, t.self],
    color: 'var(--hl-keyword)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character, t.escape], color: 'var(--hl-string)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: 'var(--hl-number)' },
  { tag: [t.propertyName, t.attributeName], color: 'var(--hl-attr)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))],
    color: 'var(--hl-title)' },
  { tag: [t.typeName, t.className, t.namespace, t.labelName, t.standard(t.variableName)], color: 'var(--hl-type)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--hl-tag)' },
  { tag: t.heading, color: 'var(--hl-title)', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: 'var(--hl-string)', textDecoration: 'underline' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: 'bold' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.inserted, color: 'var(--hl-add)' },
  { tag: t.deleted, color: 'var(--hl-del)' },
  { tag: t.invalid, color: 'var(--hl-del)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '14px', color: 'var(--text)', backgroundColor: 'var(--bg)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', lineHeight: '1.5' },
  '.cm-content': { padding: '16px 0', caretColor: 'var(--primary)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--primary)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg)', color: 'var(--text2)', border: 'none', borderRight: '1px solid var(--border-color)',
  },
  '.cm-activeLine': { backgroundColor: 'rgba(var(--primary-rgb), 0.06)' },
  '.cm-activeLineGutter': { backgroundColor: 'rgba(var(--primary-rgb), 0.1)', color: 'var(--text)' },
  '.cm-selectionBackground': { backgroundColor: 'rgba(var(--primary-rgb), 0.2) !important' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    backgroundColor: 'rgba(var(--primary-rgb), 0.3) !important',
  },
  '.cm-selectionMatch': { backgroundColor: 'rgba(var(--primary-rgb), 0.15)' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'rgba(var(--primary-rgb), 0.25)', outline: 'none' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'rgba(248, 81, 73, 0.25)' },
  '.cm-searchMatch': { backgroundColor: 'rgba(245, 158, 11, 0.25)', outline: '1px solid rgba(245, 158, 11, 0.5)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(245, 158, 11, 0.5)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--bg2)', border: '1px solid var(--border-color)', color: 'var(--text2)' },
  '.cm-tooltip': { backgroundColor: 'var(--bg2)', border: '1px solid var(--border-color)', color: 'var(--text)' },
  '.cm-panels': { backgroundColor: 'var(--bg2)', color: 'var(--text)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border-color)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border-color)' },
  '.cm-panel.cm-search': { padding: '6px 8px' },
  '.cm-panel.cm-search label': { color: 'var(--text2)', fontSize: '12px' },
  '.cm-textfield': {
    backgroundColor: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border-color)', borderRadius: '6px',
  },
  '.cm-button': {
    backgroundImage: 'none', backgroundColor: 'var(--bg)', color: 'var(--text)',
    border: '1px solid var(--border-color)', borderRadius: '6px',
  },
  '.cm-panel button[name=close]': { color: 'var(--text2)' },
});

const readOnlyExtension = (value: boolean): Extension => EditorState.readOnly.of(value);
const indentExtension = (text: string): Extension => {
  const unit = detectIndentUnit(text);
  return [indentUnit.of(unit), EditorState.tabSize.of(unit === '\t' ? 4 : unit.length)];
};

// Une requête de langage peut arriver après une autre (renommage) : seule la dernière est appliquée.
let languageRequest = 0;
const applyLanguage = async () => {
  const request = ++languageRequest;
  try {
    const support = await loadCodeLanguage(codeLanguageOf(props.mimeType, props.filename));
    if (request === languageRequest) view?.dispatch({ effects: language.reconfigure(support) });
  } catch (err) {
    // Chunk introuvable (déploiement entre-temps, hors ligne) : le fichier reste éditable, en texte brut.
    console.error('[CodeEditor] chargement du langage', err);
  }
};

onMounted(() => {
  if (!host.value) return;
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        EditorState.phrases.of(PHRASES),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...lintKeymap,
          indentWithTab,
        ]),
        syntaxHighlighting(highlight),
        theme,
        language.of([]),
        readOnly.of(readOnlyExtension(!!props.readOnly)),
        indentation.of(indentExtension(props.modelValue)),
        EditorView.updateListener.of((update) => {
          if (props.panel && (update.docChanged || syntaxTree(update.state) !== syntaxTree(update.startState))) schedulePanel();
          if (!update.docChanged || update.transactions.some((tr) => tr.annotation(fromParent))) return;
          lastValue = serialize(update.state.doc);
          emit('update:modelValue', lastValue);
        }),
      ],
    }),
  });
  void applyLanguage();
  if (props.panel) computePanel();
});

watch(() => props.modelValue, (value) => {
  if (!view || value === lastValue) return;
  // Contenu remplacé par le parent (fichier rechargé) : nouveau document, fin de ligne et indentation relues.
  lastValue = value;
  separator = detectLineSeparator(value);
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: value },
    effects: indentation.reconfigure(indentExtension(value)),
    annotations: [fromParent.of(true), Transaction.addToHistory.of(false)],
  });
});

watch(() => props.readOnly, (value) => {
  view?.dispatch({ effects: readOnly.reconfigure(readOnlyExtension(!!value)) });
});

watch(() => [props.filename, props.mimeType], () => void applyLanguage());

// ── Barre latérale ────────────────────────────────────────────────────────────
// Langages à grammaire Lezer qui déclarent fonctions, classes et types (les anciens modes n'ont pas d'arbre).
const SYMBOL_LANGUAGES = new Set<CodeLanguageId>(['javascript', 'jsx', 'typescript', 'tsx', 'python', 'java', 'cpp', 'php', 'go', 'rust']);
const languageId = computed(() => codeLanguageOf(props.mimeType, props.filename));
const hasSymbols = computed(() => SYMBOL_LANGUAGES.has(languageId.value));
const panelData = shallowRef<{ symbols: CodeSymbol[]; stats: CodeTextStats }>({ symbols: [], stats: codeTextStats('') });
let panelTimer: ReturnType<typeof setTimeout> | null = null;

const computePanel = () => {
  panelTimer = null;
  if (!view || !props.panel) return;
  const state = view.state;
  // Arbre complet si l'analyse tient en 50 ms, sinon ce qui est déjà analysé (le reste suit à la mise à jour).
  const tree = hasSymbols.value ? ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state) : null;
  panelData.value = {
    symbols: tree ? codeSymbols(tree, state.doc) : [],
    stats: codeTextStats(serialize(state.doc)),
  };
};
function schedulePanel(): void {
  if (!panelTimer) panelTimer = setTimeout(computePanel, 250);
}
watch(() => props.panel, (mode) => { if (mode) computePanel(); });

/** Un symbole cliqué : curseur sur son nom, ligne au milieu de la vue. */
const goTo = (position: number) => {
  if (!view) return;
  const pos = Math.min(position, view.state.doc.length);
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  view.focus();
};

onBeforeUnmount(() => {
  if (panelTimer) clearTimeout(panelTimer);
  languageRequest++;
  view?.destroy();
  view = null;
});
</script>

<style>
/* Couleurs des jetons : mêmes valeurs que les blocs de code de DocEditor.vue. Sombre par défaut, clair pour le
   thème clair. */
.code-editor {
  --hl-comment: #8b949e;
  --hl-keyword: #ff7b72;
  --hl-string: #a5d6ff;
  --hl-number: #79c0ff;
  --hl-title: #d2a8ff;
  --hl-type: #ffa657;
  --hl-tag: #7ee787;
  --hl-attr: #79c0ff;
  --hl-add: #aff5b4;
  --hl-del: #ffa198;
  height: 100%;
  overflow: hidden;
}
.code-panel-slide-enter-active,
.code-panel-slide-leave-active { transition: width 0.34s cubic-bezier(0.32, 0.72, 0, 1); }
.code-panel-slide-enter-from,
.code-panel-slide-leave-to { width: 0 !important; }
body.light .code-editor {
  --hl-comment: #6e7781;
  --hl-keyword: #cf222e;
  --hl-string: #0a3069;
  --hl-number: #0550ae;
  --hl-title: #8250df;
  --hl-type: #953800;
  --hl-tag: #116329;
  --hl-attr: #0550ae;
  --hl-add: #116329;
  --hl-del: #82071e;
}
</style>
