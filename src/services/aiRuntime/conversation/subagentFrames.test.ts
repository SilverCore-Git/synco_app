/** Trame `subagent` (05 §5.3, 15 §2.7) : déchiffrement par champs dédiés, états fermés, texte brut, historique. */
import { describe, expect, test } from 'bun:test';
import { encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import type { TurnPart } from '@/views/OrgSpace/components/ai/agentTypes';
import { RuntimeConnection, type ConnectionDeps, type SocketLike } from './connection';
import type { RuntimeEvent } from './events';
import {
    MAX_LIVE_CHARS, MODEL_ACCESS_TOOL, SUBAGENT_TITLE_FIELD, applySubagentFrame, cleanChildText, decodeSubagentFrame, modelAccessRequest,
    reduceSubagent, restoreModelAccessPending, subtaskPartsFromHistory, viewFromResult, wsSubagentField, type SubagentFrame,
} from './subagentFrames';
import { applyAgentEvent, newTranscriptState, type TranscriptMessage } from './transcript';

const SID = '0f0e0d0c-0b0a-4908-8706-050403020100';
const CALL = 'call_sub0000000000000001';
const MID = '3c2b1a09-8f7e-4d6c-9b5a-493827161504';
const ck = new Uint8Array(32).fill(7);
const frame = (o: Partial<SubagentFrame> = {}): SubagentFrame => ({ messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'synco', state: 'running', ...o });

describe('déchiffrement', () => {
    test('titre sous subagent_title, delta sous ws:subagent, toolCallId comme messageId', async () => {
        const title = await encryptAiFieldStrict(ck, SID, CALL, SUBAGENT_TITLE_FIELD, 'Résumer le salon');
        const delta = await encryptAiFieldStrict(ck, SID, CALL, wsSubagentField(2, 7), 'Lecture…');
        const f = await decodeSubagentFrame(ck, SID, { messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'web', state: 'running', model: 'gpt-mini', tier: 'light', title, delta, actions: 2, tokens: 40 }, 2, 7);
        expect(f).toMatchObject({ title: 'Résumer le salon', delta: 'Lecture…', profile: 'web', tier: 'light', actions: 2, tokens: 40 });
    });

    test('un delta ne se lit ni comme un delta de texte, ni rejoué, ni avec le messageId de l\'historique', async () => {
        const delta = await encryptAiFieldStrict(ck, SID, CALL, wsSubagentField(2, 7), 'x');
        const base = { messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'synco', state: 'running', delta };
        await expect(decodeSubagentFrame(ck, SID, base, 2, 8)).rejects.toThrow();
        await expect(decodeSubagentFrame(ck, SID, base, 3, 7)).rejects.toThrow();
        const asText = await encryptAiFieldStrict(ck, SID, CALL, 'ws:text:2:7', 'x');
        await expect(decodeSubagentFrame(ck, SID, { ...base, delta: asText }, 2, 7)).rejects.toThrow();
        const underMessage = await encryptAiFieldStrict(ck, SID, MID, wsSubagentField(2, 7), 'x');
        await expect(decodeSubagentFrame(ck, SID, { ...base, delta: underMessage }, 2, 7)).rejects.toThrow();
        const title = await encryptAiFieldStrict(ck, SID, CALL, 'title', 't');
        await expect(decodeSubagentFrame(ck, SID, { ...base, delta: undefined, title }, 2, 7)).rejects.toThrow();
    });

    test('énumérations fermées et identifiants : trame mal formée ignorée', async () => {
        const ok = { messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'synco', state: 'running' };
        expect(await decodeSubagentFrame(ck, SID, ok, 1, 1)).not.toBeNull();
        for (const bad of [{ profile: 'reader' }, { state: 'paused' }, { childId: 'A B' }, { toolCallId: 'a/b' }, { childId: undefined }]) {
            expect(await decodeSubagentFrame(ck, SID, { ...ok, ...bad }, 1, 1)).toBeNull();
        }
        const f = await decodeSubagentFrame(ck, SID, { ...ok, tier: 'gold', actions: -1, tokens: 1.5 }, 1, 1);
        expect(f?.tier).toBeUndefined();
        expect(f?.actions).toBeUndefined();
        expect(f?.tokens).toBeUndefined();
    });
});

describe('contenu non fiable', () => {
    test('caractères de contrôle et invisibles écartés, sauts de ligne gardés ; HTML jamais interprété', () => {
        expect(cleanChildText('a\u0000b‮c​d\ne\tf')).toBe('abcd\ne\tf');
        expect(cleanChildText('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
    });

    test('flux borné : on garde la fin', () => {
        let v = reduceSubagent(undefined, frame({ delta: 'a'.repeat(MAX_LIVE_CHARS) }));
        v = reduceSubagent(v, frame({ delta: 'FIN' }));
        expect(v.text.length).toBe(MAX_LIVE_CHARS);
        expect(v.text.endsWith('FIN') && v.truncated).toBe(true);
    });

    test('le composant n\'utilise jamais v-html', async () => {
        const src = await Bun.file(new URL('../../../components/ai/SubtaskCard.vue', import.meta.url)).text();
        expect(/v-html\s*=/.test(src)).toBe(false);
        expect(src).not.toContain('innerHTML');
    });
});

describe('état de la sous-tâche', () => {
    test('queued → running → done ; un état final n\'est jamais rouvert', () => {
        let v = reduceSubagent(undefined, frame({ state: 'queued', title: 'Salon atlas' }), 1000);
        v = reduceSubagent(v, frame({ state: 'running', model: 'gpt-mini', tier: 'light', actions: 1 }), 2000);
        expect(v).toMatchObject({ state: 'running', startedAt: 2000, title: 'Salon atlas', actions: 1 });
        v = reduceSubagent(v, frame({ state: 'done', tokens: 42 }), 5000);
        expect(v).toMatchObject({ state: 'done', endedAt: 5000, tokens: 42 });
        v = reduceSubagent(v, frame({ state: 'running', actions: 0, tokens: 1 }), 6000);
        expect(v).toMatchObject({ state: 'done', endedAt: 5000, actions: 1, tokens: 42 });
    });

    test('la trame crée l\'appel spawn_subagent s\'il manque et le porte', () => {
        const parts: TurnPart[] = [];
        applySubagentFrame(parts, frame({ title: 'T' }));
        applySubagentFrame(parts, frame({ delta: 'x' }));
        expect(parts.length).toBe(1);
        const p = parts[0]!;
        expect(p.type === 'tool' && p.tool.name === 'spawn_subagent' && p.tool.subtask?.text === 'x').toBe(true);
    });

    test('après la carte d\'accord, l\'appel redevient spawn_subagent', () => {
        const parts: TurnPart[] = [{ type: 'tool', tool: { toolCallId: CALL, name: MODEL_ACCESS_TOOL, status: 'executing' } }];
        applySubagentFrame(parts, frame({ state: 'queued' }));
        expect(parts[0]!.type === 'tool' && parts[0]!.tool.name).toBe('spawn_subagent');
    });
});

describe('transcript', () => {
    test('trame puis résultat : la carte garde le flux, prend l\'en-tête et les actions', () => {
        const msgs: TranscriptMessage[] = [];
        const st = newTranscriptState();
        applyAgentEvent(msgs, st, { type: 'tool_call_client_required', toolCallId: CALL, name: 'spawn_subagent', args: { profile: 'synco', title: 'Salon atlas', task: 'x' }, mutating: false, interactive: false });
        applyAgentEvent(msgs, st, { type: 'subagent', ...frame({ delta: 'lecture' }) });
        const header = { profile: 'synco', model: 'gpt-mini', tier: 'light', autoActions: [{ name: 'create_task' }, { name: 'create_task' }], tokens: 42, state: 'done' };
        applyAgentEvent(msgs, st, { type: 'tool_call_result', toolCallId: CALL, name: 'spawn_subagent', result: { childId: 'abc123', state: 'done', header, result: 'Décision : ok', proposals: { actions: [{ n: 1 }] } } });
        const p = msgs[0]!.parts![0]!;
        const sub = p.type === 'tool' ? p.tool.subtask : undefined;
        expect(sub).toMatchObject({ state: 'done', actions: 2, tokens: 42, text: 'lecture', result: 'Décision : ok', title: 'Salon atlas', proposals: 1 });
    });

    test('historique : résultat d\'un échec avec repli', () => {
        const v = viewFromResult({ profile: 'web', title: 'T', task: 'x' }, JSON.stringify({ childId: 'abc123', state: 'timeout', error: 'timeout', header: {}, modelFallback: 'refused' }));
        expect(v).toMatchObject({ profile: 'web', state: 'timeout', fallback: true });
        expect(viewFromResult({}, { error: 'invalid_arguments' })).toBeNull();
        const parts: TurnPart[] = [{ type: 'tool', tool: { toolCallId: CALL, name: 'spawn_subagent', status: 'done', args: { profile: 'synco', title: 'T' }, result: { childId: 'abc123', state: 'done', header: { profile: 'synco' }, result: 'ok' } } }];
        subtaskPartsFromHistory([{ parts }]);
        expect(parts[0]!.type === 'tool' && parts[0]!.tool.subtask?.result).toBe('ok');
    });
});

describe('carte d\'accord (PC156)', () => {
    test('snapshot : l\'appel en attente prend le nom et les arguments de l\'attente', () => {
        const parts: TurnPart[] = [{ type: 'tool', tool: { toolCallId: CALL, name: 'spawn_subagent', status: 'pending' } }];
        const card = { type: 'model_access', provider: 'mistral', modelId: 'mistral-large', title: 'Salon atlas', choices: ['once'] };
        restoreModelAccessPending([{ parts }], { id: CALL, name: MODEL_ACCESS_TOOL, args: card });
        const t = parts[0]!.type === 'tool' ? parts[0]!.tool : null;
        expect(t).toMatchObject({ name: MODEL_ACCESS_TOOL, interactive: true, status: 'pending' });
        expect(modelAccessRequest(t?.args)).toEqual({ provider: 'mistral', modelId: 'mistral-large', title: 'Salon atlas' });
        // Un autre appel en attente ne change rien.
        const other: TurnPart[] = [{ type: 'tool', tool: { toolCallId: 'call_other', name: 'create_task', status: 'pending' } }];
        restoreModelAccessPending([{ parts: other }], { id: CALL, name: MODEL_ACCESS_TOOL, args: card });
        expect(other[0]!.type === 'tool' && other[0]!.tool.name).toBe('create_task');
    });

    test('arguments illisibles : pas de carte', () => {
        expect(modelAccessRequest({ provider: '', modelId: 'm' })).toBeNull();
        expect(modelAccessRequest('pas du json')).toBeNull();
        expect(modelAccessRequest({ provider: 'p'.repeat(65), modelId: 'm' })).toBeNull();
    });

    test('fournisseur hors liste (personnel, nom libre) ou caché par des caractères invisibles : carte invalide (PC143)', () => {
        expect(modelAccessRequest({ provider: 'personal:ollama', modelId: 'm' })).toBeNull();
        expect(modelAccessRequest({ provider: 'Mon serveur', modelId: 'm' })).toBeNull();
        expect(modelAccessRequest({ provider: 'mist\u200Bral', modelId: 'm' })).toBeNull();
        expect(modelAccessRequest({ provider: '\u202Emistral', modelId: 'm' })).toBeNull();
        expect(modelAccessRequest({ provider: 'mistral', modelId: '\u200B\u202E' })).toBeNull();
    });

    test('modèle et titre nettoyés : contrôle et bidi retirés, une ligne', () => {
        const r = modelAccessRequest({ provider: 'mistral', modelId: 'mistral-\u202Elarge\u0007\n', title: 'Salon\u200F\natlas' });
        expect(r).toEqual({ provider: 'mistral', modelId: 'mistral-large', title: 'Salon atlas' });
    });
});

describe('liaison : trame subagent et usage de l\'enfant', () => {
    class Sock implements SocketLike {
        onopen: (() => void) | null = null; onmessage: ((ev: { data: unknown }) => void) | null = null; onclose: ((ev: { code: number }) => void) | null = null; onerror: (() => void) | null = null;
        send() {} close() {} push(f: unknown) { this.onmessage?.({ data: JSON.stringify(f) }); }
    }
    test('décodée en évènement, usage avec model, tier, childId', async () => {
        const s = new Sock(); const events: RuntimeEvent[] = [];
        const deps: ConnectionDeps = { sessionId: SID, ck, fetchTicket: async () => ({ ticket: 't', url: 'https://rt.example.com' }), openSocket: () => s, deposit: async () => 201, fetchPending: async () => null, setTimeout: () => 1, clearTimeout: () => {}, random: () => 0.5, uuid: () => 'u', nowIso: () => 'n' };
        const c = new RuntimeConnection(deps, { onEvent: e => events.push(e), onState: () => {} });
        c.start();
        await new Promise(r => setTimeout(r, 5));
        s.onopen?.();
        s.push({ v: 1, t: 'ready', status: 'running', rev: 1, epoch: 2, lastSeq: 0, mode: 'idle' });
        s.push({ v: 1, t: 'subagent', epoch: 2, seq: 1, messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'synco', state: 'running', delta: await encryptAiFieldStrict(ck, SID, CALL, wsSubagentField(2, 1), 'Lecture') });
        s.push({ v: 1, t: 'subagent', epoch: 2, seq: 2, messageId: MID, toolCallId: CALL, childId: 'abc123', profile: 'synco', state: 'running', delta: await encryptAiFieldStrict(ck, SID, MID, wsSubagentField(2, 2), 'faux') });
        s.push({ v: 1, t: 'usage', epoch: 2, seq: 3, messageId: MID, totalTokens: 42, model: 'gpt-mini', tier: 'light', childId: 'abc123' });
        await new Promise(r => setTimeout(r, 30));
        expect(events.find(e => e.t === 'subagent')).toMatchObject({ delta: 'Lecture', toolCallId: CALL });
        expect(events.filter(e => e.t === 'error').length).toBe(1);
        expect(events.find(e => e.t === 'usage')).toMatchObject({ model: 'gpt-mini', tier: 'light', childId: 'abc123', epoch: 2, seq: 3 });
    });
});
