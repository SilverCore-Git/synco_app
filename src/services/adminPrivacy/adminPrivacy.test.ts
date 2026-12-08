import { describe, expect, mock, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Le module sfetch charge Keycloak : ces tests injectent leur propre `fetcher`.
mock.module('@/assets/utils/sfetch', () => ({ default: async () => new Response('{}') }));

const { PrivacyApiError, buildUrl, pathSegment, privacyCall } = await import('./client');
const { DeviceConfirmationError, guardedCall, sendGuarded } = await import('./guard');
const { errorMessage } = await import('./messages');
const { eraseConfirmPhrase, isOpenRequest, TRANSITIONS } = await import('./types');
const { usePaged, useResource } = await import('./resource');
const { PendingSlot } = await import('./pendingSlot');
const { assertFreshSameUser, tokenClaims } = await import('./reauth');
const { retentionShortens } = await import('./retention');
const { requiresRecentLogin } = await import('./guard');

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('client /api/admin/privacy', () => {
    test('pathSegment refuse ce qui changerait la route appelée et encode le reste', () => {
        for (const bad of ['', '.', '..']) expect(() => pathSegment(bad)).toThrow(PrivacyApiError);
        expect(pathSegment('a/b?c')).toBe('a%2Fb%3Fc');
        expect(pathSegment('retention_x')).toBe('retention_x');
    });

    test('buildUrl reste sous /api/admin/privacy et ignore les paramètres vides', () => {
        expect(buildUrl('/orgs', { search: '', cursor: undefined, limit: 50 })).toBe('/api/admin/privacy/orgs?limit=50');
        expect(buildUrl('/catalog')).toBe('/api/admin/privacy/catalog');
    });

    test('aucune copie gardée : cache no-store, corps JSON', async () => {
        const seen: Array<{ url: string; init?: RequestInit }> = [];
        const fetcher = async (url: string, init?: RequestInit) => { seen.push({ url, init }); return json(200, { ok: 1 }); };
        await privacyCall('/purge/execute', { method: 'POST', body: { reason: 'x' } }, fetcher);
        expect(seen[0].init?.cache).toBe('no-store');
        expect(seen[0].init?.method).toBe('POST');
        expect(seen[0].init?.body).toBe('{"reason":"x"}');
    });

    test('un 403 referent_required (admin non référent) est refusé par le serveur et affiché clairement', async () => {
        const fetcher = async () => json(403, { error: 'referent_required' });
        const error = await privacyCall('/purge/preview', { method: 'POST', body: {} }, fetcher).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(PrivacyApiError);
        expect((error as InstanceType<typeof PrivacyApiError>).status).toBe(403);
        expect(errorMessage(error)).toBe('Cette action est réservée au référent données.');
    });

    test('un compte non admin reçoit le 403 du serveur : accès refusé, sans détail technique', async () => {
        const error = await privacyCall('/catalog', {}, async () => json(403, { error: 'Accès administrateur refusé' })).catch((e: unknown) => e);
        expect(errorMessage(error)).toBe('Accès refusé.');
    });

    test('un code inconnu ou un détail serveur n\'est jamais affiché', async () => {
        const error = await privacyCall('/x', {}, async () => json(500, { error: 'SELECT * FROM "User" WHERE email=alice@example.org' })).catch((e: unknown) => e);
        expect(errorMessage(error)).toBe('Une erreur est survenue. Réessayez.');
        expect(errorMessage(new Error('alice@example.org'))).toBe('Une erreur est survenue. Réessayez.');
        const net = await privacyCall('/x', {}, async () => { throw new Error('boom'); }).catch((e: unknown) => e);
        expect(errorMessage(net)).toContain('injoignable');
    });
});

describe('garde des actions destructrices (PIN / appareil)', () => {
    test('sans confirmation de l\'appareil, rien ne part', async () => {
        let calls = 0;
        const fetcher = async () => { calls += 1; return json(200, {}); };
        const refused = async () => { throw new DeviceConfirmationError('device_confirm_cancelled'); };
        for (const [method, path] of [['POST', '/purge/execute'], ['PUT', '/retention/x'], ['DELETE', '/retention/x/orgs/o'], ['POST', '/requests/r1/erase']] as const) {
            const error = await guardedCall(refused, 'test', path, { method, body: { reason: 'abc' } }, fetcher).catch((e: unknown) => e);
            expect(error).toBeInstanceOf(DeviceConfirmationError);
        }
        expect(calls).toBe(0);
    });

    test('un appareil qui ne peut pas confirmer échoue fermé, un PIN faux aussi', async () => {
        let sent = false;
        for (const code of ['device_confirm_unavailable', 'wrong_pin', 'pin_locked'] as const) {
            await sendGuarded(async () => { throw new DeviceConfirmationError(code); }, 'r', async () => { sent = true; }).catch(() => undefined);
        }
        expect(sent).toBe(false);
        expect(errorMessage(new DeviceConfirmationError('wrong_pin'))).toContain('rien n’a été envoyé');
    });

    test('confirmé, l\'envoi part une fois, après la confirmation', async () => {
        const order: string[] = [];
        const result = await sendGuarded(async (reason) => { order.push(`confirm:${reason}`); }, 'Purge', async () => { order.push('send'); return 42; });
        expect(result).toBe(42);
        expect(order).toEqual(['confirm:Purge', 'send']);
    });
});

describe('réauthentification récente (PC167)', () => {
    const b64 = (o: object): string => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const jwt = (claims: object): string => `h.${b64(claims)}.s`;
    const NOW = 1_800_000_000_000;

    test('un coffre sans interaction (trousseau, inconnu) exige la reconnexion ; les coffres interactifs non', () => {
        expect(requiresRecentLogin('os-keyring')).toBe(true);
        expect(requiresRecentLogin('quelque-chose-de-nouveau')).toBe(true);
        for (const kind of ['webauthn-prf', 'web-pin', 'native-biometric', 'extension']) expect(requiresRecentLogin(kind)).toBe(false);
    });

    test('guardedCall envoie le jeton frais et X-Synco-Reauth quand la confirmation en fournit un, sinon rien', async () => {
        const seen: Array<{ authToken?: string; headers?: HeadersInit }> = [];
        const fetcher = async (_u: string, init?: RequestInit & { authToken?: string }) => { seen.push({ authToken: init?.authToken, headers: init?.headers }); return json(200, {}); };
        await guardedCall(async () => ({ reauthToken: 'jeton-frais' }), 'r', '/purge/execute', { method: 'POST', body: {} }, fetcher);
        await guardedCall(async () => undefined, 'r', '/purge/execute', { method: 'POST', body: {} }, fetcher);
        expect(seen[0]).toEqual({ authToken: 'jeton-frais', headers: { 'X-Synco-Reauth': '1' } });
        expect(seen[1]).toEqual({ authToken: undefined, headers: undefined });
    });

    test('un jeton de reconnexion d\'un autre compte, sans auth_time ou trop ancien est refusé', () => {
        const ok = jwt({ sub: 'u1', auth_time: NOW / 1000 - 20 });
        expect(() => assertFreshSameUser(ok, 'u1', NOW)).not.toThrow();
        for (const bad of [jwt({ sub: 'u2', auth_time: NOW / 1000 }), jwt({ sub: 'u1' }), jwt({ sub: 'u1', auth_time: NOW / 1000 - 301 }), 'pas-un-jeton']) {
            expect(() => assertFreshSameUser(bad, 'u1', NOW)).toThrow(DeviceConfirmationError);
        }
        expect(() => assertFreshSameUser(ok, undefined, NOW)).toThrow(DeviceConfirmationError);
        expect(tokenClaims(ok).sub).toBe('u1');
    });

    test('messages : reconnexion impossible ou trop ancienne, rien n\'a été envoyé', () => {
        expect(errorMessage(new DeviceConfirmationError('reauth_unavailable'))).toContain('rien n’a été envoyé');
        expect(errorMessage(new PrivacyApiError(401, 'reauth_required'))).toContain('Reconnexion');
    });
});

describe('demande de confirmation unique', () => {
    test('en ouvrir une nouvelle rejette la précédente au lieu de la laisser en attente', async () => {
        const slot = new PendingSlot<string>();
        const first = slot.open('remplacée');
        const second = slot.open('remplacée');
        await expect(first).rejects.toBe('remplacée');
        slot.resolve('ok');
        await expect(second).resolves.toBe('ok');
        expect(slot.active).toBe(false);
    });
});

describe('durée : raccourcit-on ?', () => {
    test('modifier', () => {
        expect(retentionShortens({ kind: 'set', orgId: null, newDays: 30, currentEffectiveDays: 180 })).toBe(true);
        expect(retentionShortens({ kind: 'set', orgId: null, newDays: 180, currentEffectiveDays: 180 })).toBe(false);
        expect(retentionShortens({ kind: 'set', orgId: 'o', newDays: 400, currentEffectiveDays: 180 })).toBe(false);
        expect(retentionShortens({ kind: 'set', orgId: null, newDays: 30, currentEffectiveDays: null })).toBe(false);
    });
    test('retirer un réglage', () => {
        expect(retentionShortens({ kind: 'reset', orgId: 'o', currentEffectiveDays: null, overrideDays: 365, globalEffectiveDays: 180 })).toBe(true);
        expect(retentionShortens({ kind: 'reset', orgId: 'o', currentEffectiveDays: null, overrideDays: 90, globalEffectiveDays: 180 })).toBe(false);
        expect(retentionShortens({ kind: 'reset', orgId: null, currentEffectiveDays: null, overrideDays: 365, catalogDays: 180 })).toBe(true);
        expect(retentionShortens({ kind: 'reset', orgId: null, currentEffectiveDays: null, overrideDays: null, catalogDays: 180 })).toBe(false);
    });
});

describe('états et chargements', () => {
    test('la phrase d\'effacement suit le numéro de demande (celle que le serveur attend)', () => {
        expect(eraseConfirmPhrase({ number: 'R-2026-0007' })).toBe('EFFACER R-2026-0007');
    });

    test('une demande close n\'a plus de transition', () => {
        expect(TRANSITIONS.DONE).toEqual([]);
        expect(TRANSITIONS.REFUSED).toEqual([]);
        expect(isOpenRequest({ status: 'BLOCKED' } as never)).toBe(true);
        expect(isOpenRequest({ status: 'DONE' } as never)).toBe(false);
    });

    test('useResource garde la dernière réponse seulement et traduit l\'erreur', async () => {
        const r = useResource(async () => { throw new PrivacyApiError(403, 'referent_required'); });
        await r.load();
        expect(r.error.value).toBe('Cette action est réservée au référent données.');
        expect(r.data.value).toBeNull();
    });

    test('usePaged suit le curseur', async () => {
        const seen: Array<string | undefined> = [];
        const p = usePaged<{ nextCursor: string | null; items: number[] }>(async (cursor) => { seen.push(cursor); return cursor ? { nextCursor: null, items: [2] } : { nextCursor: 'c1', items: [1] }; });
        await p.reload();
        expect(p.hasNext()).toBe(true);
        await p.next();
        expect(seen).toEqual([undefined, 'c1']);
        expect(p.hasNext()).toBe(false);
        expect(p.pages.value.flatMap((x) => x.items)).toEqual([1, 2]);
    });
});

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
});
const ROOT = join(import.meta.dir, '..', '..');
const sources = [...walk(join(ROOT, 'views/admin/privacy')), ...walk(join(ROOT, 'services/adminPrivacy'))]
    .filter((f) => /\.(vue|ts)$/.test(f) && !f.endsWith('.test.ts'));
