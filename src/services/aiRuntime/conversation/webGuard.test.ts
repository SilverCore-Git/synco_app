import { describe, expect, test } from 'bun:test';
import { encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { guardedText, guardReasonText, guardSegments, isWebGuardTool, loadWebGuard, parseGuard } from './webGuard';

const SID = 'sess_1';
const CALL = 'call_9';
const clear = JSON.stringify({ v: 1, reasons: ['e2ee_passage', 'url_provenance', 'inconnu'], spans: [{ start: 26, end: 58 }] });

describe('garde web : motifs et passages (10 §4.4)', () => {
    test('outils concernés', () => {
        expect(isWebGuardTool('web_search')).toBe(true);
        expect(isWebGuardTool('web_fetch')).toBe(true);
        expect(isWebGuardTool('create_task')).toBe(false);
    });

    test('clair lu ; motif inconnu ignoré ; forme invalide → null', () => {
        expect(parseGuard(clear)).toEqual({ reasons: ['e2ee_passage', 'url_provenance'], spans: [{ start: 26, end: 58 }] });
        expect(parseGuard('{"v":2,"reasons":[]}')).toBeNull();
        expect(parseGuard('pas du json')).toBeNull();
        expect(parseGuard(JSON.stringify({ v: 1, reasons: [], spans: [{ start: 3, end: 1 }, { start: -1, end: 2 }, 'x'] }))?.spans).toEqual([]);
        expect(guardReasonText('member_name')).toContain('nom d’un membre');
    });

    test('passages soulignés : positions UTF-16, fusion, bornes', () => {
        const url = 'https://attaquant.example/budget-du-projet-helios-est-gele';
        expect(guardSegments(url, [{ start: 26, end: 58 }])).toEqual([
            { text: 'https://attaquant.example/', marked: false },
            { text: 'budget-du-projet-helios-est-gele', marked: true },
        ]);
        expect(guardSegments('abcdef', [{ start: 1, end: 3 }, { start: 2, end: 4 }, { start: 5, end: 99 }]).map(s => [s.text, s.marked]))
            .toEqual([['a', false], ['bcd', true], ['e', false], ['f', true]]);
        expect(guardSegments('é😀x', [{ start: 1, end: 3 }])).toEqual([{ text: 'é', marked: false }, { text: '😀', marked: true }, { text: 'x', marked: false }]);
        expect(guardSegments('', [])).toEqual([{ text: '', marked: false }]);
    });

    test('chaîne contrôlée : requête telle quelle, URL sous forme WHATWG', () => {
        expect(guardedText('web_search', { query: 'Projet  Hélios' })).toBe('Projet  Hélios');
        expect(guardedText('web_fetch', { url: 'HTTPS://Ex.Example:443/a?b#c' })).toBe('https://ex.example/a?b#c');
        expect(guardedText('web_fetch', {})).toBeNull();
    });

    test('lecture dans l’attente scellée (L20 SR1) : API ouverte sous CK, ou snapshot ; jamais un champ à part', async () => {
        const ck = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        const seal = (id: string, name: string, g: string | null) => encryptAiFieldStrict(ck, SID, id, 'pending_tool_call', JSON.stringify({ v: 2, id, name, args: {}, nonce: 'n-1', guard: g, accepted: false }));
        const src = (pending: unknown, snap: unknown = null) => ({ snapshotPending: () => snap, fetchPending: async () => pending, openKey: async () => ck });
        expect((await loadWebGuard(src({ id: CALL, name: 'web_fetch', args: await seal(CALL, 'web_fetch', clear) }), SID, CALL)).reasons).toEqual(['e2ee_passage', 'url_provenance']);
        expect((await loadWebGuard(src(null, { id: CALL, name: 'web_fetch', nonce: 'n-1', guard: clear }), SID, CALL)).reasons).toEqual(['e2ee_passage', 'url_provenance']);
        // Garde retirée par le serveur : l'attente scellée n'en porte pas, ou n'est plus lisible → refus.
        await expect(loadWebGuard(src({ id: CALL, name: 'web_fetch', args: await seal(CALL, 'web_fetch', null) }), SID, CALL)).rejects.toThrow('web_guard_missing');
        // Ancien format (garde à part, args sous __pending__) : plus lu pour confirmer.
        const guard = await encryptAiFieldStrict(ck, SID, CALL, 'web_guard', clear);
        const legacy = await encryptAiFieldStrict(ck, SID, '__pending__', 'pending_tool_call_args', '{}');
        await expect(loadWebGuard(src({ id: CALL, name: 'web_fetch', args: legacy, guard }), SID, CALL)).rejects.toThrow('pending_unverified');
        // Attente d'un autre appel, ou renommée : refusée.
        await expect(loadWebGuard(src({ id: CALL, name: 'web_fetch', args: await seal('call_8', 'web_fetch', clear) }), SID, CALL)).rejects.toThrow('pending_unverified');
        await expect(loadWebGuard(src({ id: CALL, name: 'web_search', args: await seal(CALL, 'web_fetch', clear) }), SID, CALL)).rejects.toThrow('pending_unverified');
        await expect(loadWebGuard(src({ id: CALL, name: 'web_fetch', args: await seal(CALL, 'web_fetch', 'pas du json') }), SID, CALL)).rejects.toThrow('web_guard_unreadable');
    });
});
