import { describe, expect, test } from 'bun:test';
import { shouldShowRateLimitOverlay } from './rateLimitPolicy';

describe('sfetch : 429 et décompte global', () => {
    test('par défaut, tout 429 déclenche le décompte, sauf /pin/unlock', () => {
        expect(shouldShowRateLimitOverlay(429, '/api/x')).toBe(true);
        expect(shouldShowRateLimitOverlay(429, '/api/pin/unlock')).toBe(false);
        expect(shouldShowRateLimitOverlay(200, '/api/x')).toBe(false);
    });
    test('un appel qui gère son 429 localement n\'ouvre pas le décompte', () => {
        expect(shouldShowRateLimitOverlay(429, '/api/me/privacy/export', { localRateLimit: true })).toBe(false);
        expect(shouldShowRateLimitOverlay(429, '/api/me/privacy/export', {})).toBe(true);
    });
});
