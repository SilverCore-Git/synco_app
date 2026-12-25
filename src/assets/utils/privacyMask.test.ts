import { describe, expect, test } from 'bun:test';
import { maskFileName } from './privacyMask';

describe('maskFileName', () => {
    test('garde la première lettre et ajoute des points de suspension', () => {
        expect(maskFileName('rapport-2026.pdf')).toBe('R…');
    });
    test('ignore les espaces en tête', () => {
        expect(maskFileName('  budget.xlsx')).toBe('B…');
    });
    test('laisse une chaîne vide telle quelle', () => {
        expect(maskFileName('')).toBe('');
    });
});
