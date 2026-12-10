import { describe, expect, test } from 'bun:test';
import { bytesText, expiryInfo, memoryErrorText, summaryText } from './memoryView';

const NOW = Date.UTC(2026, 11, 8);
const inDays = (n: number) => new Date(NOW + n * 86_400_000);

describe('mémoire : affichage', () => {
    test('expiration : date au-delà de 60 jours, compte à rebours en dessous, « Garder » mis en avant', () => {
        expect(expiryInfo(inDays(300), NOW)).toMatchObject({ soon: false });
        expect(expiryInfo(inDays(300), NOW).text).toMatch(/^Effacé le /);
        expect(expiryInfo(inDays(59), NOW)).toMatchObject({ soon: true, text: 'Effacé dans 59 jours' });
        expect(expiryInfo(inDays(1), NOW).text).toBe('Effacé demain');
        expect(expiryInfo(inDays(-2), NOW)).toMatchObject({ soon: true, text: "Effacé aujourd'hui" });
    });

    test('tailles et résumé sans déchiffrer', () => {
        expect(bytesText(900)).toBe('900 o');
        expect(bytesText(1228)).toContain('Kio');
        expect(summaryText(0, 0)).toBe('Aucun souvenir');
        expect(summaryText(1, 80)).toBe('1 souvenir, 80 o');
        expect(summaryText(3, 1228)).toStartWith('3 souvenirs, 1,2');
    });

    test('messages d\'erreur sans valeur reçue', () => {
        expect(memoryErrorText('memory_full')).toContain('100');
        expect(memoryErrorText('truc')).toContain('réessayez');
    });
});
