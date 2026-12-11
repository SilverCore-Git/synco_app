/** Conversation runtime côté vue, avec un WebSocket bouchon : flux, plan, usage, mise en file, confirmation, annulation, hors ligne. */
import { describe, expect, test } from 'bun:test';
import { ref } from 'vue';
import { encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { backoffMs, type ConnectionDeps, type InboxItem, type SocketLike } from './connection';
import { RuntimeEventSource } from './runtimeSource';
import { addRef, clearDraft, draftOf } from './attachmentsDraft';
import { useRuntimeConversation } from './useRuntimeConversation';
import { artifactPartsFromHistory, type TranscriptMessage } from './transcript';

const SID = '0f0e0d0c-0b0a-4908-8706-050403020100';
const MID = '3c2b1a09-8f7e-4d6c-9b5a-493827161504';
const ck = new Uint8Array(32).fill(7);
const sealed = (messageId: string, field: string, v: string) => encryptAiFieldStrict(ck, SID, messageId, field, v);

class FakeSocket implements SocketLike {
    sent: Record<string, unknown>[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: ((ev: { code: number }) => void) | null = null;
    onerror: (() => void) | null = null;
    send(d: string) { this.sent.push(JSON.parse(d)); }
    close() { /* rien */ }
    push(frame: unknown) { this.onmessage?.({ data: JSON.stringify(frame) }); }
    drop(code: number) { this.onclose?.({ code }); }
}

async function setup() {
    const sockets: FakeSocket[] = [];
    const deposits: InboxItem[] = [];
    const timers: { fn: () => void; ms: number; live: boolean; id: number }[] = [];
    const usage: { sessionId: string; messageId: string }[] = [];
    let reloads = 0, tid = 0;
    const messages = ref<TranscriptMessage[]>([{ role: 'user', content: 'Avant' }]);
    const pending = { value: null as unknown };
    const connDeps: ConnectionDeps = {
        sessionId: SID, ck,
        fetchTicket: async () => ({ ticket: 'srt1.t', url: 'https://rt.example.com' }),
        openSocket: () => { const s = new FakeSocket(); sockets.push(s); return s; },
        deposit: async i => { deposits.push(i); return 201; },
        fetchPending: async () => pending.value,
        setTimeout: (fn, ms) => { const t = { fn, ms, live: true, id: ++tid }; timers.push(t); return t.id; },
        clearTimeout: h => { const t = timers.find(x => x.id === h); if (t) t.live = false; },
        random: () => 0.5, uuid: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', nowIso: () => '2026-11-23T10:00:00.000Z',
    };
    const conv = useRuntimeConversation({
        messages,
        connect: async (_o, _s, hooks) => new RuntimeEventSource(connDeps, { onLink: hooks.onLink, onSnapshot: hooks.onSnapshot, onReload: hooks.onReload }),
        recordUsage: (sessionId, f) => { usage.push({ sessionId, messageId: f.messageId }); },
        reloadHistory: async () => { reloads++; },
        fromSnapshot: raw => (raw as { role: string; content: string }[]).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content, viaAgentLoop: m.role !== 'user', parts: m.role === 'user' ? undefined : [{ type: 'text' as const, text: m.content }] })),
    });
    const flush = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); };
    await conv.open('org1', SID);
    await flush();
    const s = sockets[0]!;
    s.onopen?.();
    s.push({ v: 1, t: 'ready', status: 'idle', rev: 1, epoch: 2, lastSeq: 0, mode: 'idle' });
    await flush();
    return { conv, messages, s, sockets, deposits, usage, timers, flush, reloads: () => reloads, pending };
}

