// Visionneuse de données (DataViewer) : formats reconnus et fonctions pures partagées entre le worker SQLite et
// l'interface. Rien ici ne touche au DOM ni au réseau, pour pouvoir le tester avec bun.

/** Formats que la visionneuse sait ouvrir en tableau. */
export type DataFormat = 'csv' | 'tsv' | 'sql' | 'sqlite';

/** Une cellule une fois sortie du worker : les BLOB sont déjà remplacés par un libellé. */
export type CellValue = string | number | null;

const SQLITE_EXTENSIONS = ['sqlite', 'sqlite3', 'db', 'db3', 's3db', 'sl3'];

/** Format de données d'après le nom du fichier, ou null s'il ne s'ouvre pas en tableau. */
export function dataFormatOf(filename: string): DataFormat | null {
    const dot = filename.lastIndexOf('.');
    if (dot < 0) return null;
    const ext = filename.slice(dot + 1).toLowerCase();
    if (ext === 'csv') return 'csv';
    if (ext === 'tsv' || ext === 'tab') return 'tsv';
    if (ext === 'sql') return 'sql';
    if (SQLITE_EXTENSIONS.includes(ext)) return 'sqlite';
    return null;
}

/** Vrai si les octets commencent par l'en-tête d'une base SQLite 3. */
export function isSqliteHeader(bytes: Uint8Array): boolean {
    const magic = 'SQLite format 3\u0000';
    if (bytes.length < magic.length) return false;
    for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic.charCodeAt(i)) return false;
    return true;
}

/** Nom de table tiré d'un nom de fichier : sans extension, lettres, chiffres et _ seulement. */
export function tableNameOf(filename: string): string {
    const base = filename.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^_+|_+$/g, '');
    return base || 'donnees';
}

/** Noms de colonnes uniques et non vides, dans l'ordre de l'en-tête. */
export function uniqueColumnNames(header: readonly unknown[]): string[] {
    const seen = new Set<string>();
    return header.map((raw, i) => {
        const base = String(raw ?? '').trim() || `colonne_${i + 1}`;
        let name = base;
        for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base}_${n}`;
        seen.add(name.toLowerCase());
        return name;
    });
}

// Nombre « sûr » : pas de zéro en tête (codes postaux, téléphones, identifiants restent du texte), virgule ou point
// décimal, au plus 15 chiffres significatifs pour ne rien arrondir en flottant.
const NUMBER_RE = /^-?(0|[1-9]\d{0,14})([.,]\d{1,15})?$/;

/** Convertit un texte de CSV en nombre s'il en est un sans ambiguïté, sinon null. */
export function parseCsvNumber(raw: string): number | null {
    const s = raw.trim();
    if (!NUMBER_RE.test(s)) return null;
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

/**
 * Type d'une colonne de CSV : REAL si toutes les valeurs non vides sont des nombres (et qu'il y en a au moins
 * une), TEXT sinon. Une colonne mixte reste en texte : rien n'est perdu.
 */
export function inferColumnType(values: readonly string[]): 'REAL' | 'TEXT' {
    let numbers = 0;
    for (const v of values) {
        if (v.trim() === '') continue;
        if (parseCsvNumber(v) === null) return 'TEXT';
        numbers++;
    }
    return numbers > 0 ? 'REAL' : 'TEXT';
}

/**
 * Filtre d'en-tête des colonnes numériques : `>100`, `<=5`, `!=0`, `=12`, `10..20` (bornes comprises). Un nombre
 * seul garde les valeurs qui commencent par ces chiffres ; tout autre texte cherche « contient ».
 */
export function matchesNumberFilter(filter: string, value: CellValue): boolean {
    const f = filter.trim().replace(/(\d),(\d)/g, '$1.$2');
    if (!f) return true;
    if (value === null) return false;
    const range = f.match(/^(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)$/);
    if (range) {
        const v = Number(value);
        return v >= Number(range[1]) && v <= Number(range[2]);
    }
    const cmp = f.match(/^(>=|<=|!=|<>|>|<|=)?\s*(-?\d+(?:\.\d+)?)$/);
    if (!cmp) return String(value).toLowerCase().includes(f.toLowerCase());
    const digits = cmp[2] ?? '';
    const v = Number(value);
    const n = Number(digits);
    switch (cmp[1]) {
        case '>': return v > n;
        case '<': return v < n;
        case '>=': return v >= n;
        case '<=': return v <= n;
        case '!=':
        case '<>': return v !== n;
        case '=': return v === n;
        default: return v === n || String(value).startsWith(digits);
    }
}

/** Filtre d'en-tête des colonnes de texte : « contient », sans tenir compte de la casse. */
export function matchesTextFilter(filter: string, value: CellValue): boolean {
    const f = filter.trim().toLowerCase();
    if (!f) return true;
    return value !== null && String(value).toLowerCase().includes(f);
}

/**
 * Rapproche un export MySQL (mysqldump, phpMyAdmin) du dialecte SQLite : commentaires conditionnels, options de
 * table, verrous, `SET`, index secondaires et attributs propres à MySQL. Les instructions qui échouent encore sont
 * ignorées une à une par le worker. Les chaînes ne sont pas réécrites.
 */
export function adaptSqlDialect(sql: string): string {
    return sql
        .replace(/\/\*![\s\S]*?\*\/\s*;?/g, '')
        .replace(/^\s*(LOCK TABLES|UNLOCK TABLES|SET\s)[^;]*;\s*$/gim, '')
        .replace(/^\s*(UNIQUE\s+|FULLTEXT\s+|SPATIAL\s+)?(KEY|INDEX)\s+[^\n]*?\),?\s*$/gim, '')
        .replace(/,(\s*)\)(\s*(ENGINE|DEFAULT|AUTO_INCREMENT|CHARSET|COLLATE|COMMENT|ROW_FORMAT|;))/gi, '$1)$2')
        .replace(/\)\s*(ENGINE|DEFAULT CHARSET|AUTO_INCREMENT|CHARSET|COLLATE|COMMENT|ROW_FORMAT)\s*=?[^;]*;/gi, ');')
        .replace(/\s+(unsigned|zerofill)\b/gi, '')
        .replace(/\s+AUTO_INCREMENT\b/gi, '')
        .replace(/\s+(CHARACTER SET|COLLATE)\s+\w+/gi, '')
        .replace(/\s+ON UPDATE CURRENT_TIMESTAMP(\(\))?/gi, '');
}
