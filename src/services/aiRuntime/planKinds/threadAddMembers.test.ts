import { afterEach, describe, expect, mock, test } from 'bun:test';
import { PlanInvalidError, ToolManifest, validatePlan, type JsonObject, type PlanContext } from '@/assets/utils/aiActionPlan';
import { isAutoAcceptable } from '@/services/aiAutoAccept';

mock.module('idb-keyval', () => ({ get: async () => undefined, set: async () => {}, del: async () => {} }));

const { isPlanKindExecutor } = await import('./registry');
const { planClientTool, planKindDescription, setPlanKindModules } = await import('./index');
const { actionLabel, kindChip } = await import('../plan/planLabels');
const { DeviceNotSentError } = await import('../plan/deviceErrors');
const { addThreadMembersOnDevice } = await import('../agentThreadMembers');
type AddMembersEnv = import('../agentThreadMembers').AddMembersEnv;
const executor = (await import('./thread.add_members')).default;

afterEach(() => setPlanKindModules(undefined));

const T = 'cm3threadexample000000001';
const U1 = 'cm3userexample0000000001';
const U2 = 'cm3userexample0000000002';
const ME = 'cm3userexample0000000009';
const ctx = (patch: Partial<PlanContext> = {}): PlanContext => ({
    sessionId: 's1', maxLifetimeSecs: 3600, manifest: new ToolManifest(), mode: 'plan', createThreadAsk: true,
    availableTools: new Set(['add_thread_members']), ...patch,
});
const plan = (args: JsonObject): JsonObject => ({
    v: 1, planId: 'p1', sessionId: 's1', toolCallId: 't1', createdAt: 1000, expiresAt: 2000, summary: 'x',
    actions: [{ n: 1, kind: 'thread.add_members', args }],
});
const inject = () => setPlanKindModules({ './thread.add_members.ts': { default: executor } });

describe('kind thread.add_members dans le registre planKinds (L15z)', () => {
    test('exécutant complet : schéma, outil, exports, libellés', () => {
        expect(isPlanKindExecutor(executor)).toBe(true);
        expect(executor.tool).toBe('add_thread_members');
        expect(executor.exports).toEqual(['threadId']);
        expect(executor.label!({ userIds: [U1, U2] })).toContain('2 personnes');
        expect(executor.label!({ userIds: [U1] })).toContain('1 personne');
        expect(executor.chip!(3)).toMatch(/^3 /);
        expect(executor.clientTools!.map(t => t.name)).toEqual(['add_thread_members']);
        inject();
        expect(planKindDescription('thread.add_members')).toBe(executor);
        expect(planClientTool('add_thread_members')?.label).toBeTruthy();
        expect(actionLabel('thread.add_members', undefined, { threadId: T, userIds: [U1] })).toContain('1 personne');
        expect(kindChip('thread.add_members', undefined, 2)).toMatch(/^2 /);
    });

    test('admis seulement avec add_thread_members au manifeste ; schéma strict (1 à 100 distincts)', () => {
        inject();
        expect(validatePlan(plan({ threadId: T, userIds: [U1, U2] }), ctx())).toBeDefined();
        expect(() => validatePlan(plan({ threadId: T, userIds: [U1] }), ctx({ availableTools: new Set(['send_message']) }))).toThrow(PlanInvalidError);
        expect(() => validatePlan(plan({ threadId: T, userIds: [U1] }), ctx({ availableTools: undefined }))).toThrow(PlanInvalidError);
        for (const userIds of [[], [U1, U1], Array.from({ length: 101 }, (_, i) => `cm3userexample${String(i).padStart(11, '0')}`)]) {
            expect(() => validatePlan(plan({ threadId: T, userIds }), ctx())).toThrow(PlanInvalidError);
        }
        expect(() => validatePlan(plan({ threadId: T, userIds: [U1], extra: 'x' }), ctx())).toThrow(PlanInvalidError);
    });

    test('jamais « Toujours accepter »', () => {
        expect(isAutoAcceptable('thread.add_members')).toBe(false);
    });
});

