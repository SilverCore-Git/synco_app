import { describe, expect, test } from 'bun:test';
import { decryptTranscriptMessage, deriveTranscriptKey, type TranscriptContext, type TranscriptMessageMeta } from './crypto';
import { SegmentUploader, type PostResult, type TranscriptKeys } from './uploader';
import type { LocalUtterance } from './types';

const ctx: TranscriptContext = { orgId: 'o1', threadId: 't1', transcriptId: 'x1' };
const u = (seq: number): LocalUtterance => ({ kind: 'final', seq, text: `phrase ${seq}`, lang: 'fr', startMs: seq * 1000, endMs: seq * 1000 + 900 });

async function world() {
    const raws = [1, 2].map(n => Uint8Array.from({ length: 32 }, (_, i) => i * n + 7));
    const tr = await Promise.all(raws.map(r => deriveTranscriptKey(r, ctx.threadId, ctx.transcriptId)));
    let serverVersion = 2;
    let clientVersion = 1; // le client n'a pas encore appris la rotation
    let refreshes = 0;
    const keys: TranscriptKeys = {
        current: async () => ({ key: tr[clientVersion - 1]!, version: clientVersion }),
        refresh: async () => { refreshes++; clientVersion = serverVersion; },
    };
    const sent: Array<{ seq: number; keyVersion: number; ciphertext: string }> = [];
    const post = async (s: { seq: number; keyVersion: number; ciphertext: string }): Promise<PostResult> => {
        if (s.keyVersion !== serverVersion) return { ok: false, status: 409, code: 'key_rotated' };
        sent.push(s);
        return { ok: true };
    };
    return { tr, keys, post, sent, refreshes: () => refreshes, setServer: (v: number) => { serverVersion = v; } };
}

describe('garde de rotation des segments', () => {
    test('après une rotation, la phrase est rechiffrée sous la nouvelle version, jamais renvoyée sous l’ancienne', async () => {
        const w = await world();
        const up = new SegmentUploader({ ctx, speakerUserId: 'alice', keys: w.keys, post: w.post });
        await up.submit(u(0));
        // 1er essai : 409 key_rotated → clé renouvelée, phrase en attente ; le suivant passe sous la v2.
        expect(w.sent.length).toBe(0);
        expect(w.refreshes()).toBe(1);
        await up.retry();
        expect(w.sent.length).toBe(1);
        expect(w.sent[0]!.keyVersion).toBe(2);
        const meta: TranscriptMessageMeta = { ...ctx, kind: 'final', seq: 0, speakerUserId: 'alice', keyVersion: 2 };
        expect((await decryptTranscriptMessage(w.tr[1]!, meta, w.sent[0]!.ciphertext)).text).toBe('phrase 0');
        // La clé v1 ne l'ouvre pas.
        await expect(decryptTranscriptMessage(w.tr[0]!, { ...meta, keyVersion: 1 }, w.sent[0]!.ciphertext)).rejects.toBeDefined();
    });

    test("l'ordre est conservé : une phrase en attente retient les suivantes", async () => {
        const w = await world();
        const up = new SegmentUploader({ ctx, speakerUserId: 'alice', keys: w.keys, post: w.post });
        await up.submit(u(0));
        expect(up.pending).toBe(1);
        await up.submit(u(1));
        // La phrase 1 ne double jamais la phrase 0 : l'ordre d'envoi est celui de la parole.
        expect(w.sent.map(s => s.seq)).toEqual([0, 1]);
        expect(up.pending).toBe(0);
    });

    test('au-delà de 5 minutes, un marqueur de trou remplace la phrase', async () => {
        const w = await world();
        let t = 0;
        const gaps: number[] = [];
        // Le serveur ne renouvelle jamais : la clé reste en v1 côté client.
        const keys: TranscriptKeys = { current: w.keys.current, refresh: async () => { /* rien */ } };
        const post = async (s: { seq: number; keyVersion: number; ciphertext: string }): Promise<PostResult> => {
            if (s.keyVersion === 1 && t < 300_000) return { ok: false, status: 409, code: 'key_rotation_required' };
            w.sent.push(s);
            return { ok: true };
        };
        const up = new SegmentUploader({ ctx, speakerUserId: 'alice', keys, post, now: () => t, onGap: (x) => gaps.push(x.seq) });
        await up.submit(u(4));
        t = 301_000;
        await up.retry();
        expect(gaps).toEqual([4]);
        expect(w.sent.length).toBe(1);
        const meta: TranscriptMessageMeta = { ...ctx, kind: 'final', seq: 4, speakerUserId: 'alice', keyVersion: 1 };
        const got = await decryptTranscriptMessage(w.tr[0]!, meta, w.sent[0]!.ciphertext);
        expect(got.gap).toBe(true);
        expect(got.text).toBe('');
    });

    test("403 consent_required : tout est jeté et l'appelant est prévenu", async () => {
        const w = await world();
        let refused = 0;
        const up = new SegmentUploader({
            ctx, speakerUserId: 'alice', keys: w.keys,
            post: async () => ({ ok: false, status: 403, code: 'consent_required' }),
            onConsentRefused: () => { refused++; },
        });
        await up.submit(u(0));
        await up.submit(u(1));
        expect(refused).toBe(1);
        expect(up.pending).toBe(0);
    });

    test("un brouillon n'est jamais envoyé à l'API", async () => {
        const w = await world();
        const up = new SegmentUploader({ ctx, speakerUserId: 'alice', keys: w.keys, post: w.post });
        await up.submit({ ...u(0), kind: 'draft' });
        expect(up.pending).toBe(0);
        expect(w.sent.length).toBe(0);
    });
});
