import { describe, expect, test } from 'bun:test';
import { byLastMessage, isFailing, webhookState } from './webhookStatus';

const base = { isActive: true, isRateLimited: false, lastUsedAt: '2026-12-20T10:00:00Z', refusals: null };

describe('état d\'un webhook', () => {
    test('actif, en pause, limité', () => {
        expect(webhookState(base)).toBe('active');
        expect(webhookState({ ...base, isActive: false })).toBe('paused');
        expect(webhookState({ ...base, isRateLimited: true })).toBe('limited');
    });

    test('refusé seulement si le dernier refus suit le dernier message reçu', () => {
        const after = { ...base, refusals: { count: 14, lastAt: '2026-12-20T18:02:00Z', lastReason: 'signature_missing' as const } };
        expect(webhookState(after)).toBe('refused');
        const before = { ...base, refusals: { count: 2, lastAt: '2026-12-19T08:00:00Z', lastReason: 'signature_missing' as const } };
        expect(isFailing(before)).toBe(false);
        const never = { ...after, lastUsedAt: undefined };
        expect(isFailing(never)).toBe(true);
        // « Ne plus exiger la signature » règle un refus sans signature avant même le prochain envoi.
        expect(isFailing({ ...after, requireSignature: false })).toBe(false);
    });

    test('un refus pour cause de pause ne compte pas, ni un webhook en pause', () => {
        expect(isFailing({ ...base, refusals: { count: 3, lastAt: '2026-12-21T08:00:00Z', lastReason: 'paused' } })).toBe(false);
        expect(webhookState({ ...base, isActive: false, refusals: { count: 3, lastAt: '2026-12-21T08:00:00Z', lastReason: 'signature_missing' } })).toBe('paused');
    });

    test('ordre : dernier message d\'abord, les jamais utilisés ensuite', () => {
        const list = [
            { id: 'jamais', lastUsedAt: undefined, createdAt: '2026-12-01T00:00:00Z' },
            { id: 'hier', lastUsedAt: '2026-12-20T00:00:00Z', createdAt: '2026-11-01T00:00:00Z' },
            { id: 'ce-matin', lastUsedAt: '2026-12-21T06:00:00Z', createdAt: '2026-10-01T00:00:00Z' },
        ];
        expect([...list].sort(byLastMessage).map(w => w.id)).toEqual(['ce-matin', 'hier', 'jamais']);
    });
});
