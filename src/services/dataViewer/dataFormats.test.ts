import { describe, expect, test } from 'bun:test';
import {
    adaptSqlDialect, dataFormatOf, inferColumnType, isSqliteHeader, matchesNumberFilter, matchesTextFilter, parseCsvNumber,
    tableNameOf, uniqueColumnNames,
} from './dataFormats';

describe('dataFormatOf', () => {
    test('reconnaît les formats par extension, sans tenir compte de la casse', () => {
        expect(dataFormatOf('ventes.CSV')).toBe('csv');
        expect(dataFormatOf('export.tsv')).toBe('tsv');
        expect(dataFormatOf('dump.sql')).toBe('sql');
        expect(dataFormatOf('app.sqlite3')).toBe('sqlite');
        expect(dataFormatOf('base.db')).toBe('sqlite');
    });
    test('ignore les autres fichiers', () => {
        expect(dataFormatOf('notes.md')).toBeNull();
        expect(dataFormatOf('README')).toBeNull();
        expect(dataFormatOf('data.json')).toBeNull();
    });
});

describe('isSqliteHeader', () => {
    test('vérifie les 16 octets d\'en-tête', () => {
        const ok = new TextEncoder().encode('SQLite format 3\u0000reste');
        expect(isSqliteHeader(ok)).toBe(true);
        expect(isSqliteHeader(new TextEncoder().encode('id,nom\n1,a'))).toBe(false);
        expect(isSqliteHeader(new Uint8Array(3))).toBe(false);
    });
});

describe('noms', () => {
    test('nom de table tiré du fichier', () => {
        expect(tableNameOf('Ventes 2026 (T4).csv')).toBe('Ventes_2026_T4');
        expect(tableNameOf('élèves.csv')).toBe('élèves');
        expect(tableNameOf('---.csv')).toBe('donnees');
    });
    test('colonnes vides ou en double renommées', () => {
        expect(uniqueColumnNames(['id', '', 'Nom', 'nom', null])).toEqual(['id', 'colonne_2', 'Nom', 'nom_2', 'colonne_5']);
    });
});

describe('nombres du CSV', () => {
    test('garde en texte ce qui perdrait de l\'information', () => {
        expect(parseCsvNumber('007')).toBeNull();
        expect(parseCsvNumber('0612345678')).toBeNull();
        expect(parseCsvNumber('1e5')).toBeNull();
        expect(parseCsvNumber('12345678901234567890')).toBeNull();
    });
    test('accepte point ou virgule décimale', () => {
        expect(parseCsvNumber('12,5')).toBe(12.5);
        expect(parseCsvNumber(' -3.25 ')).toBe(-3.25);
        expect(parseCsvNumber('0')).toBe(0);
    });
    test('type de colonne', () => {
        expect(inferColumnType(['1', '', '2,5'])).toBe('REAL');
        expect(inferColumnType(['1', 'deux'])).toBe('TEXT');
        expect(inferColumnType(['', ''])).toBe('TEXT');
        expect(inferColumnType(['75001', '06200'])).toBe('TEXT');
    });
});

describe('filtres d\'en-tête', () => {
    test('comparaisons et intervalles', () => {
        expect(matchesNumberFilter('>100', 150)).toBe(true);
        expect(matchesNumberFilter('>100', 100)).toBe(false);
        expect(matchesNumberFilter('>=100', 100)).toBe(true);
        expect(matchesNumberFilter('!=0', 0)).toBe(false);
        expect(matchesNumberFilter('10..20', 20)).toBe(true);
        expect(matchesNumberFilter('10..20', 21)).toBe(false);
        expect(matchesNumberFilter('<2,5', 2)).toBe(true);
    });
    test('nombre seul : égal ou commence par', () => {
        expect(matchesNumberFilter('12', 12)).toBe(true);
        expect(matchesNumberFilter('12', 1250)).toBe(true);
        expect(matchesNumberFilter('12', 312)).toBe(false);
    });
    test('vide et NULL', () => {
        expect(matchesNumberFilter('', null)).toBe(true);
        expect(matchesNumberFilter('>1', null)).toBe(false);
        expect(matchesTextFilter('', null)).toBe(true);
        expect(matchesTextFilter('a', null)).toBe(false);
    });
    test('texte : contient, sans la casse', () => {
        expect(matchesTextFilter('PAR', 'Paris')).toBe(true);
        expect(matchesTextFilter('lyon', 'Paris')).toBe(false);
    });
});

describe('adaptSqlDialect', () => {
    test('nettoie un export MySQL', () => {
        const dump = [
            '/*!40101 SET NAMES utf8mb4 */;',
            'SET FOREIGN_KEY_CHECKS=0;',
            'LOCK TABLES `t` WRITE;',
            'CREATE TABLE `t` (',
            '  `id` int(11) unsigned NOT NULL AUTO_INCREMENT,',
            '  `nom` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,',
            '  PRIMARY KEY (`id`),',
            '  KEY `idx_nom` (`nom`)',
            ') ENGINE=InnoDB AUTO_INCREMENT=3 DEFAULT CHARSET=utf8mb4;',
            'UNLOCK TABLES;',
        ].join('\n');
        const out = adaptSqlDialect(dump);
        expect(out).not.toContain('ENGINE');
        expect(out).not.toContain('AUTO_INCREMENT');
        expect(out).not.toContain('KEY `idx_nom`');
        expect(out).not.toContain('LOCK TABLES');
        expect(out).not.toContain('SET FOREIGN');
        expect(out).toMatch(/PRIMARY KEY \(`id`\)\s*\);/);
    });
});
