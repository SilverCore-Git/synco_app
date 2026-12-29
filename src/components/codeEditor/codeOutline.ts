// Barre latérale des fichiers texte et code : symboles (fonctions, classes, types…) lus dans l'arbre syntaxique de
// CodeMirror, et statistiques du texte. Fonctions pures, calculées sur l'appareil.
//
// Les grammaires Lezer nomment leurs nœuds chacune à sa façon (FunctionDeclaration en JavaScript, FunctionDefinition
// en Python, FunctionItem en Rust, FunctionDecl en Go…) : on reconnaît les déclarations par leur nom de nœud, puis
// on prend le premier identifiant qu'elles contiennent, sans entrer dans les paramètres ni le corps.

import type { Text } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { detectIndentUnit, type CodeLanguageId } from './codeLanguages';

export type CodeSymbolKind = 'function' | 'class' | 'type' | 'module';

export interface CodeSymbol {
  name: string;
  kind: CodeSymbolKind;
  /** Ligne de la déclaration, à partir de 1. */
  line: number;
  /** Position du nom dans le document. */
  from: number;
  /** Profondeur d'imbrication parmi les symboles (méthode d'une classe : 1). */
  depth: number;
}

const MAX_SYMBOLS = 500;

const DECLARATION = /^(?:(Function|Method|Constructor|Class|Interface|TypeAlias|Enum|Struct|Trait|Impl|Mod|Module|Namespace|Union|Object)(?:Declaration|Definition|Item|Decl|Specifier))$|^TypeSpec$/;
const NAME_NODES = new Set([
  'VariableDefinition', 'PropertyDefinition', 'TypeDefinition', 'Definition', 'DefName', 'VariableName', 'Identifier',
  'TypeIdentifier', 'BoundIdentifier', 'FieldIdentifier', 'FieldName', 'Name', 'PropertyName',
  'QualifiedIdentifier', 'DestructorName', 'ScopedTypeIdentifier',
]);
// Ce que l'on ne fouille pas pour trouver le nom : paramètres, corps, valeurs, annotations de type.
const SKIP = /(Body|Block|List|Params|Parameters|Arguments|TypeAnnotation|Type$|Expression$|^ArrowFunction$|String|Comment)/;
// Une variable qui reçoit une fonction (const f = () => …) compte comme une fonction.
const FUNCTION_VALUES = new Set(['ArrowFunction', 'FunctionExpression', 'LambdaExpression', 'Lambda']);

const kindOf = (word: string): CodeSymbolKind => {
  if (/Function|Method|Constructor/.test(word)) return 'function';
  if (/Class|Struct|Impl|Object|Trait/.test(word)) return 'class';
  if (/Mod|Module|Namespace/.test(word)) return 'module';
  return 'type';
};

/** Le premier identifiant de la déclaration, en largeur, sans descendre dans les paramètres ni le corps. */
function nameNode(decl: SyntaxNode): SyntaxNode | null {
  let level: SyntaxNode[] = [decl];
  for (let depth = 0; depth < 3 && level.length; depth++) {
    const next: SyntaxNode[] = [];
    for (const node of level) {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (NAME_NODES.has(child.name)) return child;
        if (!SKIP.test(child.name)) next.push(child);
      }
    }
    level = next;
  }
  return null;
}

/** Les symboles déclarés dans le document, dans l'ordre du texte. */
export function codeSymbols(tree: Tree, doc: Text): CodeSymbol[] {
  const out: CodeSymbol[] = [];
  // Fins des symboles ouverts : la profondeur d'un symbole est le nombre de symboles qui le contiennent.
  const open: number[] = [];
  const cursor = tree.cursor();
  const visit = (): boolean => {
    const node = cursor.node;
    let kind: CodeSymbolKind | null = null;
    let decl: SyntaxNode | null = null;
    const match = DECLARATION.exec(node.name);
    if (match) {
      kind = kindOf(match[1] ?? node.name);
      decl = node;
    } else if (node.name === 'VariableDeclaration' || node.name === 'LexicalDeclaration') {
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (FUNCTION_VALUES.has(child.name)) { kind = 'function'; decl = node; break; }
      }
    }
    if (kind && decl) {
      const name = nameNode(decl);
      const text = name ? doc.sliceString(name.from, Math.min(name.to, name.from + 120)).trim() : '';
      if (name && text) {
        while (open.length && open[open.length - 1]! <= node.from) open.pop();
        out.push({ name: text, kind, line: doc.lineAt(name.from).number, from: name.from, depth: open.length });
        open.push(node.to);
        if (out.length >= MAX_SYMBOLS) return false;
      }
    }
    return true;
  };
  for (;;) {
    if (!visit()) break;
    if (cursor.firstChild()) continue;
    while (!cursor.nextSibling()) {
      if (!cursor.parent()) return out;
    }
  }
  return out;
}

export type LineEnding = 'LF' | 'CRLF' | 'CR' | 'mixte' | null;

export interface CodeTextStats {
  lines: number;
  /** Lignes qui ont autre chose que des espaces. */
  codeLines: number;
  words: number;
  characters: number;
  bytes: number;
  longestLine: number;
  lineEnding: LineEnding;
  /** « Tabulations », « 2 espaces »… ; null sans indentation. */
  indentation: string | null;
  trailingNewline: boolean;
}

export function codeTextStats(text: string): CodeTextStats {
  const lines = text.split(/\r\n|\r|\n/);
  let crlf = 0, lf = 0, cr = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++;
    } else if (c === 10) lf++;
  }
  const kinds = [crlf && 'CRLF', lf && 'LF', cr && 'CR'].filter(Boolean) as LineEnding[];
  const indented = lines.some((l) => /^[ \t]+\S/.test(l));
  const unit = detectIndentUnit(text);
  return {
    lines: text ? lines.length : 0,
    codeLines: lines.filter((l) => l.trim()).length,
    words: (text.match(/[\p{L}\p{N}_]+/gu) ?? []).length,
    characters: [...text].length,
    bytes: new TextEncoder().encode(text).length,
    longestLine: lines.reduce((max, l) => Math.max(max, [...l].length), 0),
    lineEnding: kinds.length > 1 ? 'mixte' : kinds[0] ?? null,
    indentation: !indented ? null : unit === '\t' ? 'Tabulations' : `${unit.length} espaces`,
    trailingNewline: /[\r\n]$/.test(text),
  };
}

export const CODE_LANGUAGE_LABELS: Record<CodeLanguageId, string> = {
  json: 'JSON', xml: 'XML', javascript: 'JavaScript', jsx: 'JavaScript (JSX)', typescript: 'TypeScript',
  tsx: 'TypeScript (TSX)', yaml: 'YAML', ini: 'INI', toml: 'TOML', html: 'HTML', vue: 'Vue', css: 'CSS', scss: 'SCSS',
  python: 'Python', java: 'Java', cpp: 'C / C++', csharp: 'C#', php: 'PHP', go: 'Go', rust: 'Rust', ruby: 'Ruby',
  shell: 'Shell', sql: 'SQL', markdown: 'Markdown', plaintext: 'Texte brut',
};