describe('conversation runtime', () => {
    test('texte, carte de plan, usage enregistré une fois, fin de tour', async () => {
        const h = await setup();
        h.s.push({ v: 1, t: 'status', epoch: 2, seq: 1, status: 'running' });
        h.s.push({ v: 1, t: 'text', epoch: 2, seq: 2, messageId: MID, delta: await sealed(MID, 'ws:text:2:2', 'Je propose') });
        h.s.push({ v: 1, t: 'tool_call', epoch: 2, seq: 3, messageId: MID, toolCallId: 'call_7', name: 'propose_actions', category: 'client', mutating: true, interactive: false, status: 'pending', args: await sealed(MID, 'tool_call_arguments:call_7', '{}') });
        h.s.push({ v: 1, t: 'usage', epoch: 2, seq: 4, messageId: MID, totalTokens: 40, promptTokens: 30, completionTokens: 10 });
        h.s.push({ v: 1, t: 'status', epoch: 2, seq: 5, status: 'awaiting_confirmation' });
        await h.flush();
        expect(h.conv.link.value).toBe('live');
        const turn = h.messages.value[1]!;
        expect(turn.role).toBe('assistant');
        expect(turn.parts).toEqual([{ type: 'text', text: 'Je propose' }, { type: 'plan', toolCallId: 'call_7' }]);
        expect(turn.usage?.totalTokens).toBe(40);
        expect(h.conv.planToolCallId.value).toBe('call_7');
        expect(h.usage).toEqual([{ sessionId: SID, messageId: MID }]);
        expect(h.conv.status.value).toBe('awaiting_confirmation');
        h.s.push({ v: 1, t: 'status', epoch: 2, seq: 6, status: 'idle' });
        await h.flush();
        expect(h.conv.status.value).toBe('idle');
    });

    test('message pendant le travail : en file, puis traité à la fin du tour', async () => {
        const h = await setup();
        h.s.push({ v: 1, t: 'status', epoch: 2, seq: 1, status: 'running' });
        await h.flush();
        expect(await h.conv.send('Et aussi')).toBe(true);
        const mine = h.messages.value[h.messages.value.length - 1]!;
        expect(mine).toMatchObject({ role: 'user', content: 'Et aussi', queued: true });
        const item = h.s.sent.find(f => f.t === 'message')!;
        expect(item.content).not.toBe('Et aussi'); // chiffré sous CK
        h.s.push({ v: 1, t: 'status', epoch: 2, seq: 2, status: 'idle' });
        await h.flush();
        expect(mine.queued).toBe(false);
    });

    test('ressources jointes : un runtime sans `caps` refuse, rien ne part et le brouillon est conservé', async () => {
        clearDraft(SID);
        const h = await setup(); // `ready` sans caps : runtime ancien
        addRef(SID, { kind: 'thread', id: 't1' });
        expect(await h.conv.send('Résume ce salon')).toBe(false);
        expect(h.conv.error.value).toContain('Mettez à jour le serveur IA');
        expect(h.s.sent.some(f => f.t === 'message')).toBe(false);
        expect(h.messages.value.some(m => m.content === 'Résume ce salon')).toBe(false);
        expect(draftOf(SID).refs).toHaveLength(1);
        // Runtime à jour : la même jointure part, chiffrée, et le brouillon se vide.
        h.s.push({ v: 1, t: 'ready', status: 'idle', rev: 1, epoch: 2, lastSeq: 0, mode: 'idle', caps: ['attachments'] });
        await h.flush();
        expect(await h.conv.send('Résume ce salon')).toBe(true);
        const item = h.s.sent.find(f => f.t === 'message')!;
        expect(typeof item.attachments).toBe('string');
        expect(draftOf(SID).refs).toHaveLength(0);
        clearDraft(SID);
    });

    test('confirmation, réponse et annulation partent par le socket', async () => {
        const h = await setup();
        const seal = (id: string) => encryptAiFieldStrict(ck, SID, id, 'pending_tool_call', JSON.stringify({ v: 2, id, name: 'create_task', args: {}, nonce: 'n-1', guard: null, accepted: false }));
        h.pending.value = { id: 'call_1', name: 'create_task', args: await seal('call_1') };
        await h.conv.confirm('call_1', true);
        h.pending.value = { id: 'call_2', name: 'create_task', args: await seal('call_2') };
        await h.conv.confirm('call_2', false);
        await h.conv.answer('call_3', 'Oui');
        await h.conv.cancel();
        expect(h.s.sent.filter(f => f.t !== 'hello').map(f => [f.t, f.toolCallId ?? null, f.decision ?? null])).toEqual([
            ['confirm', 'call_1', 'accept'], ['confirm', 'call_2', 'reject'], ['answer', 'call_3', null], ['cancel', null, null],
        ]);
    });

    test('snapshot : le fil est remplacé, un plan en attente reste affiché, les deltas suivants s’y ajoutent', async () => {
        const h = await setup();
        const state = JSON.stringify({ messages: [{ role: 'user', content: 'Range tout' }, { role: 'assistant', content: 'Voici' }], status: 'running', pendingToolCall: { id: 'call_9', name: 'propose_actions', planId: 'p1', args: 'gcm1:x' } });
        h.s.push({ v: 1, t: 'snapshot', epoch: 3, seq: 4, state: await encryptAiFieldStrict(ck, SID, '__snapshot__', 'snapshot:3:4', state) });
        await h.flush();
        expect(h.messages.value.map(m => m.role)).toEqual(['user', 'assistant']);
        expect(h.messages.value[1]!.parts).toEqual([{ type: 'text', text: 'Voici' }, { type: 'plan', toolCallId: 'call_9' }]);
        expect(h.conv.planToolCallId.value).toBe('call_9');
        h.s.push({ v: 1, t: 'text', epoch: 3, seq: 5, messageId: MID, delta: await sealed(MID, 'ws:text:3:5', ' suite') });
        await h.flush();
        expect(h.messages.value).toHaveLength(2);
        expect(h.messages.value[1]!.parts![2]).toEqual({ type: 'text', text: ' suite' });
    });

    test('snapshot : le pendingToolCall (avec son guard web et son aléa) est conservé pour la lecture des motifs (L15z, L20)', async () => {
        const h = await setup();
        const guard = JSON.stringify({ v: 1, reasons: ['member_name'], spans: [] });
        const state = JSON.stringify({ messages: [{ role: 'user', content: 'Cherche' }], status: 'awaiting_confirmation', pendingToolCall: { id: 'call_w', name: 'web_search', guard, nonce: 'n-1' } });
        h.s.push({ v: 1, t: 'snapshot', epoch: 3, seq: 4, state: await encryptAiFieldStrict(ck, SID, '__snapshot__', 'snapshot:3:4', state) });
        await h.flush();
        expect(h.conv.snapshotPending.value).toMatchObject({ id: 'call_w', guard });
    });

    test('coupure : reprise, puis hors ligne = lecture seule, envoi refusé', async () => {
        const h = await setup();
        h.s.drop(1006);
        expect(h.conv.link.value).toBe('resuming');
        for (let i = 1; i <= 3; i++) {
            const t = h.timers.find(x => x.live && x.ms === backoffMs(i, 0.5));
            if (t) { t.live = false; t.fn(); await h.flush(); h.sockets[h.sockets.length - 1]!.drop(1006); }
        }
        await h.flush();
        expect(['resuming', 'offline']).toContain(h.conv.link.value);
        h.conv.close();
        expect(await h.conv.send('x')).toBe(false);
    });

    test('trame artifact : une part de fichier sous le message, sans doublon ; un artefact sans identifiant est ignoré', async () => {
        const h = await setup();
        h.s.push({ v: 1, t: 'text', epoch: 2, seq: 1, messageId: MID, delta: await sealed(MID, 'ws:text:2:1', 'Voici le fichier') });
        h.s.push({ v: 1, t: 'artifact', epoch: 2, seq: 2, messageId: MID, toolCallId: 'call_3', artifactId: 'art-1' });
        h.s.push({ v: 1, t: 'artifact', epoch: 2, seq: 3, messageId: MID, toolCallId: 'call_3' });
        h.s.push({ v: 1, t: 'artifact', epoch: 2, seq: 4, messageId: MID, toolCallId: 'call_3', artifactId: 'art-1' });
        await h.flush();
        expect(h.messages.value[1]!.parts).toEqual([{ type: 'text', text: 'Voici le fichier' }, { type: 'artifact', messageId: MID, toolCallId: 'call_3', artifactId: 'art-1' }]);
    });
});

describe('artefacts au rechargement (13 §6.2, §6.3)', () => {
    const tool = (over: Record<string, unknown>) => ({ type: 'tool' as const, tool: { toolCallId: 'call_3', name: 'send_file', status: 'done' as const, messageId: MID, args: { artifactId: 'art-1', ext: 'csv', name: 'a.csv' }, ...over } });
    test('seul un appel send_file terminé, avec message et identifiant, devient une part', () => {
        const msgs: TranscriptMessage[] = [{ role: 'assistant', content: '', parts: [tool({}), tool({ toolCallId: 'c4', status: 'error' }), tool({ toolCallId: 'c5', messageId: undefined }), tool({ toolCallId: 'c6', args: {} }), tool({ toolCallId: 'c7', name: 'autre' }), tool({ toolCallId: 'c8', args: { artifactId: '../x' } })] }];
        artifactPartsFromHistory(msgs);
        expect(msgs[0]!.parts!.filter(p => p.type === 'artifact')).toEqual([{ type: 'artifact', messageId: MID, toolCallId: 'call_3', artifactId: 'art-1' }]);
        artifactPartsFromHistory(msgs);
        expect(msgs[0]!.parts!.filter(p => p.type === 'artifact')).toHaveLength(1);
    });
});
