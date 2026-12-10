import { describe, expect, test } from 'bun:test';
import { findStaleKeyMessages } from './staleKeyMessages';

const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min)).toISOString();

describe('findStaleKeyMessages (14 §6)', () => {
    test('un message v1 écrit après un message v2 est signalé ; l historique v1 antérieur ne l est pas', () => {
        const msgs = [
            { id: 'a', keyVersion: null, createdAt: at(0) },
            { id: 'b', keyVersion: 2, createdAt: at(1) },
            { id: 'c', keyVersion: 1, createdAt: at(2) },
            { id: 'd', keyVersion: 2, createdAt: at(3) },
        ];
        expect([...findStaleKeyMessages(msgs)]).toEqual(['c']);
    });

    test('ordre de la page indifférent : la date de création fait foi', () => {
        const msgs = [
            { id: 'c', keyVersion: undefined, createdAt: at(2) },
            { id: 'b', keyVersion: 3, createdAt: at(1) },
        ];
        expect([...findStaleKeyMessages(msgs)]).toEqual(['c']);
    });

    test('un message ancien modifié après la rotation ne fait pas signaler les suivants', () => {
        const msgs = [
            { id: 'a', keyVersion: 2, createdAt: at(0), edited: true },
            { id: 'b', keyVersion: 1, createdAt: at(1) },
        ];
        expect(findStaleKeyMessages(msgs).size).toBe(0);
    });

    test('webhooks ignorés, versions invalides lues comme 1', () => {
        const msgs = [
            { id: 'w', keyVersion: 5, createdAt: at(0), isWebhook: true },
            { id: 'x', keyVersion: 0, createdAt: at(1) },
            { id: 'y', keyVersion: 2, createdAt: at(2) },
            { id: 'z', keyVersion: 1.5, createdAt: at(3) },
        ];
        expect([...findStaleKeyMessages(msgs)]).toEqual(['z']);
    });
});
