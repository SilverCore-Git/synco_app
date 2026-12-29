/**
 * Coloration des blocs de code de l'éditeur Markdown (DocEditor.vue) : lowlight (highlight.js) avec les langages
 * courants, la liste proposée dans le sélecteur du bloc et la détection automatique quand aucun langage n'est choisi.
 */
import { common, createLowlight } from 'lowlight';

export const lowlight = createLowlight(common);

/** Langages proposés, par nom highlight.js, avec leur libellé. */
export const CODE_LANGUAGES: ReadonlyArray<{ value: string; label: string }> = [
    { value: 'plaintext', label: 'Texte brut' },
    { value: 'bash', label: 'Bash' },
    { value: 'c', label: 'C' },
    { value: 'cpp', label: 'C++' },
    { value: 'csharp', label: 'C#' },
    { value: 'css', label: 'CSS' },
    { value: 'diff', label: 'Diff' },
    { value: 'go', label: 'Go' },
    { value: 'graphql', label: 'GraphQL' },
    { value: 'xml', label: 'HTML / XML' },
    { value: 'ini', label: 'INI / TOML' },
    { value: 'java', label: 'Java' },
    { value: 'javascript', label: 'JavaScript' },
    { value: 'json', label: 'JSON' },
    { value: 'kotlin', label: 'Kotlin' },
    { value: 'less', label: 'Less' },
    { value: 'lua', label: 'Lua' },
    { value: 'makefile', label: 'Makefile' },
    { value: 'markdown', label: 'Markdown' },
    { value: 'objectivec', label: 'Objective-C' },
    { value: 'perl', label: 'Perl' },
    { value: 'php', label: 'PHP' },
    { value: 'python', label: 'Python' },
    { value: 'r', label: 'R' },
    { value: 'ruby', label: 'Ruby' },
    { value: 'rust', label: 'Rust' },
    { value: 'scss', label: 'SCSS' },
    { value: 'shell', label: 'Session shell' },
    { value: 'sql', label: 'SQL' },
    { value: 'swift', label: 'Swift' },
    { value: 'typescript', label: 'TypeScript' },
    { value: 'vbnet', label: 'VB.NET' },
    { value: 'yaml', label: 'YAML' },
];

const LABELS = new Map(CODE_LANGUAGES.map((l) => [l.value, l.label]));

/** Alias courants des blocs ```ts, ```py… vers le nom du sélecteur. */
const ALIASES: Record<string, string> = {
    ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', node: 'javascript',
    py: 'python', gyp: 'python',
    sh: 'bash', zsh: 'bash', console: 'shell',
    yml: 'yaml', md: 'markdown', mkdown: 'markdown',
    html: 'xml', xhtml: 'xml', svg: 'xml', vue: 'xml',
    'c++': 'cpp', cc: 'cpp', hpp: 'cpp', h: 'c',
    cs: 'csharp', 'c#': 'csharp', rs: 'rust', kt: 'kotlin', kts: 'kotlin', rb: 'ruby', golang: 'go',
    toml: 'ini', patch: 'diff', mk: 'makefile', text: 'plaintext', txt: 'plaintext', plain: 'plaintext',
    objc: 'objectivec', pl: 'perl', gql: 'graphql',
};

/** Nom du sélecteur pour l'attribut `language` du bloc (alias résolus, casse ignorée) ; '' si aucun. */
export function canonicalLanguage(language: unknown): string {
    if (typeof language !== 'string') return '';
    const l = language.trim().toLowerCase();
    if (!l) return '';
    return ALIASES[l] ?? l;
}

/** Libellé d'un langage (le nom tel quel s'il n'est pas dans la liste). */
export const languageLabel = (language: string): string => LABELS.get(language) ?? language;

/**
 * Langages candidats à la détection : les courants seulement. Les rares (VB.NET, Perl, R…) « gagnent » sur du SQL ou
 * du shell ; ils restent au choix dans le sélecteur.
 */
const DETECT_SUBSET = [
    'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'go', 'java', 'javascript', 'json', 'kotlin', 'markdown',
    'php', 'python', 'ruby', 'rust', 'scss', 'sql', 'swift', 'typescript', 'xml', 'yaml',
];

/** Langage le plus probable du code, ou null si rien ne ressort (trop court, prose…). */
export function detectLanguage(code: string): string | null {
    if (code.trim().length < 8) return null;
    const tree = lowlight.highlightAuto(code, { subset: DETECT_SUBSET });
    const language = tree.data?.language;
    const relevance = tree.data?.relevance ?? 0;
    return language && relevance >= 3 ? language : null;
}

/**
 * lowlight pour l'extension de bloc de code : sans langage choisi, la coloration suit la même détection que le
 * sélecteur (mêmes candidats, même seuil), pour que le libellé « Automatique (…) » et les couleurs concordent.
 */
export const editorLowlight: typeof lowlight = {
    ...lowlight,
    highlightAuto: (code, options) => {
        const tree = lowlight.highlightAuto(code, { subset: DETECT_SUBSET, ...options });
        return code.trim().length >= 8 && (tree.data?.relevance ?? 0) >= 3 ? tree : lowlight.highlight('plaintext', code);
    },
};
