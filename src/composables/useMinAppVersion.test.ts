import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

const g = globalThis as Record<string, unknown>;
const had = g.__APP_BUILD__;
beforeAll(() => { g.__APP_BUILD__ = { version: '1.12.0', commit: null, builtAt: '' }; });
afterAll(() => { if (had === undefined) delete g.__APP_BUILD__; else g.__APP_BUILD__ = had; });

describe('version exigée de l\'app (D59)', () => {
    test('lecture de la réponse : valeur absente (API ancienne) ou illisible ignorée', async () => {
        const { minVersionFromBody, requiredVersionFromBody } = await import('./useMinAppVersion');
        expect(requiredVersionFromBody({ minVersion: '1.0.0' })).toBeNull();
        expect(requiredVersionFromBody({ requiredVersion: 'x' })).toBeNull();
        expect(requiredVersionFromBody(null)).toBeNull();
        expect(requiredVersionFromBody({ minVersion: '1.0.0', requiredVersion: '1.12.0' })).toBe('1.12.0');
        expect(minVersionFromBody({ minVersion: '1.0.0' })).toBe('1.0.0');
    });

    test('refus de l\'API : seul le code APP_TOO_OLD bloque l\'app', async () => {
        const { appOutdated, noteAppRefusal } = await import('./useMinAppVersion');
        for (const other of [null, undefined, 'APP_TOO_OLD', { error: 'upgrade_required' }, { code: 'ACCOUNT_BANNED' }]) expect(noteAppRefusal(other)).toBe(false);
        expect(appOutdated.value).toBe(false);
        expect(noteAppRefusal({ code: 'APP_TOO_OLD', requiredVersion: '1.13.0' })).toBe(true);
        expect(appOutdated.value).toBe(true);
    });
});
