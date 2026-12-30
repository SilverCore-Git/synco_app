import { beforeEach, describe, expect, mock, test } from 'bun:test';

/**
 * Origine d'une clé de salon ou d'espace : une clé que rien ne prouve se lit, elle ne sert jamais à écrire. L'appareil qui
 * l'utilisait déjà continue, et signe sa copie pour les autres.
 */

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    keys: async () => [...store.keys()],
}));
type Call = { path: string; body: any };
let calls: Call[] = [];
let served: (path: string) => Response = () => new Response('[]');
mock.module('@/assets/utils/sfetch', () => ({
    default: async (path: string, init?: { body?: string }) => {
        calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined });
        return served(path);
    },
}));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const { signKeyEnvelope } = await import('./keyEnvelope');
const { openServedThreadKey, openThreadKeyForReading } = await import('./threadKeys');
const { getWorkspaceKey, readWorkspaceKey } = await import('./workspaceCrypto');
const { highestSeenVersion, isPinnedKey, KeyChangedError, pinOrCheckKey, repinKey } = await import('./keyPinning');
const { clearAllKeyCaches } = await import('./keyCaches');
const { deriveKeyAtVersion, setRt1EnvelopeVerifier, UnprovenKeyError } = await import('./keyVersions');
const { adoptCreatedKey, attestKey } = await import('./keyAttestation');

const jwk = async (k: CryptoKey) => JSON.stringify(await crypto.subtle.exportKey('jwk', k));
const ec = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
const [mySign, aliceSign, serverSign] = await Promise.all([ec(), ec(), ec()]);
const [myPub, mySignPub, aliceSignPub] = await Promise.all([jwk(rsa.publicKey), jwk(mySign.publicKey), jwk(aliceSign.publicKey)]);
const aes = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const seal = async (key: CryptoKey) => Buffer.from(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, await crypto.subtle.exportKey('raw', key))).toString('base64');
const settle = () => new Promise((r) => setTimeout(r, 30));

type Ctx = `thread:${string}` | `space:${string}`;
let T = '', S = '', A = '';
beforeEach(() => {
    store.clear();
    clearAllKeyCaches();
    calls = [];
    served = () => new Response('[]');
    setRt1EnvelopeVerifier(null);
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

const bare = async (key: CryptoKey, version = 1) => ({ version, encryptedKey: await seal(key) });
const signedBy = async (key: CryptoKey, ctx: Ctx, version: number, signer: CryptoKey, creatorId = A) =>
    ({ ...await bare(key, version), creatorId, ...await signKeyEnvelope(key, ctx, version, signer) });
const envelopesFor = (path: string) => calls.filter((x) => x.path === path);

describe('appareil neuf, version 1', () => {
    test('clé sans signature : lisible, jamais utilisée pour écrire, ni épinglée ni mémorisée', async () => {
        const key = await aes();
        const access = await bare(key);
        await expect(openServedThreadKey(T, access)).rejects.toBeInstanceOf(UnprovenKeyError);
        expect((await openThreadKeyForReading(T, access)).writable).toBe(false);
        expect(await isPinnedKey(key, `thread:${T}`, 1)).toBe(false);
        expect(await highestSeenVersion(`thread:${T}`)).toBe(0);
        await settle();
        expect(envelopesFor(`/api/threads/${T}/key-envelope`)).toHaveLength(0);
    });

    test('la lire deux fois ne la rend pas utilisable', async () => {
        const access = await bare(await aes());
        await openThreadKeyForReading(T, access);
        await openThreadKeyForReading(T, access);
        await expect(openServedThreadKey(T, access)).rejects.toBeInstanceOf(UnprovenKeyError);
    });

    test('signature d’une clé inconnue, engagement d’une autre clé, créateur inconnu : lecture seule', async () => {
        const key = await aes();
        const good = await signedBy(key, `thread:${T}`, 1, aliceSign.privateKey);
        const cases = [
            await signedBy(key, `thread:${T}`, 1, serverSign.privateKey),
            { ...good, commitment: (await signKeyEnvelope(await aes(), `thread:${T}`, 1, aliceSign.privateKey)).commitment },
            { ...good, creatorId: 'personne' },
        ];
        for (const access of cases) {
            clearAllKeyCaches();
            await expect(openServedThreadKey(T, access)).rejects.toBeInstanceOf(UnprovenKeyError);
        }
    });

    test('légitime : clé signée par un membre, écriture permise', async () => {
        const opened = await openServedThreadKey(T, await signedBy(await aes(), `thread:${T}`, 1, aliceSign.privateKey));
        expect(opened.writable).toBe(true);
    });

    test('légitime : la signature arrive après coup, l’écriture s’ouvre', async () => {
        const key = await aes();
        await expect(openServedThreadKey(T, await bare(key))).rejects.toBeInstanceOf(UnprovenKeyError);
        expect((await openServedThreadKey(T, await signedBy(key, `thread:${T}`, 1, aliceSign.privateKey))).writable).toBe(true);
    });
});

describe('appareil qui utilise déjà le salon', () => {
    test('légitime : sans signature, il continue d’écrire et signe la clé pour les autres, une fois', async () => {
        const key = await aes();
        await pinOrCheckKey(key, `thread:${T}`, 1);
        served = () => new Response('{}');
        expect((await openServedThreadKey(T, await bare(key))).writable).toBe(true);
        clearAllKeyCaches();
        await openServedThreadKey(T, await bare(key));
        await settle();
        const sent = envelopesFor(`/api/threads/${T}/key-envelope`);
        expect(sent.length).toBeGreaterThan(0);
        // L'enveloppe envoyée prouve bien CETTE clé, signée par nous.
        const { keyEnvelopeOrigin } = await import('./keyEnvelope');
        expect(await keyEnvelopeOrigin(key, { ctx: `thread:${T}`, ...sent[0]!.body }, 'moi', mySignPub)).toBe('proven');
    });

    test('une autre clé sans signature est refusée, pas seulement en écriture', async () => {
        await pinOrCheckKey(await aes(), `thread:${T}`, 1);
        await expect(openThreadKeyForReading(T, await bare(await aes()))).rejects.toBeInstanceOf(KeyChangedError);
    });

    test('clé acceptée à la main après une alerte : utilisable ici, jamais garantie aux autres', async () => {
        const key = await aes();
        await pinOrCheckKey(await aes(), `thread:${T}`, 1);
        await repinKey(key, `thread:${T}`, 1);
        expect((await openServedThreadKey(T, await bare(key))).writable).toBe(true);
        expect(await attestKey('thread', T, key, 1)).toBe(false);
        await settle();
        expect(envelopesFor(`/api/threads/${T}/key-envelope`)).toHaveLength(0);
    });

    test('clé tout juste créée ici : épinglée et signée', async () => {
        const key = await aes();
        served = () => new Response('{}');
        await adoptCreatedKey('thread', T, key);
        expect(await isPinnedKey(key, `thread:${T}`, 1)).toBe(true);
        expect(envelopesFor(`/api/threads/${T}/key-envelope`)).toHaveLength(1);
        expect((await openServedThreadKey(T, await bare(key))).writable).toBe(true);
    });
});

describe('versions suivantes', () => {
    test('une clé dérivée d’une clé en lecture seule n’est ni épinglée ni mise en cache', async () => {
        const vectors = (await import('../../../scripts/e2ee-vectors/key-rotation.json')).default;
        const raw = (hex: string) => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)));
        const w = vectors.walk;
        const current = await crypto.subtle.importKey('raw', raw(w.currentKeyHex), 'AES-GCM', true, ['encrypt', 'decrypt']);
        const ctx = w.ctx as Ctx;
        const old = await deriveKeyAtVersion(ctx, { key: current, version: 3, writable: false }, 1, async () => ({ links: w.links, next: null }));
        expect(await isPinnedKey(old, ctx, 1)).toBe(false);
        // Ensuite, la même chaîne depuis une clé prouvée : épinglée.
        await deriveKeyAtVersion(ctx, { key: current, version: 3 }, 1, async () => ({ links: w.links, next: null }));
        expect(await isPinnedKey(old, ctx, 1)).toBe(true);
    });
});

