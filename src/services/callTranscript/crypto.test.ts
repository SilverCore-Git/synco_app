import { describe, expect, test } from 'bun:test';
import { createCipheriv, hkdfSync } from 'node:crypto';
import vectors from '../../../tests/vectors/call-transcript.json';
import {
    decryptTranscriptMessage, deriveTranscriptKey, deriveTranscriptKeyBytes, encryptTranscriptMessage, payloadPlaintext, transcriptAad,
    TranscriptCryptoError, type TranscriptMessageMeta,
} from './crypto';

const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
const threadKey = fromHex(vectors.threadKeyHex);

describe('dérivation de TrK', () => {
    test('vecteur : HKDF-SHA-256, sel de 32 zéros, info liée au salon et à la transcription', async () => {
        const trk = await deriveTranscriptKeyBytes(threadKey, vectors.threadId, vectors.transcriptId);
        expect(Buffer.from(trk).toString('hex')).toBe(vectors.trkHex);
        // Implémentation indépendante (node:crypto) : le vecteur ne dépend pas du code testé.
        const ref = Buffer.from(hkdfSync('sha256', threadKey, new Uint8Array(32), `synco-call-transcript-v1:${vectors.threadId}:${vectors.transcriptId}`, 32));
        expect(ref.toString('hex')).toBe(vectors.trkHex);
    });

    test('une autre transcription ou un autre salon donne une autre clé ; ni la clé média ni la ThreadKey', async () => {
        const other = await deriveTranscriptKeyBytes(threadKey, vectors.threadId, 'tr-2');
        expect(Buffer.from(other).toString('hex')).toBe(vectors.trkOtherTranscriptHex);
        const otherThread = await deriveTranscriptKeyBytes(threadKey, 'thread-2', vectors.transcriptId);
        expect(Buffer.from(otherThread).toString('hex')).not.toBe(vectors.trkHex);
        const media = Buffer.from(hkdfSync('sha256', threadKey, new Uint8Array(32), `synco-livekit-media-v1:${vectors.threadId}`, 32)).toString('hex');
        expect(media).not.toBe(vectors.trkHex);
        expect(Buffer.from(threadKey).toString('hex')).not.toBe(vectors.trkHex);
    });
});

describe('AAD et messages', () => {
    for (const m of vectors.messages) {
        test(`vecteur « ${m.name} » : AAD, clair et chiffré identiques`, async () => {
            const meta = m.meta as TranscriptMessageMeta;
            expect(transcriptAad(meta)).toBe(m.aad);
            const key = await deriveTranscriptKey(threadKey, vectors.threadId, vectors.transcriptId);
            const payload = await decryptTranscriptMessage(key, meta, m.wire);
            expect(payloadPlaintext(payload)).toBe(m.plaintext);
            expect(await encryptTranscriptMessage(key, meta, payload, fromHex(m.ivHex))).toBe(m.wire);
        });

        test(`vecteur « ${m.name} » : chiffré par une implémentation indépendante (AES-256-GCM de node:crypto)`, () => {
            const iv = fromHex(m.ivHex);
            const c = createCipheriv('aes-256-gcm', fromHex(vectors.trkHex), iv);
            c.setAAD(Buffer.from(m.aad));
            const ct = Buffer.concat([c.update(m.plaintext), c.final(), c.getAuthTag()]);
            expect('gcm1:' + Buffer.concat([iv, ct]).toString('base64')).toBe(m.wire);
        });
    }

    test("l'AAD lie chaque champ : changer l'un d'eux fait échouer le déchiffrement", async () => {
        const m = vectors.messages[1]!;
        const meta = m.meta as TranscriptMessageMeta;
        const key = await deriveTranscriptKey(threadKey, vectors.threadId, vectors.transcriptId);
        const variants: Array<Partial<TranscriptMessageMeta>> = [
            { orgId: 'org-2' }, { threadId: 'thread-2' }, { transcriptId: 'tr-9' }, { kind: 'draft' },
            { seq: meta.seq + 1 }, { speakerUserId: 'user-b' }, { keyVersion: meta.keyVersion + 1 },
        ];
        for (const v of variants) {
            await expect(decryptTranscriptMessage(key, { ...meta, ...v }, m.wire)).rejects.toBeDefined();
        }
    });

    test('un message de plus de 4 Kio est refusé, un format inconnu aussi', async () => {
        const key = await deriveTranscriptKey(threadKey, 't', 'x');
        const meta: TranscriptMessageMeta = { orgId: 'o', threadId: 't', transcriptId: 'x', kind: 'final', seq: 1, speakerUserId: 'u', keyVersion: 1 };
        await expect(encryptTranscriptMessage(key, meta, { v: 1, text: 'a'.repeat(5000), lang: 'fr', startMs: 0, endMs: 1 })).rejects.toBeInstanceOf(TranscriptCryptoError);
        await expect(decryptTranscriptMessage(key, meta, 'gcm2:AAAA')).rejects.toBeInstanceOf(TranscriptCryptoError);
    });

    test('le marqueur de trou fait l’aller-retour', async () => {
        const key = await deriveTranscriptKey(threadKey, 't', 'x');
        const meta: TranscriptMessageMeta = { orgId: 'o', threadId: 't', transcriptId: 'x', kind: 'final', seq: 2, speakerUserId: 'u', keyVersion: 1 };
        const wire = await encryptTranscriptMessage(key, meta, { v: 1, text: '', lang: 'fr', startMs: 1000, endMs: 9000, gap: true });
        expect((await decryptTranscriptMessage(key, meta, wire)).gap).toBe(true);
    });
});
