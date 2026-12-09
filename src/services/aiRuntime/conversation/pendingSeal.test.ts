/** Attente scellée et décision `confirm` authentifiée (L20 SR1). */
import { describe, expect, test } from 'bun:test';
import { decryptAiFieldStrict, encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { openPendingSeal, resolvePendingSeal, sealConfirm, snapshotPendingSeal } from './pendingSeal';

const SID = '0f0e0d0c-0b0a-4908-8706-050403020100';
const CALL = 'call_9';
const NONCE = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const ck = new Uint8Array(32).fill(7);
const guard = JSON.stringify({ v: 1, reasons: ['member_name'], spans: [] });

const sealPending = (key: CryptoKey | Uint8Array, sid: string, id: string, name: string, extra: Record<string, unknown> = {}) =>
    encryptAiFieldStrict(key, sid, id, 'pending_tool_call', JSON.stringify({ v: 2, id, name, args: { query: 'x' }, nonce: NONCE, guard, accepted: false, ...extra }));

describe('attente scellée (pending_tool_call)', () => {
    test('ouverte sous l’AAD de l’appel : nom, aléa et garde viennent du clair scellé', async () => {
        const args = await sealPending(ck, SID, CALL, 'web_search');
        expect(await openPendingSeal(ck, SID, { id: CALL, name: 'web_search', args }, CALL)).toEqual({ id: CALL, name: 'web_search', nonce: NONCE, guard });
    });

    test('renommée, arguments d’un autre appel, ancien format, autre appel : refusée', async () => {
        const args = await sealPending(ck, SID, CALL, 'web_search');
        expect(await openPendingSeal(ck, SID, { id: CALL, name: 'create_task', args }, CALL)).toBeNull();
        const other = await sealPending(ck, SID, 'call_8', 'web_search');
        expect(await openPendingSeal(ck, SID, { id: CALL, name: 'web_search', args: other }, CALL)).toBeNull();
        const legacy = await encryptAiFieldStrict(ck, SID, '__pending__', 'pending_tool_call_args', '{"query":"x"}');
        expect(await openPendingSeal(ck, SID, { id: CALL, name: 'web_search', args: legacy }, CALL)).toBeNull();
        expect(await openPendingSeal(ck, SID, { id: 'autre', name: 'web_search', args }, CALL)).toBeNull();
        const noNonce = await sealPending(ck, SID, CALL, 'web_search', { nonce: 'a:b' });
        expect(await openPendingSeal(ck, SID, { id: CALL, name: 'web_search', args: noNonce }, CALL)).toBeNull();
    });

    test('snapshot (chiffré en entier) : aléa requis ; résolution snapshot puis API', async () => {
        expect(snapshotPendingSeal({ id: CALL, name: 'web_search', nonce: NONCE, guard }, CALL)).toEqual({ id: CALL, name: 'web_search', nonce: NONCE, guard });
        expect(snapshotPendingSeal({ id: CALL, name: 'web_search', guard }, CALL)).toBeNull();
        let fetched = 0;
        const args = await sealPending(ck, SID, CALL, 'web_fetch');
        const seal = await resolvePendingSeal({ snapshotPending: () => ({ id: 'autre', name: 'x', nonce: NONCE }), fetchPending: async () => { fetched++; return { id: CALL, name: 'web_fetch', args }; }, openKey: async () => ck }, SID, CALL);
        expect([seal?.name, fetched]).toEqual(['web_fetch', 1]);
    });

    test('décision : AAD sessionId:<toolCallId>:confirm:<nonce>, clair { v: 1, decision }', async () => {
        const v = await sealConfirm(ck, SID, CALL, NONCE, 'accept');
        expect(JSON.parse(await decryptAiFieldStrict(ck, SID, CALL, `confirm:${NONCE}`, v))).toEqual({ v: 1, decision: 'accept' });
        await expect(decryptAiFieldStrict(ck, SID, CALL, 'confirm:autre', v)).rejects.toThrow();
        await expect(decryptAiFieldStrict(ck, SID, 'call_8', `confirm:${NONCE}`, v)).rejects.toThrow();
        expect(() => sealConfirm(ck, SID, CALL, 'a:b', 'accept')).toThrow('pending_unverified');
    });
});
