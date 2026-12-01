import { beforeEach, describe, expect, mock, test } from 'bun:test';
import vectors from '../../../scripts/e2ee-vectors/key-rotation.json';

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

const { user } = await import('@/assets/var');
const { classifyConversationKey, conversationContextV1, conversationContextV2 } = await import('./conversationKeyBinding');

const raw = (hex: string): ArrayBuffer => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16))).buffer as ArrayBuffer;

beforeEach(() => {
    store.clear();
    user.value = { id: vectors.keys.userId } as never;
});

describe('ckCases (14 §8.3) : vecteurs figés rejoués', () => {
    for (const c of vectors.ckCases) {
        test(c.name, async () => {
            const verdict = await classifyConversationKey({
                orgId: c.orgId,
                sessionId: c.sessionId,
                raw: raw(c.keyHex),
                selfId: c.selfId,
                selfSignKey: c.selfSignKey,
                served: { envelopeCtxVersion: c.envelopeCtxVersion as number | null | undefined, creatorId: (c as { creatorId?: string }).creatorId, commitment: (c as { commitment?: string }).commitment, signature: (c as { signature?: string }).signature },
                inRegistry: c.inRegistry,
            });
            expect(verdict).toBe(c.expect as never);
        });
    }
});

test('contextes v1 et v2 des vecteurs de la CK', () => {
    const k = vectors.conversationKey;
    expect(conversationContextV1(k.sessionId)).toBe(k.ctxV1);
    expect(conversationContextV2(k.orgId, k.sessionId)).toBe(k.ctxV2);
});
