/**
 * Génère tests/vectors/call-transcript.json depuis le code TS (bun scripts/gen-call-transcript-vectors.ts).
 * Entrées fixes (ThreadKey 0x00..0x1f, IV 0xa0..0xab) : un autre client (Rust, runtime) doit retrouver ces sorties.
 */
import { writeFileSync } from 'node:fs';
import {
    deriveTranscriptKey, deriveTranscriptKeyBytes, encryptTranscriptMessage, payloadPlaintext, transcriptAad, transcriptKeyInfo,
    type TranscriptMessageMeta, type TranscriptPayload,
} from '../src/services/callTranscript/crypto';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const threadKey = Uint8Array.from({ length: 32 }, (_, i) => i);
const ctx = { orgId: 'org-1', threadId: 'thread-1', transcriptId: 'tr-1' };

const trk = await deriveTranscriptKeyBytes(threadKey, ctx.threadId, ctx.transcriptId);
const trk2 = await deriveTranscriptKeyBytes(threadKey, ctx.threadId, 'tr-2');
const key = await deriveTranscriptKey(threadKey, ctx.threadId, ctx.transcriptId);

const cases: Array<{ name: string; meta: TranscriptMessageMeta; payload: TranscriptPayload; ivHex: string }> = [
    { name: 'brouillon', meta: { ...ctx, kind: 'draft', seq: 7, speakerUserId: 'user-a', keyVersion: 1 }, payload: { v: 1, text: 'On valide le bud', lang: 'fr', startMs: 12000, endMs: 14000 }, ivHex: 'a0a1a2a3a4a5a6a7a8a9aaab' },
    { name: 'definitif', meta: { ...ctx, kind: 'final', seq: 7, speakerUserId: 'user-a', keyVersion: 2 }, payload: { v: 1, text: 'On valide le budget ?', lang: 'fr', startMs: 12000, endMs: 15250 }, ivHex: 'b0b1b2b3b4b5b6b7b8b9babb' },
];

const out = {
    threadKeyHex: hex(threadKey),
    ...ctx,
    infoUtf8: transcriptKeyInfo(ctx.threadId, ctx.transcriptId),
    trkHex: hex(trk),
    trkOtherTranscriptHex: hex(trk2),
    messages: await Promise.all(cases.map(async c => ({
        name: c.name,
        meta: c.meta,
        aad: transcriptAad(c.meta),
        plaintext: payloadPlaintext(c.payload),
        ivHex: c.ivHex,
        wire: await encryptTranscriptMessage(key, c.meta, c.payload, Uint8Array.from(Buffer.from(c.ivHex, 'hex'))),
    }))),
};
writeFileSync(new URL('../tests/vectors/call-transcript.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log('ok');
