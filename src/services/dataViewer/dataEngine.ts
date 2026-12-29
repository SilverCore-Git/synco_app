// Moteur de la visionneuse de données : ouvre un CSV, un TSV, un script SQL ou une base SQLite dans une base
// SQLite en mémoire (sql.js), puis lit ses tables et exécute des requêtes. Utilisé par dataViewer.worker.ts ;
// sans DOM, pour être testé avec bun.
//
// Tout se passe sur une copie en mémoire : ni le fichier ni le serveur ne sont jamais modifiés.
import Papa from 'papaparse';
import type { Database, SqlJsStatic, SqlValue, Statement } from 'sql.js';
import {
    adaptSqlDialect, inferColumnType, isSqliteHeader, parseCsvNumber, tableNameOf, uniqueColumnNames,
    type CellValue, type DataFormat,
} from './dataFormats';

/** Lignes envoyées au plus à l'interface pour une table ou un résultat. Au-delà, on filtre en SQL. */
export const MAX_ROWS = 200_000;

export type DataSource =
    | { format: 'sqlite'; bytes: Uint8Array }
    | { format: Exclude<DataFormat, 'sqlite'>; text: string };

export interface TableInfo {
    name: string;
    kind: 'table' | 'view';
    /** Nombre de lignes, ou null s'il n'a pas pu être compté (vue en erreur). */
    rows: number | null;
}

export interface OpenReport {
    tables: TableInfo[];
    /** Instructions d'un script SQL ignorées parce que SQLite les refuse. */
    skipped: number;
    firstError: string | null;
}

export interface DataResult {
    columns: string[];
    /** Type déclaré de chaque colonne (table), ou chaîne vide (résultat de requête). */
    types: string[];
    /** Colonne dont toutes les valeurs non nulles sont des nombres. */
    numeric: boolean[];
    rows: CellValue[][];
    /** Vrai si la table ou le résultat dépasse MAX_ROWS lignes. */
    truncated: boolean;
}

export interface QueryResult {
    /** Dernier jeu de résultats de la requête, ou null si elle n'en renvoie pas (INSERT, CREATE…). */
    result: DataResult | null;
    /** Lignes modifiées par l'ensemble des instructions. */
    changes: number;
    tables: TableInfo[];
}

/** Avancement de l'ouverture, pour l'interface (total inconnu : null). */
export type OpenProgress =
    | { step: 'parse' }
    | { step: 'import'; done: number; total: number }
    | { step: 'script'; done: number; total: number | null }
    | { step: 'tables' };

type ProgressFn = (p: OpenProgress) => void;
const noProgress: ProgressFn = () => {};

/** Erreur à montrer telle quelle à l'utilisateur. */
export class DataViewerError extends Error {}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

const toCell = (v: SqlValue): CellValue => v instanceof Uint8Array ? `[BLOB ${v.length} o]` : v;

// ── Ouverture ──────────────────────────────────────────────────────────────

export function openDatabase(
    SQL: SqlJsStatic, source: DataSource, filename: string, onProgress: ProgressFn = noProgress,
): { db: Database; report: OpenReport } {
    if (source.format === 'sqlite') {
        if (!isSqliteHeader(source.bytes)) throw new DataViewerError('Ce fichier n\'est pas une base SQLite.');
        const db = new SQL.Database(source.bytes);
        // Lecture du schéma tout de suite : une base corrompue échoue ici, pas plus tard.
        onProgress({ step: 'tables' });
        try {
            return { db, report: { tables: listTables(db), skipped: 0, firstError: null } };
        } catch (err) {
            db.close();
            throw new DataViewerError(`Base SQLite illisible : ${messageOf(err)}`);
        }
    }
    const db = new SQL.Database();
    try {
        if (source.format === 'sql') {
            const { skipped, firstError } = runScript(db, source.text, onProgress);
            onProgress({ step: 'tables' });
            return { db, report: { tables: listTables(db), skipped, firstError } };
        }
        importDelimited(db, source.text, source.format === 'tsv' ? '\t' : '', tableNameOf(filename), onProgress);
        onProgress({ step: 'tables' });
        return { db, report: { tables: listTables(db), skipped: 0, firstError: null } };
    } catch (err) {
        db.close();
        throw err;
    }
}

/** Lignes ou instructions entre deux signaux d'avancement. */
const PROGRESS_EVERY = 2000;