const code = (file: string): string => readFileSync(file, 'utf8');

describe('aucune donnée admin gardée sur l\'appareil (PC166 §4.4)', () => {
    test('ni IndexedDB, ni localStorage, ni sessionStorage, ni cache de service worker', () => {
        expect(sources.length).toBeGreaterThan(10);
        for (const file of sources) {
            expect(code(file), file).not.toMatch(/indexedDB|idbStore|localStorage|sessionStorage|caches\.|serviceWorker|\.cache\.put|Cache API/);
        }
    });

    test('pas de v-html, pas de boîte native, pas de commentaire HTML à la racine d\'un template', () => {
        for (const file of sources.filter((f) => f.endsWith('.vue'))) {
            const text = code(file);
            expect(text, file).not.toContain('v-html');
            expect(text, file).not.toMatch(/\b(alert|confirm|prompt)\(/);
            const template = text.slice(text.indexOf('<template>') + 10);
            expect(template.trimStart().startsWith('<!--'), file).toBe(false);
        }
    });

    test('toute action destructrice passe par guardedCall (aucun envoi direct)', () => {
        const all = sources.map(code).join('\n');
        expect(all).not.toMatch(/call<[^>]*>\(\s*'\/purge\/execute'/);
        expect(all).not.toMatch(/call<[^>]*>\(\s*`\$\{base\(\)\}\/erase`/);
        for (const [file, marker] of [['PurgePanel.vue', '/purge/execute'], ['RetentionEditor.vue', "p.kind === 'set' ? 'PUT' : 'DELETE'"], ['RequestDetail.vue', '/erase`']] as const) {
            const text = code(sources.find((f) => f.endsWith(file)) as string);
            expect(text, file).toContain(marker);
            expect(text, file).toContain('guardedCall');
        }
    });

    test('export et ouverture de la fiche 48 h passent aussi par guardedCall (aucun envoi direct)', () => {
        const text = code(sources.find((f) => f.endsWith('RequestDetail.vue')) as string);
        expect(text).toMatch(/guardedCall<[^>]*>\(confirmDevice, [^)]*\)?[^`]*`\$\{base\(\)\}\/subject-access`/);
        expect(text).toMatch(/guardedCall<[^>]*>\(confirmDevice, [^`]*`\$\{base\(\)\}\/export`/);
        expect(text).not.toMatch(/\bcall<[^>]*>\(`\$\{base\(\)\}\/(export|subject-access)`/);
    });

    test('durée : un seul PIN, au second envoi quand l\'aperçu précède', () => {
        const text = code(sources.find((f) => f.endsWith('RetentionEditor.vue')) as string);
        expect(text).toContain("p.shortens && p.step === 'confirm'");
        expect(text).toMatch(/\? await call<[^>]*>\(path, request\)\s*:\s*await guardedCall/);
    });

    test('la confirmation impose la reconnexion pour un coffre sans interaction et rejette la demande en cours', () => {
        const text = readFileSync(join(ROOT, 'composables/useDeviceConfirm.ts'), 'utf8');
        expect(text).toContain('requiresRecentLogin(record!.vaultKind)');
        expect(text).toContain('reauthenticateForAction');
        expect(text).toContain('assertFreshSameUser');
        // la demande précédente est rejetée AVANT d'en ouvrir une nouvelle
        expect(text.indexOf("pinSlot.cancel(new VaultError('cancelled'))")).toBeLessThan(text.indexOf('deviceContext()'));
    });

    test('sfetch accepte un jeton propre à la requête et ne le rejoue pas avec celui de la session', () => {
        const text = readFileSync(join(ROOT, 'assets/utils/sfetch.ts'), 'utf8');
        expect(text).toContain('authToken');
        expect(text).toContain('keycloak.authenticated && !authToken');
    });

    test('la confirmation de l\'appareil ne garde ni n\'envoie le PIN', () => {
        const text = readFileSync(join(ROOT, 'composables/useDeviceConfirm.ts'), 'utf8');
        expect(text).not.toMatch(/sfetch|fetch\(|localStorage|sessionStorage/);
        expect(text).toContain("deviceStepUp.pin = ''");
    });
});

describe('routes sous /root', () => {
    test('/root/privacy et ses enfants sont sous la garde isAdmin de /root', () => {
        const router = readFileSync(join(ROOT, 'router.ts'), 'utf8');
        const root = router.slice(router.indexOf("path: '/root'"), router.indexOf("path: '/support'"));
        expect(root).toContain("sfetch('/api/admin/isAdmin')");
        expect(root).toContain("return next('/')");
        for (const part of ["path: 'privacy'", "name: 'AdminPrivacy'", "path: 'requests'", "path: 'log'", 'PrivacyLayout.vue']) expect(root, part).toContain(part);
    });

    test('l\'entrée « Données personnelles » est dans la navigation du panel', () => {
        expect(readFileSync(join(ROOT, 'views/AdminPanel.vue'), 'utf8')).toContain('to="/root/privacy"');
    });
});
