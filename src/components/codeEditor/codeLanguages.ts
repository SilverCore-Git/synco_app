// Langage, fins de ligne et indentation d'un fichier texte ouvert dans CodeEditor.vue.
//
// Les fonctions de détection sont pures (testées dans codeLanguages.test.ts). Les grammaires CodeMirror ne sont
// chargées qu'à l'ouverture d'un fichier du langage concerné : chaque `import()` donne son propre chunk.

import type { StreamParser } from '@codemirror/language';
import type { Extension } from '@codemirror/state';

export type CodeLanguageId =
  | 'json' | 'xml' | 'javascript' | 'jsx' | 'typescript' | 'tsx' | 'yaml' | 'ini' | 'toml'
  | 'html' | 'vue' | 'css' | 'scss' | 'python' | 'java' | 'cpp' | 'csharp' | 'php' | 'go'
  | 'rust' | 'ruby' | 'shell' | 'sql' | 'markdown' | 'plaintext';

const BY_EXTENSION: Record<string, CodeLanguageId> = {
  json: 'json',
  xml: 'xml',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript',
  jsx: 'jsx',
  ts: 'typescript', mts: 'typescript', cts: 'typescript',
  tsx: 'tsx',
  yml: 'yaml', yaml: 'yaml',
  ini: 'ini',
  toml: 'toml',
  html: 'html', htm: 'html',
  vue: 'vue',
  css: 'css',
  scss: 'scss',
  py: 'python',
  java: 'java',
  c: 'cpp', h: 'cpp', cpp: 'cpp', hpp: 'cpp', cc: 'cpp',
  cs: 'csharp',
  php: 'php',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  sh: 'shell', bash: 'shell',
  sql: 'sql',
  md: 'markdown', markdown: 'markdown',
};

// L'extension prime : le navigateur donne souvent un mimeType faux ou vide à l'envoi (.ts en video/mp2t).
export const codeLanguageOf = (mimeType: string, filename: string): CodeLanguageId => {
  const dot = filename.lastIndexOf('.');
  const ext = dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
  const byExt = BY_EXTENSION[ext];
  if (byExt) return byExt;

  const mime = mimeType.toLowerCase();
  if (mime === 'application/json') return 'json';
  if (mime === 'application/xml' || mime === 'text/xml') return 'xml';
  if (mime === 'application/javascript' || mime === 'application/x-javascript' || mime === 'text/javascript') return 'javascript';
  if (mime === 'application/x-sh' || mime === 'text/x-sh') return 'shell';
  if (mime.includes('sql')) return 'sql';
  if (mime === 'text/html') return 'html';
  if (mime === 'text/css') return 'css';
  return 'plaintext';
};

// Langages sans grammaire Lezer officielle : anciens modes CodeMirror 5, via StreamLanguage.
const legacy = async (load: () => Promise<StreamParser<unknown>>): Promise<Extension> => {
  const [{ StreamLanguage }, mode] = await Promise.all([import('@codemirror/language'), load()]);
  return StreamLanguage.define(mode);
};

const LOADERS: Record<Exclude<CodeLanguageId, 'plaintext'>, () => Promise<Extension>> = {
  json: async () => (await import('@codemirror/lang-json')).json(),
  xml: async () => (await import('@codemirror/lang-xml')).xml(),
  javascript: async () => (await import('@codemirror/lang-javascript')).javascript(),
  jsx: async () => (await import('@codemirror/lang-javascript')).javascript({ jsx: true }),
  typescript: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
  tsx: async () => (await import('@codemirror/lang-javascript')).javascript({ jsx: true, typescript: true }),
  yaml: async () => (await import('@codemirror/lang-yaml')).yaml(),
  ini: () => legacy(async () => (await import('@codemirror/legacy-modes/mode/properties')).properties),
  toml: () => legacy(async () => (await import('@codemirror/legacy-modes/mode/toml')).toml),
  html: async () => (await import('@codemirror/lang-html')).html(),
  vue: async () => (await import('@codemirror/lang-vue')).vue(),
  css: async () => (await import('@codemirror/lang-css')).css(),
  scss: async () => (await import('@codemirror/lang-sass')).sass({ indented: false }),
  python: async () => (await import('@codemirror/lang-python')).python(),
  java: async () => (await import('@codemirror/lang-java')).java(),
  cpp: async () => (await import('@codemirror/lang-cpp')).cpp(),
  csharp: () => legacy(async () => (await import('@codemirror/legacy-modes/mode/clike')).csharp),
  php: async () => (await import('@codemirror/lang-php')).php(),
  go: async () => (await import('@codemirror/lang-go')).go(),
  rust: async () => (await import('@codemirror/lang-rust')).rust(),
  ruby: () => legacy(async () => (await import('@codemirror/legacy-modes/mode/ruby')).ruby),
  shell: () => legacy(async () => (await import('@codemirror/legacy-modes/mode/shell')).shell),
  sql: async () => (await import('@codemirror/lang-sql')).sql(),
  markdown: async () => (await import('@codemirror/lang-markdown')).markdown(),
};

// Validation JSON (erreurs de syntaxe soulignées), le seul diagnostic proposé.
const loadJsonLint = async (): Promise<Extension> => {
  const [{ jsonParseLinter }, { linter, lintGutter }] = await Promise.all([
    import('@codemirror/lang-json'),
    import('@codemirror/lint'),
  ]);
  return [linter(jsonParseLinter(), { delay: 300 }), lintGutter()];
};

export const loadCodeLanguage = async (id: CodeLanguageId): Promise<Extension> => {
  if (id === 'plaintext') return [];
  const support = await LOADERS[id]();
  return id === 'json' ? [support, await loadJsonLint()] : support;
};

export type LineSeparator = '\n' | '\r\n';

// CodeMirror découpe sur \n, \r\n et \r, puis rend le texte en \n : un fichier Windows serait réenregistré en LF à
// la première frappe. On retient la fin de ligne majoritaire (comme Monaco) pour la rendre à l'enregistrement.
export const detectLineSeparator = (text: string): LineSeparator => {
  let crlf = 0;
  let lf = 0;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    if (i > 0 && text.charCodeAt(i - 1) === 13) crlf++;
    else lf++;
  }
  return crlf > lf ? '\r\n' : '\n';
};

// Unité d'indentation du fichier : tabulation si la majorité des lignes indentées en commencent une ; sinon 4 espaces
// si presque tous les retraits pairs sont multiples de 4, et 2 espaces dans les autres cas (fichier sans indentation
// compris). Les retraits impairs (« * » d'un bloc JSDoc, alignements) sont ignorés.
export const detectIndentUnit = (text: string): string => {
  let tabs = 0;
  let even = 0;
  let byFour = 0;
  for (const line of text.split(/\r\n|\r|\n/, 2000)) {
    if (line.startsWith('\t')) { tabs++; continue; }
    const width = /^( +)\S/.exec(line)?.[1]!.length ?? 0;
    if (!width || width % 2) continue;
    even++;
    if (width % 4 === 0) byFour++;
  }
  if (tabs > even) return '\t';
  return even && byFour >= even * 0.9 ? '    ' : '  ';
};
