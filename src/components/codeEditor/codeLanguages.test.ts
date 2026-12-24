import { describe, expect, test } from 'bun:test';
import { codeLanguageOf, detectIndentUnit, detectLineSeparator, loadCodeLanguage, type CodeLanguageId } from './codeLanguages';
import { TEXT_FILE_FORMATS } from '@/assets/utils/textFileFormats';

describe('codeLanguageOf', () => {
  test("l'extension prime sur un mimeType faux", () => {
    expect(codeLanguageOf('video/mp2t', 'main.ts')).toBe('typescript');
    expect(codeLanguageOf('', 'App.TSX')).toBe('tsx');
    expect(codeLanguageOf('text/plain', 'composant.vue')).toBe('vue');
    expect(codeLanguageOf('text/plain', 'config.ini')).toBe('ini');
    expect(codeLanguageOf('text/plain', 'Cargo.toml')).toBe('toml');
  });

  test('repli sur le mimeType sans extension connue', () => {
    expect(codeLanguageOf('application/json', 'donnees')).toBe('json');
    expect(codeLanguageOf('application/x-sh', 'lancer')).toBe('shell');
    expect(codeLanguageOf('text/x-sql', 'requete')).toBe('sql');
    expect(codeLanguageOf('text/plain', 'notes.txt')).toBe('plaintext');
    expect(codeLanguageOf('text/plain', '.env')).toBe('plaintext');
  });

  test('chaque format créable dans le gestionnaire de fichiers a sa coloration', () => {
    const plain = new Set(['txt', 'log', 'csv']);
    for (const { ext, mimeType } of TEXT_FILE_FORMATS) {
      const id = codeLanguageOf(mimeType, `fichier.${ext}`);
      if (plain.has(ext)) expect(id).toBe('plaintext');
      else expect(id).not.toBe('plaintext');
    }
  });
});

describe('loadCodeLanguage', () => {
  const ids: CodeLanguageId[] = [
    'json', 'xml', 'javascript', 'jsx', 'typescript', 'tsx', 'yaml', 'ini', 'toml', 'html', 'vue', 'css', 'scss',
    'python', 'java', 'cpp', 'csharp', 'php', 'go', 'rust', 'ruby', 'shell', 'sql', 'markdown',
  ];
  test.each(ids)('charge la grammaire %s', async (id) => {
    const ext = await loadCodeLanguage(id);
    expect(Array.isArray(ext) ? ext.length : 1).toBeGreaterThan(0);
  });

  test('texte brut : aucune extension', async () => {
    expect(await loadCodeLanguage('plaintext')).toEqual([]);
  });
});

describe('detectLineSeparator', () => {
  test('LF par défaut', () => {
    expect(detectLineSeparator('')).toBe('\n');
    expect(detectLineSeparator('une seule ligne')).toBe('\n');
    expect(detectLineSeparator('a\nb\n')).toBe('\n');
  });

  test('CRLF conservé pour un fichier Windows', () => {
    expect(detectLineSeparator('a\r\nb\r\n')).toBe('\r\n');
    expect(detectLineSeparator('\r\n')).toBe('\r\n');
  });

  test('fichier mixte : la fin de ligne majoritaire', () => {
    expect(detectLineSeparator('a\r\nb\r\nc\nd')).toBe('\r\n');
    expect(detectLineSeparator('a\r\nb\nc\nd')).toBe('\n');
  });
});

describe('detectIndentUnit', () => {
  test('2 espaces par défaut', () => {
    expect(detectIndentUnit('')).toBe('  ');
    expect(detectIndentUnit('a\nb')).toBe('  ');
    expect(detectIndentUnit('{\n  "a": {\n    "b": 1\n  }\n}')).toBe('  ');
  });

  test('4 espaces, malgré les « * » d’un bloc JSDoc', () => {
    const java = 'class A {\n    /**\n     * doc\n     */\n    void f() {\n        g();\n    }\n}';
    expect(detectIndentUnit(java)).toBe('    ');
  });

  test('tabulations', () => {
    expect(detectIndentUnit('func f() {\n\tif x {\n\t\ty()\n\t}\n}')).toBe('\t');
  });
});
