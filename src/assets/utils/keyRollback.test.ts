import { beforeEach, describe, expect, mock, test } from 'bun:test';

/** Retour en arrière d'une clé COURANTE de salon ou d'espace : refusé, sans gêner la relecture ni une réponse en retard. */

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    keys: async () => [...store.keys()],
}));
let served: (path: string) => Response = () => new Response('[]');
mock.module('@/assets/utils/sfetch', () => ({ default: async (path: string) => served(path) }));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const { signKeyEnvelope } = await import('./keyEnvelope');
const { openServedThreadKey } = await import('./threadKeys');
const { getWorkspaceKey } = await import('./workspaceCrypto');
const { forgetKeyPins, highestSeenVersion, pinOrCheckKey } = await import('./keyPinning');
const { clearAllKeyCaches } = await import('./keyCaches');

const jwk = async (k: CryptoKey) => JSON.stringify(await crypto.subtle.exportKey('jwk', k));
const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
const mySign = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const aliceSign = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const [myPub, mySignPub, aliceSignPub] = await Promise.all([jwk(rsa.publicKey), jwk(mySign.publicKey), jwk(aliceSign.publicKey)]);
// Clé et scellé faits ici : d'autres fichiers de tests remplacent ces fonctions de ./crypto pour toute la suite.
const aes = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const seal = async (key: CryptoKey) => Buffer.from(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, await crypto.subtle.exportKey('raw', key))).toString('base64');
const raw = async (k: CryptoKey) => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('hex');

let T = '', S = '', A = '';
beforeEach(() => {
    store.clear();
    clearAllKeyCaches();
    const id = crypto.randomUUID();
    [T, S, A] = [`t-${id}`, `s-${id}`, `a-${id}`];
    c.privateKey.value = rsa.privateKey;
    c.privateSignKey.value = mySign.privateKey;
    user.value = { id: 'moi', publicKey: myPub, publicSignKey: mySignPub } as never;
    openedOrg.value = {
        id: 'o', members: [{ userId: A, user: { id: A, publicSignKey: aliceSignPub } }],
        home: { threads: [{ id: T, membersId: ['moi', A] }] }, spaces: [{ id: S, membersId: ['moi', A], threads: [] }],
    } as never;
});

const copy = async (key: CryptoKey, ctx: `thread:${string}` | `space:${string}`, version: number, signed = true) => ({
    version, encryptedKey: await seal(key),
    ...(signed ? { creatorId: A, ...(await signKeyEnvelope(key, ctx, version, aliceSign.privateKey)) } : {}),
});

describe('salon', () => {
    test('après la version 7, une version 1 sans enveloppe est refusée', async () => {
        await openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 7));
        clearAllKeyCaches();
        await expect(openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 1, false))).rejects.toMatchObject({ name: 'KeyEnvelopeError', reason: 'rolled-back' });
        expect(await highestSeenVersion(`thread:${T}`)).toBe(7);
    });

    test('une ancienne version, même signée, est refusée comme clé courante', async () => {
        await openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 7));
        clearAllKeyCaches();
        await expect(openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 6))).rejects.toMatchObject({ reason: 'rolled-back' });
    });

    test('appareil déjà installé : les épingles existantes donnent la plus haute version', async () => {
        await pinOrCheckKey(await aes(), `thread:${T}`, 2);
        await pinOrCheckKey(await aes(), `thread:${T}`, 11);
        await pinOrCheckKey(await aes(), `thread:${T}-autre`, 30);
        expect(await highestSeenVersion(`thread:${T}`, async () => [...store.keys()])).toBe(11);
    });

    test('légitime : même version rouverte, puis version suivante', async () => {
        const k7 = await aes();
        await openServedThreadKey(T, await copy(k7, `thread:${T}`, 7));
        clearAllKeyCaches();
        expect(await raw((await openServedThreadKey(T, await copy(k7, `thread:${T}`, 7))).key)).toBe(await raw(k7));
        const k8 = await aes();
        expect((await openServedThreadKey(T, await copy(k8, `thread:${T}`, 8))).version).toBe(8);
    });

    test('réponse en retard : la clé plus récente en cache est gardée, sans erreur', async () => {
        const k7 = await aes();
        await openServedThreadKey(T, await copy(k7, `thread:${T}`, 7));
        const late = await openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 6));
        expect(late.version).toBe(7);
        expect(await raw(late.key)).toBe(await raw(k7));
    });

    test('une version annoncée mais refusée n’est pas mémorisée', async () => {
        await openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 2));
        clearAllKeyCaches();
        await expect(openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 99, false))).rejects.toMatchObject({ reason: 'untrusted-creator' });
        expect(await highestSeenVersion(`thread:${T}`)).toBe(2);
    });
});

describe('espace', () => {
    const serve = (key: unknown) => { served = (path) => (path.endsWith('/key') ? Response.json(key) : Response.json({ version: 0, members: [] })); };

    test('après la version 3, une version 1 sans enveloppe est refusée', async () => {
        serve(await copy(await aes(), `space:${S}`, 3));
        expect((await getWorkspaceKey(S)).version).toBe(3);
        clearAllKeyCaches();
        serve(await copy(await aes(), `space:${S}`, 1, false));
        await expect(getWorkspaceKey(S)).rejects.toMatchObject({ reason: 'rolled-back' });
    });
});

test('oublier un contexte oublie aussi sa plus haute version', async () => {
    await openServedThreadKey(T, await copy(await aes(), `thread:${T}`, 4));
    await forgetKeyPins(`thread:${T}`, async () => [...store.keys()]);
    expect(await highestSeenVersion(`thread:${T}`)).toBe(0);
});