interface Calls { posts: { path: string; body: { userIds: string[]; keys: { userId: string; encryptedKey: string; commitment: string; signature: string }[] }; header?: string }[]; signed: number }
function makeEnv(patch: Partial<AddMembersEnv> = {}, access: Awaited<ReturnType<AddMembersEnv['threadKey']>>['access'] = { commitment: 'c0', signature: 's0' }): { env: AddMembersEnv; calls: Calls } {
    const calls: Calls = { posts: [], signed: 0 };
    const env: AddMembersEnv = {
        me: ME,
        directory: id => ({ [U1]: { publicKey: '{"kty":"RSA"}' }, [U2]: { publicKey: '{"kty":"RSA"}' } } as Record<string, { publicKey: string | null }>)[id] ?? null,
        resolveRecipientKey: async (_id, pk) => pk,
        threadKey: async () => ({ key: {} as CryptoKey, access }),
        seal: async (_k, pk) => `sealed(${pk.length})`,
        sign: async () => { calls.signed++; return { commitment: 'cNew', signature: 'sNew' }; },
        post: async (path, body, header) => { calls.posts.push({ path, body: body as Calls['posts'][number]['body'], header }); },
        ...patch,
    };
    return { env, calls };
}
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof DeviceNotSentError ? e.message : `autre:${String(e)}`));

describe('exécution sur l’appareil : clés scellées et enveloppe FC4 (PC109, PC110)', () => {
    test('clé scellée pour chaque membre, enveloppe signée par l’utilisateur, en-tête du plan', async () => {
        const { env, calls } = makeEnv();
        expect(await addThreadMembersOnDevice(env, { threadId: T, userIds: [U1, U2, U1] }, 'p1/2')).toEqual({ threadId: T });
        expect(calls.posts).toHaveLength(1);
        expect(calls.posts[0]!.path).toBe(`/api/threads/${T}/members`);
        expect(calls.posts[0]!.header).toBe('p1/2');
        expect(calls.posts[0]!.body.userIds).toEqual([U1, U2]);
        expect(calls.posts[0]!.body.keys.map(k => k.userId)).toEqual([U1, U2]);
        for (const k of calls.posts[0]!.body.keys) expect([k.encryptedKey, k.commitment, k.signature]).toEqual(['sealed(13)', 'cNew', 'sNew']);
        expect(calls.signed).toBe(1);
    });

    test('enveloppe réinitialisée et pas reposée : refus avant toute écriture (PC110)', async () => {
        const { env, calls } = makeEnv({}, { commitment: null, signature: null, envelopeResetAt: '2026-11-01T00:00:00.000Z' });
        expect(await code(addThreadMembersOnDevice(env, { threadId: T, userIds: [U1] }))).toBe('envelope_not_set');
        expect(calls.posts).toHaveLength(0);
    });

    test('enveloppe réinitialisée puis reposée : ajout permis ; jamais réinitialisée sans enveloppe : permis', async () => {
        const reposed = makeEnv({}, { commitment: 'c1', signature: 's1', envelopeResetAt: '2026-11-01T00:00:00.000Z' });
        expect(await code(addThreadMembersOnDevice(reposed.env, { threadId: T, userIds: [U1] }))).toBe('ok');
        const legacy = makeEnv({}, { commitment: null, signature: null, envelopeResetAt: null });
        expect(await code(addThreadMembersOnDevice(legacy.env, { threadId: T, userIds: [U1] }))).toBe('ok');
    });

    test('refus locaux avant toute écriture : auto-ajout, hors org, sans clé, scellement ou signature impossibles', async () => {
        const run = async (patch: Partial<AddMembersEnv>, userIds: string[]) => {
            const { env, calls } = makeEnv(patch);
            const r = await code(addThreadMembersOnDevice(env, { threadId: T, userIds }));
            expect(calls.posts).toHaveLength(0);
            return r;
        };
        expect(await run({}, [ME])).toBe('invalid_args');
        expect(await run({}, [])).toBe('invalid_args');
        expect(await run({}, [U1, 'cm3userexample0000000077'])).toBe('peer_not_in_org');
        expect(await run({ directory: id => (id === U1 ? { publicKey: null } : { publicKey: '{"kty":"RSA"}' }) }, [U1, U2])).toBe('member_without_key');
        expect(await run({ directory: () => ({ publicKey: 'pas-un-jwk' }) }, [U1])).toBe('member_without_key');
        expect(await run({ resolveRecipientKey: async () => { throw new Error('clé changée'); } }, [U1])).toBe('member_without_key');
        expect(await run({ seal: async () => { throw new Error('rsa'); } }, [U1])).toBe('member_without_key');
        expect(await run({ sign: async () => { throw new Error('verrouillée'); } }, [U1])).toBe('envelope_not_set');
    });

    test('refus de la route : l’erreur remonte (issue connue côté appelant)', async () => {
        const { env } = makeEnv({ post: async () => { throw new Error('http 403'); } });
        expect(await code(addThreadMembersOnDevice(env, { threadId: T, userIds: [U1] }))).toBe('autre:Error: http 403');
    });
});
