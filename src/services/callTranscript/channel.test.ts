import { describe, expect, test } from 'bun:test';
import { deriveTranscriptKey, type TranscriptContext } from './crypto';
import { openChannelMessage, sealChannelMessage } from './channel';

const ctx: TranscriptContext = { orgId: 'o1', threadId: 't1', transcriptId: 'x1' };
const raw = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const payload = { v: 1 as const, text: 'Bonjour', lang: 'fr', startMs: 0, endMs: 900 };

async function keys() {
    const k = await deriveTranscriptKey(raw, ctx.threadId, ctx.transcriptId);
    return { k, keyFor: async (v: number) => (v === 1 ? k : null) };
}

describe('canal synco-transcript : orateur = expéditeur', () => {
    test("un message de A envoyé par A est affiché", async () => {
        const { k, keyFor } = await keys();
        const wire = await sealChannelMessage(k, 1, ctx, 'alice', 'final', 3, payload);
        const got = await openChannelMessage(ctx, 'alice', wire, keyFor);
        expect(got?.payload.text).toBe('Bonjour');
        expect(got?.meta.speakerUserId).toBe('alice');
        expect(got?.meta.seq).toBe(3);
    });

    test("un membre qui écrit au nom d'un autre (orateur ≠ identité LiveKit de l'émetteur) est ignoré", async () => {
        const { k, keyFor } = await keys();
        // Mallory détient aussi TrK : elle chiffre « comme alice » et envoie depuis sa propre identité.
        const forged = await sealChannelMessage(k, 1, ctx, 'alice', 'final', 3, payload);
        expect(await openChannelMessage(ctx, 'mallory', forged, keyFor)).toBeNull();
    });

    test("une enveloppe qui annonce mallory mais dont l'AAD est celui d'alice ne se déchiffre pas", async () => {
        const { k, keyFor } = await keys();
        const env = JSON.parse(await sealChannelMessage(k, 1, ctx, 'alice', 'final', 3, payload));
        env.sp = 'mallory';
        expect(await openChannelMessage(ctx, 'mallory', JSON.stringify(env), keyFor)).toBeNull();
    });

    test('version de clé inconnue, enveloppe invalide, autre transcription : ignorés', async () => {
        const { k, keyFor } = await keys();
        const wire = await sealChannelMessage(k, 1, ctx, 'alice', 'draft', 0, payload);
        expect(await openChannelMessage(ctx, 'alice', wire, async () => null)).toBeNull();
        expect(await openChannelMessage(ctx, 'alice', '{"k":"x"}', keyFor)).toBeNull();
        expect(await openChannelMessage(ctx, 'alice', 'pas du json', keyFor)).toBeNull();
        expect(await openChannelMessage({ ...ctx, transcriptId: 'x2' }, 'alice', wire, keyFor)).toBeNull();
    });
});
