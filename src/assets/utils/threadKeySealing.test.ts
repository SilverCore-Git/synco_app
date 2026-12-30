import { afterAll, describe, expect, mock, test } from 'bun:test';

// Seul keyTrust est simulé : un mock de './crypto' fuirait vers les autres fichiers de la suite (bun partage le registre
// des modules), d'où des clés factices ailleurs. La cryptographie est donc la vraie.
const realKeyTrust = { ...await import('./keyTrust') };
afterAll(() => { mock.module('./keyTrust', () => realKeyTrust); });
mock.module('./keyTrust', () => ({
    // Clé épinglée qui a changé : refusée, comme resolveRecipientKey le fait (audit FC1).
    preloadIdentityChains: async () => {},
    resolveRecipientKey: async (id: string, pub: string) => { if (id === 'changed') throw new Error('changed'); return pub; },
}));
const { decryptThreadKeyWithRsa, privateKey } = await import('./crypto');
const { sealNewThreadKey, ownE2eeProblem, hasUsableKey, newThreadId } = await import('./threadKeySealing');

const THREAD = '3f6c2a1e-9b8d-4c7a-8e5f-1a2b3c4d5e6f';

async function rsaPair() {
    const pair = await crypto.subtle.generateKey(
        { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt'],
    );
    return { privateKey: pair.privateKey, publicKey: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey)) };
}

describe('scellement de la clé d’un nouveau salon', () => {
    test('chaque destinataire valide reçoit sa copie ; sans clé, clé changée ou doublon : signalé, pas servi', async () => {
        const a = await rsaPair();
        const changed = await rsaPair();
        const { threadKey, keys, skipped } = await sealNewThreadKey(THREAD, [
            { id: 'a', publicKey: a.publicKey },
            { id: 'b', publicKey: null },
            { id: 'c', publicKey: 'pas une jwk' },
            { id: 'changed', publicKey: changed.publicKey },
            { id: 'a', publicKey: a.publicKey },
        ]);
        expect(keys.map(k => k.userId)).toEqual(['a']);
        expect(skipped).toEqual(['b', 'c', 'changed']);
        const opened = await decryptThreadKeyWithRsa(keys[0]!.encryptedKey, a.privateKey, { ctx: `thread:${THREAD}`, version: 1 });
        const raw = (k: CryptoKey) => crypto.subtle.exportKey('raw', k).then(b => Array.from(new Uint8Array(b)));
        expect(await raw(opened)).toEqual(await raw(threadKey));
    });

    test('identifiant tiré par le client : UUID v4 en minuscules (D19)', () => {
        const id = newThreadId();
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(newThreadId()).not.toBe(id);
    });

    test('l’utilisateur courant doit avoir sa clé et une session déverrouillée', async () => {
        expect(hasUsableKey({ id: 'x', publicKey: ' {"k":1}' })).toBe(true);
        expect(ownE2eeProblem({ id: 'me', publicKey: null })).toContain('clé publique');
        privateKey.value = null;
        expect(ownE2eeProblem({ id: 'me', publicKey: '{"k":1}' })).toContain('déverrouillée');
        privateKey.value = (await rsaPair()).privateKey;
        expect(ownE2eeProblem({ id: 'me', publicKey: '{"k":1}' })).toBeNull();
        privateKey.value = null;
    });
});