function importDelimited(db: Database, text: string, delimiter: string, table: string, onProgress: ProgressFn): void {
    onProgress({ step: 'parse' });
    const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { delimiter, skipEmptyLines: 'greedy' });
    const [header, ...rows] = parsed.data;
    if (!header || header.length === 0) throw new DataViewerError('Le fichier est vide.');
    let width = header.length;
    for (const r of rows) if (r.length > width) width = r.length;
    const names = uniqueColumnNames(Array.from({ length: width }, (_, i) => header[i] ?? ''));
    const types = names.map((_, i) => inferColumnType(rows.map((r) => r[i] ?? '')));

    db.run(`CREATE TABLE ${quoteIdent(table)} (${names.map((n, i) => `${quoteIdent(n)} ${types[i]}`).join(', ')})`);
    const insert = db.prepare(`INSERT INTO ${quoteIdent(table)} VALUES (${names.map(() => '?').join(', ')})`);
    db.run('BEGIN');
    try {
        for (const [n, r] of rows.entries()) {
            if (n % PROGRESS_EVERY === 0) onProgress({ step: 'import', done: n, total: rows.length });
            insert.run(names.map((_, i) => {
                const raw = r[i] ?? '';
                if (types[i] === 'REAL') return raw.trim() === '' ? null : parseCsvNumber(raw);
                return raw;
            }));
        }
        db.run('COMMIT');
    } finally {
        insert.free();
    }
}

/**
 * Exécute un script SQL instruction par instruction. Une instruction refusée (dialecte MySQL ou PostgreSQL non
 * couvert par adaptSqlDialect) est sautée jusqu'au prochain « ; » de fin de ligne, et comptée.
 */
function runScript(db: Database, sql: string, onProgress: ProgressFn): { skipped: number; firstError: string | null } {
    let rest = adaptSqlDialect(sql);
    // Estimation : une instruction par « ; » de fin de ligne.
    const total = rest.match(/;[ \t]*\r?$/gm)?.length ?? null;
    let done = 0;
    let skipped = 0;
    let firstError: string | null = null;
    onProgress({ step: 'script', done: 0, total });
    const fail = (err: unknown) => {
        skipped++;
        firstError ??= messageOf(err);
    };
    while (rest.trim()) {
        const it = db.iterateStatements(rest);
        let parseFailed = false;
        for (;;) {
            let stmt: Statement;
            try {
                const next = it.next();
                if (next.done) break;
                stmt = next.value;
            } catch (err) {
                fail(err);
                parseFailed = true;
                break;
            }
            try {
                stmt.run();
            } catch (err) {
                fail(err);
            }
            if (++done % PROGRESS_EVERY === 0) onProgress({ step: 'script', done, total });
        }
        if (!parseFailed) break;
        const remaining = it.getRemainingSQL();
        const end = remaining.search(/;[ \t]*(\r?\n|$)/);
        if (end < 0) break;
        rest = remaining.slice(end + 1);
    }
    // Un BEGIN dont le COMMIT a été sauté laisserait une transaction ouverte.
    try { db.run('COMMIT'); } catch { /* aucune transaction en cours */ }
    return { skipped, firstError };
}

// ── Lecture ────────────────────────────────────────────────────────────────

export function listTables(db: Database): TableInfo[] {
    const res = db.exec(
        "SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name COLLATE NOCASE",
    );
    return (res[0]?.values ?? []).map(([name, type]) => {
        const n = String(name);
        let rows: number | null = null;
        try {
            rows = Number(db.exec(`SELECT count(*) FROM ${quoteIdent(n)}`)[0]?.values[0]?.[0] ?? 0);
        } catch { /* vue qui renvoie une erreur : nombre inconnu */ }
        return { name: n, kind: type === 'view' ? 'view' : 'table', rows };
    });
}

function collect(stmt: Statement, types?: string[]): DataResult {
    const columns = stmt.getColumnNames();
    const rows: CellValue[][] = [];
    let truncated = false;
    while (stmt.step()) {
        if (rows.length >= MAX_ROWS) { truncated = true; break; }
        rows.push(stmt.get().map(toCell));
    }
    const numeric = columns.map((_, i) => {
        let seen = false;
        for (const r of rows) {
            const v = r[i];
            if (v === null) continue;
            if (typeof v !== 'number') return false;
            seen = true;
        }
        return seen;
    });
    return { columns, types: types ?? columns.map(() => ''), numeric, rows, truncated };
}

export function readTable(db: Database, name: string): DataResult {
    const info = db.exec(`PRAGMA table_info(${quoteIdent(name)})`)[0];
    const declared = new Map((info?.values ?? []).map((v) => [String(v[1]), String(v[2] ?? '')]));
    const stmt = db.prepare(`SELECT * FROM ${quoteIdent(name)}`);
    try {
        const columns = stmt.getColumnNames();
        return collect(stmt, columns.map((c) => declared.get(c) ?? ''));
    } finally {
        stmt.free();
    }
}

/** Exécute une ou plusieurs instructions ; renvoie le dernier jeu de résultats. */
export function runQuery(db: Database, sql: string): QueryResult {
    let result: DataResult | null = null;
    let changes = 0;
    try {
        for (const stmt of db.iterateStatements(sql)) {
            if (stmt.getColumnNames().length > 0) {
                result = collect(stmt);
            } else {
                stmt.run();
                changes += db.getRowsModified();
            }
        }
    } catch (err) {
        throw new DataViewerError(messageOf(err));
    }
    return { result, changes, tables: listTables(db) };
}

export function messageOf(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
