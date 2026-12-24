import { beforeAll, describe, expect, test } from 'bun:test';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { DataViewerError, openDatabase, readTable, runQuery } from './dataEngine';

let SQL: SqlJsStatic;
beforeAll(async () => { SQL = await initSqlJs(); });

describe('CSV', () => {
    test('importe une table typée, sans perdre les zéros en tête', () => {
        const text = '﻿id;ville;code;montant\n1;Paris;75001;12,5\n2;Nice;06000;\n';
        const { db, report } = openDatabase(SQL, { format: 'csv', text }, 'Ventes 2026.csv');
        expect(report.tables).toEqual([{ name: 'Ventes_2026', kind: 'table', rows: 2 }]);
        const t = readTable(db, 'Ventes_2026');
        expect(t.columns).toEqual(['id', 'ville', 'code', 'montant']);
        expect(t.types).toEqual(['REAL', 'TEXT', 'TEXT', 'REAL']);
        expect(t.numeric).toEqual([true, false, false, true]);
        expect(t.rows).toEqual([[1, 'Paris', '75001', 12.5], [2, 'Nice', '06000', null]]);
        db.close();
    });
    test('TSV et lignes plus longues que l\'en-tête', () => {
        const { db } = openDatabase(SQL, { format: 'tsv', text: 'a\tb\n1\t2\t3\n' }, 'x.tsv');
        expect(readTable(db, 'x').columns).toEqual(['a', 'b', 'colonne_3']);
        db.close();
    });
    test('fichier vide', () => {
        expect(() => openDatabase(SQL, { format: 'csv', text: '' }, 'v.csv')).toThrow(DataViewerError);
    });
});

describe('script SQL', () => {
    test('exécute un export MySQL et saute ce que SQLite refuse', () => {
        const text = [
            'CREATE TABLE `clients` (',
            '  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,',
            '  `nom` varchar(50) DEFAULT NULL,',
            '  PRIMARY KEY (`id`)',
            ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;',
            'INSERT INTO `clients` VALUES (1,\'Ada\'),(2,\'Linus\');',
            'ALTER TABLE `clients` MODIFY `nom` varchar(80);',
            'INSERT INTO `clients` VALUES (3,\'Grace\');',
        ].join('\n');
        const { db, report } = openDatabase(SQL, { format: 'sql', text }, 'dump.sql');
        expect(report.skipped).toBe(1);
        expect(report.firstError).toBeTruthy();
        expect(report.tables).toEqual([{ name: 'clients', kind: 'table', rows: 3 }]);
        db.close();
    });
});

describe('SQLite', () => {
    test('ouvre une base exportée et refuse un autre fichier', () => {
        const src = new SQL.Database();
        src.run("CREATE TABLE t (id INTEGER, b BLOB); INSERT INTO t VALUES (1, x'0102'); CREATE VIEW v AS SELECT id FROM t;");
        const bytes = src.export();
        src.close();
        const { db, report } = openDatabase(SQL, { format: 'sqlite', bytes }, 'a.db');
        expect(report.tables.map((t) => `${t.kind}:${t.name}:${t.rows}`)).toEqual(['table:t:1', 'view:v:1']);
        expect(readTable(db, 't').rows).toEqual([[1, '[BLOB 2 o]']]);
        db.close();
        expect(() => openDatabase(SQL, { format: 'sqlite', bytes: new TextEncoder().encode('id,nom') }, 'b.db')).toThrow(DataViewerError);
    });
});

describe('requêtes', () => {
    test('dernier jeu de résultats, modifications et erreurs', () => {
        const { db } = openDatabase(SQL, { format: 'csv', text: 'n\n1\n2\n3\n' }, 't.csv');
        const ins = runQuery(db, 'INSERT INTO t VALUES (4); DELETE FROM t WHERE n = 1;');
        expect(ins.result).toBeNull();
        expect(ins.changes).toBe(2);
        expect(ins.tables[0]?.rows).toBe(3);
        const sel = runQuery(db, 'SELECT 1; SELECT sum(n) AS total FROM t WHERE n > 99;');
        expect(sel.result?.columns).toEqual(['total']);
        expect(sel.result?.rows).toEqual([[null]]);
        expect(() => runQuery(db, 'SELEC 1')).toThrow(DataViewerError);
        db.close();
    });
});