describe('espace', () => {
    const serve = (key: unknown) => { served = (path) => (path.endsWith('/key') ? Response.json(key) : Response.json({ version: 1, members: [{ id: 'x', publicKey: myPub }] })); };

    test('appareil neuf sans signature : lecture seule, et la clé n’est transmise à personne', async () => {
        serve(await bare(await aes()));
        expect((await readWorkspaceKey(S)).writable).toBe(false);
        await expect(getWorkspaceKey(S)).rejects.toBeInstanceOf(UnprovenKeyError);
        await settle();
        expect(envelopesFor(`/api/spaces/${S}/key/missing`)).toHaveLength(0);
        expect(envelopesFor(`/api/spaces/${S}/key/share`)).toHaveLength(0);
    });

    test('légitime : clé signée, ou déjà utilisée ici', async () => {
        const key = await aes();
        serve(await signedBy(key, `space:${S}`, 1, aliceSign.privateKey));
        expect((await getWorkspaceKey(S)).version).toBe(1);
        clearAllKeyCaches();
        serve(await bare(key));
        expect((await getWorkspaceKey(S)).version).toBe(1);
    });
});

describe('salon créé par le runtime (rt1)', () => {
    const rt1 = async (key: CryptoKey) => ({ ...await signedBy(key, `thread:${T}`, 1, aliceSign.privateKey), creatorId: 'rt1:d1' });

    test('enveloppe vérifiée : écriture ; refusée ou vérificateur absent : lecture seule', async () => {
        const access = await rt1(await aes());
        await expect(openServedThreadKey(T, access)).rejects.toBeInstanceOf(UnprovenKeyError);
        setRt1EnvelopeVerifier(async () => false);
        await expect(openServedThreadKey(T, access)).rejects.toBeInstanceOf(UnprovenKeyError);
        const seen: string[] = [];
        setRt1EnvelopeVerifier(async (i) => { seen.push(i.delegationId); return true; });
        expect((await openServedThreadKey(T, { ...access, envelopeDelegationId: 'd2' })).writable).toBe(true);
        expect(seen).toEqual(['d2']);
    });
});
