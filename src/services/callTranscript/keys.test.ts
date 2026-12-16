import { describe, expect, test } from 'bun:test';
import { createTranscriptKeyring, type KeyringDeps } from './keys';

const aes = (n: number) => crypto.subtle.importKey('raw', Uint8Array.from({ length: 32 }, (_, i) => i + n), 'AES-GCM', true, ['encrypt', 'decrypt']);

async function world() {
    const keys = [await aes(1), await aes(2)];
    let version = 1;
    let finishRotation!: () => void;
    const rotation = new Promise<void>(r => { finishRotation = r; });
    const deps: KeyringDeps = {
        getThreadKey: async () => ({ key: keys[version - 1]!, version }),
        getThreadKeyAtVersion: async (_t, v) => keys[v - 1]!,
        invalidateThreadKey: () => {},
        setCachedThreadKey: () => {},
        // Renouvellement par CET appareil : le cache garde l'ancienne clé jusqu'à sa fin.
        rotateKey: async () => { await rotation; version = 2; return { key: keys[1]!, version: 2, ownEncryptedKey: 'enc' } as never; },
    };
    return { ring: createTranscriptKeyring('t1', 'x1', 'me', deps), finishRotation };
}

describe('clé de transcription et rotation du salon', () => {
    test('pendant le renouvellement, current() n\'est pas servi sous l\'ancienne clé', async () => {
        const w = await world();
        expect((await w.ring.current()).version).toBe(1);
        const renewal = w.ring.refresh('key_rotation_required');
        let settled = false;
        const next = w.ring.current().then(c => { settled = true; return c; });
        await new Promise(r => setTimeout(r, 5));
        expect(settled).toBe(false); // rien ne part sous l'ancienne clé tant que la nouvelle n'est pas là
        w.finishRotation();
        await renewal;
        expect((await next).version).toBe(2);
    });

    test('noteRotation (évènement du salon) renouvelle puis rend la version courante', async () => {
        const w = await world();
        w.finishRotation();
        await w.ring.noteRotation();
        expect((await w.ring.current()).version).toBe(1);
    });
});
