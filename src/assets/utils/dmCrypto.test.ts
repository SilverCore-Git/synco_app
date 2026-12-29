import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

// D'autres fichiers de test remplacent sfetch pour tout le processus : on le ramène au fetch global, simulé plus bas.
mock.module('@/assets/utils/sfetch', () => ({ default: (path: string, init?: RequestInit) => fetch(path, init) }));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const { importAccountKey, generateAccountKeyBytes } = await import('./e2eeV4');
const kemKey = await import('./kemKey');
const { installFakeKemWorker } = await import('./kemKeyTestkit');
const { clearAllKeyCaches } = await import('./keyCaches');
const { getDMConversationKey, getDMConversationKeyAt, forgetDMConversationKey, rotateDMConversationKey } = await import('./dmCrypto');

/** Rotation de la clé de MP une fois les deux participants en v5 (P4, D47). */

const hex = async (k: CryptoKey) => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('hex');
const realFetch = globalThis.fetch;
afterAll(async () => {
    globalThis.fetch = realFetch;
    c.kemPublicKey.value = null; c.archivedPrivateKeys.value = [];
    user.value = null as never; openedOrg.value = null as never;
    clearAllKeyCaches();
    await kemKey.wipe();
});

let served: any;
let links: Array<{ version: number; chain: string }>;
let rotateStatus = 200;
let rotations = 0;
let old: CryptoKey;

beforeEach(async () => {
    store.clear();
    clearAllKeyCaches();
    installFakeKemWorker();
    rotateStatus = 200; rotations = 0; links = [];
    const ak = await importAccountKey(generateAccountKeyBytes());
    const kem = (await kemKey.generate(ak, 'moi', 'kem')).publicKey;
    const dsa = (await kemKey.generate(ak, 'moi', 'sign-pq')).publicKey;
    // Copie d'avant la migration : scellée pour l'ancienne clé RSA, archivée.
    const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    c.privateKey.value = null;
    c.privateSignKey.value = null;
    c.archivedPrivateKeys.value = [rsa.privateKey];
    c.kemPublicKey.value = kem;
    user.value = { id: 'moi', publicKey: kem, publicSignKey: dsa } as never;
    openedOrg.value = { members: [{ user: { id: 'pair', publicKey: kem, publicSignKey: dsa } }] } as never;
    old = await c.generateSpaceKey();
    served = { version: 1, encryptedKey: await c.encryptSpaceKeyForMember(old, JSON.stringify(await crypto.subtle.exportKey('jwk', rsa.publicKey)), { ctx: 'dm:moi:pair', version: 1 }) };
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
        const path = String(url);
        const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
        if (path.endsWith('/key/chain')) return json({ links });
        if (path.endsWith('/key/rotate')) {
            rotations += 1;
            if (rotateStatus !== 200) return json({ error: 'rotation_lost' }, rotateStatus);
            const b = JSON.parse(String(init!.body));
            served = { version: b.fromVersion + 1, encryptedKey: b.encryptedKeyForMe, creatorId: 'moi', commitment: b.commitment, signature: b.signature, peerCopy: b.encryptedKeyForPeer };
            links = [{ version: served.version, chain: b.chain }];
            return json({ version: served.version });
        }
        if (path.includes('/transitions')) return json([]);
        return json(served);
    }) as never;
});

describe('clé de MP en v5', () => {
    test('session migrée : l’ancienne copie RSA se lit avec la clé archivée', async () => {
        expect(await hex((await getDMConversationKey('pair')).key)).toBe(await hex(old));
    });

    test('rotation : copies pq1, nouvelle clé courante, ancienne retrouvée par la chaîne', async () => {
        expect(await rotateDMConversationKey('pair')).toBe(true);
        expect([served.encryptedKey.startsWith('pq1:'), served.peerCopy.startsWith('pq1:')]).toEqual([true, true]);
        clearAllKeyCaches(); // relecture complète, comme sur un autre appareil
        const now = await getDMConversationKey('pair');
        expect(now.version).toBe(2);
        expect(await hex(now.key)).not.toBe(await hex(old));
        expect(await hex(await getDMConversationKeyAt('pair', 1))).toBe(await hex(old));
    });

    test('version plus récente que la clé en mémoire : relue ; oubli explicite sur évènement', async () => {
        await getDMConversationKey('pair');
        const before = { ...served };
        await rotateDMConversationKey('pair');
        const after = served;
        clearAllKeyCaches();
        served = before;
        expect((await getDMConversationKey('pair')).version).toBe(1);
        served = after;
        expect(await hex(await getDMConversationKeyAt('pair', 2))).not.toBe(await hex(old));
        forgetDMConversationKey('pair');
        expect((await getDMConversationKey('pair')).version).toBe(2);
    });

    test('version 2 sans enveloppe : refusée', async () => {
        await rotateDMConversationKey('pair');
        clearAllKeyCaches();
        served = { version: 2, encryptedKey: served.encryptedKey };
        await expect(getDMConversationKey('pair')).rejects.toThrow();
    });

    test('l’autre participant a déjà renouvelé : sa clé fait foi ; pair en RSA : pas de rotation', async () => {
        rotateStatus = 409;
        expect(await rotateDMConversationKey('pair')).toBe(false);
        openedOrg.value = { members: [{ user: { id: 'pair', publicKey: '{"kty":"RSA","n":"x","e":"AQAB"}' } }] } as never;
        rotations = 0;
        expect(await rotateDMConversationKey('pair')).toBe(false);
        expect(rotations).toBe(0);
    });

    test('rotationDue : une seule tentative, en arrière-plan', async () => {
        served.rotationDue = true;
        await getDMConversationKey('pair');
        for (let i = 0; i < 50 && rotations === 0; i++) await new Promise((r) => setTimeout(r, 20));
        await getDMConversationKey('pair');
        expect(rotations).toBe(1);
    });
});
