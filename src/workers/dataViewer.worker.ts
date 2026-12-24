import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import sqlWasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import {
    DataViewerError, messageOf, openDatabase, readTable, runQuery,
    type DataResult, type DataSource, type OpenReport, type QueryResult,
} from '@/services/dataViewer/dataEngine';

/**
 * Visionneuse de données : la base SQLite en mémoire vit ici, hors du thread principal. Une requête trop longue
 * ne fige donc pas l'interface : dataViewerClient.ts arrête le worker et en relance un.
 * Le worker n'a accès à rien d'autre qu'aux octets déchiffrés qu'on lui transmet ; il n'écrit nulle part.
 */

export type DataWorkerRequest =
    | { id: number; op: 'open'; source: DataSource; filename: string }
    | { id: number; op: 'table'; name: string }
    | { id: number; op: 'query'; sql: string };

export type DataWorkerResponse =
    | { id: number; ok: true; op: 'open'; value: OpenReport }
    | { id: number; ok: true; op: 'table'; value: DataResult }
    | { id: number; ok: true; op: 'query'; value: QueryResult }
    /** expected : message destiné à l'utilisateur ; sinon erreur interne, à journaliser sans contenu. */
    | { id: number; ok: false; error: string; expected: boolean };

let sqlPromise: Promise<SqlJsStatic> | null = null;
let db: Database | null = null;

const post = (res: DataWorkerResponse) => (self as unknown as Worker).postMessage(res);

const requireDb = (): Database => {
    if (!db) throw new DataViewerError('Aucune base ouverte.');
    return db;
};

self.onmessage = async (event: MessageEvent<DataWorkerRequest>) => {
    const req = event.data;
    try {
        switch (req.op) {
            case 'open': {
                sqlPromise ??= initSqlJs({ locateFile: () => sqlWasmUrl });
                const SQL = await sqlPromise;
                const opened = openDatabase(SQL, req.source, req.filename);
                db?.close();
                db = opened.db;
                post({ id: req.id, ok: true, op: 'open', value: opened.report });
                break;
            }
            case 'table':
                post({ id: req.id, ok: true, op: 'table', value: readTable(requireDb(), req.name) });
                break;
            case 'query':
                post({ id: req.id, ok: true, op: 'query', value: runQuery(requireDb(), req.sql) });
                break;
        }
    } catch (err) {
        post({ id: req.id, ok: false, error: messageOf(err), expected: err instanceof DataViewerError });
    }
};
