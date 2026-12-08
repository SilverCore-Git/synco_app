import { describe, expect, test } from 'bun:test';
import { nextTick, ref } from 'vue';
import { encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { useWebGuard } from './useWebGuard';

const SID = 'sess_1';
const CALL = 'call_9';
const clear = JSON.stringify({ v: 1, reasons: ['member_name'], spans: [{ start: 0, end: 3 }] });
const settle = async () => { await new Promise(r => setTimeout(r, 30)); await nextTick(); };

async function setup(snapshot: unknown, api: unknown) {
    const ck = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const guard = (name: string) => encryptAiFieldStrict(ck, SID, CALL, 'pending_tool_call', JSON.stringify({ v: 2, id: CALL, name, args: {}, nonce: 'n-1', guard: clear, accepted: false }));
    const calls = { fetch: 0 };
    const id = ref<string | null>(null);
    const w = useWebGuard({
        toolCallId: () => id.value, sessionId: () => SID,
        snapshotPending: () => snapshot,
        fetchPending: async () => { calls.fetch++; return typeof api === 'function' ? api(await guard('web_fetch')) : api; },
        openKey: async () => ck,
    });
    return { w, id, calls };
}

describe('motifs de la garde web : attente scellée, snapshot puis API (L15z, L20 SR1)', () => {
    test('le snapshot (authentifié, avec aléa) suffit : l’API n’est pas relue', async () => {
        const { w, id, calls } = await setup({ id: CALL, name: 'web_search', nonce: 'n-1', guard: clear }, null);
        id.value = CALL; await settle();
        expect(w.state.value).toBe('ready');
        expect(w.guard.value?.reasons).toEqual(['member_name']);
        expect(calls.fetch).toBe(0);
    });

    test('appel arrivé après le snapshot : attente scellée relue par l’API', async () => {
        const { w, id, calls } = await setup({ id: 'autre', nonce: 'n-1', guard: clear }, (args: string) => ({ id: CALL, name: 'web_fetch', args }));
        id.value = CALL; await settle();
        expect(calls.fetch).toBe(1);
        expect(w.guard.value?.reasons).toEqual(['member_name']);
    });

    test('garde à part ou retirée : « error » (envoi bloqué) ; plus d’appel : remis à zéro', async () => {
        const none = await setup(null, { id: CALL, name: 'web_search' });
        none.id.value = CALL; await settle();
        expect([none.w.state.value, none.w.guard.value]).toEqual(['error', null]);
        const bad = await setup({ id: CALL, name: 'web_search', guard: clear }, { id: CALL, guard: 'gcm1:xx' });
        bad.id.value = CALL; await settle();
        expect(bad.w.state.value).toBe('error');
        bad.id.value = null; await settle();
        expect(bad.w.state.value).toBe('none');
    });
});
