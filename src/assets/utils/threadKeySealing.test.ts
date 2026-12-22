import { describe, expect, mock, test } from 'bun:test';
import { ref } from 'vue';

const unlocked = ref(true);
const priv = ref<unknown>({});
mock.module('./crypto', () => ({
    generateThreadKey: async () => 'K',
    encryptThreadKeyForMember: async (_k: string, pub: string) => `enc(${pub})`,
    E2EEUnloked: unlocked,
    privateKey: priv,
}));
mock.module('./keyTrust', () => ({
    // Clé épinglée qui a changé : refusée, comme resolveRecipientKey le fait (audit FC1).
    resolveRecipientKey: async (id: string, pub: string) => { if (id === 'changed') throw new Error('changed'); return pub; },
}));
const { sealNewThreadKey, ownE2eeProblem, hasUsableKey } = await import('./threadKeySealing');

describe('scellement de la clé d’un nouveau salon', () => {
    test('chaque destinataire valide reçoit sa copie ; sans clé, clé changée ou doublon : signalé, pas servi', async () => {
        const { keys, skipped } = await sealNewThreadKey([
            { id: 'a', publicKey: '{"k":1}' },
            { id: 'b', publicKey: null },
            { id: 'c', publicKey: 'pas une jwk' },
            { id: 'changed', publicKey: '{"k":2}' },
            { id: 'a', publicKey: '{"k":1}' },
        ]);
        expect(keys).toEqual([{ userId: 'a', encryptedKey: 'enc({"k":1})' }]);
        expect(skipped).toEqual(['b', 'c', 'changed']);
    });

    test('l’utilisateur courant doit avoir sa clé, une session déverrouillée et sa clé privée', () => {
        expect(hasUsableKey({ id: 'x', publicKey: ' {"k":1}' })).toBe(true);
        expect(ownE2eeProblem({ id: 'me', publicKey: null })).toContain('clé publique');
        expect(ownE2eeProblem({ id: 'me', publicKey: '{"k":1}' })).toBeNull();
        unlocked.value = false;
        expect(ownE2eeProblem({ id: 'me', publicKey: '{"k":1}' })).toContain('déverrouillée');
        unlocked.value = true;
        priv.value = null;
        expect(ownE2eeProblem({ id: 'me', publicKey: '{"k":1}' })).toContain('clé privée');
    });
});
