import { describe, expect, test } from 'bun:test';
import {
    bannedMayShowRoute, groupByTheme, MY_DATA_ROUTE_NAME, pendingExport, protectionLabel, readyExport,
    postInit, remainingText, sizeText, errorText, type ExportView, type InventoryItem,
} from './myData';

const item = (theme: string, protection: InventoryItem['protection']): InventoryItem => ({
    dataTypeId: theme + protection.join(), label: 'x', purpose: 'y', theme, protection, retention: 'z', count: 1, export: 'e', outside: theme === 'outside',
});
const exp = (id: string, status: ExportView['status']): ExportView => ({ id, status, createdAt: '', expiresAt: '', sizeBytes: null, errorCode: null });

describe('Mes données (R6)', () => {
    test('lancer un export gère son 429 localement ; une demande ne le fait pas', () => {
        expect(postInit(undefined, true).localRateLimit).toBe(true);
        expect(postInit({ type: 'ACCESS' }, false).localRateLimit).toBeUndefined();
        expect(errorText('too_many', 'x')).toContain('Trois exports par jour');
        expect(errorText('too_large', 'x')).toContain('40 Mo');
    });

    test('un compte banni ne peut afficher que la route « Mes données » (PC123)', () => {
        expect(bannedMayShowRoute(MY_DATA_ROUTE_NAME)).toBe(true);
        for (const other of ['OrgSelection', 'AdminPanel', 'SupportTicketList', 'OrgHome', 'InviteView', undefined, null, '']) {
            expect(bannedMayShowRoute(other)).toBe(false);
        }
    });

    test('la protection la plus forte l\'emporte', () => {
        expect(protectionLabel(['clear', 'e2ee']).tone).toBe('e2ee');
        expect(protectionLabel(['clear', 'server_encrypted']).tone).toBe('server');
        expect(protectionLabel(['clear']).tone).toBe('clear');
    });

    test('regroupement par thème, ordre fixe, thème inconnu gardé', () => {
        const groups = groupByTheme([item('outside', ['clear']), item('account', ['clear']), item('nouveau', ['clear'])]);
        expect(groups.map((g) => g.id)).toEqual(['account', 'outside', 'other']);
    });

    test('délai restant et tailles', () => {
        const now = Date.parse('2026-12-01T00:00:00Z');
        expect(remainingText('2026-12-08T00:00:00Z', now)).toBe('7 jours');
        expect(remainingText('2026-12-02T00:00:00Z', now)).toBe('1 jour');
        expect(remainingText('2026-12-01T05:00:00Z', now)).toBe("moins d'un jour");
        expect(remainingText('2026-11-30T00:00:00Z', now)).toBeNull();
        expect(remainingText('n/a', now)).toBeNull();
        expect(sizeText(2048)).toBe('2 Ko');
        expect(sizeText(null)).toBe('');
    });

    test('export : prêt et en préparation', () => {
        const list = [exp('a', 'PENDING'), exp('b', 'FAILED'), exp('c', 'READY')];
        expect(readyExport(list)?.id).toBe('c');
        expect(pendingExport(list)?.id).toBe('a');
        expect(readyExport([])).toBeNull();
        expect(errorText('expired', 'x')).toContain('expiré');
        expect(errorText('inconnu', 'repli')).toBe('repli');
    });
});
