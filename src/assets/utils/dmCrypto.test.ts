import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    keys: async () => [...store.keys()],
}));

// D'autres fichiers de test remplacent sfetch pour tout le processus : on le ramène au fetch global, simulé plus bas.
mock.module('@/assets/utils/sfetch', () => ({ default: (path: string, init?: RequestInit) => fetch(path, init) }));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const { importAccountKey, generateAccountKeyBytes } = await import('./e2eeV4');
const kemKey = await import('./kemKey');
const { installFakeKemWorker } = await import('./kemKeyTestkit');
const { clearAllKeyCaches } = await import('./keyCaches');
const { getDMConversationKey, getDMConversationKeyAt, forgetDMConversationKey, rotateDMConversationKey, renewDMConversationKey, peekDMConversationKey, DmKeyUnusableError } = await import('./dmCrypto');
const { UnprovenKeyError } = await import('./keyVersions');
const { pinOrCheckKey } = await import('./keyPinning');
const { signKeyEnvelope } = await import('./keyEnvelope');
const { resolveFileKek, resolveFileKekAtVersion, resolveFileKekAtVersionForWriting } = await import('./fileKeys');
const { encryptDm } = await import('./messageAuth');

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
let mine: { kem: string; dsa: string };
let attested: any[] = [];
let createStatus = 201;
/** Clé que l'autre vient de créer (409). */
let his: any = null;
let created: any[] = [];
let rotateBody: any = null;
/** Copies d'anciennes versions encore servies (`?version=`). */
let kept: Record<number, string> = {};
const usedHere = () => pinOrCheckKey(old, 'dm:pair', 1);
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(async () => {
    store.clear();
    clearAllKeyCaches();
    installFakeKemWorker();
    rotateStatus = 200; rotations = 0; links = []; attested = []; created = []; createStatus = 201; rotateBody = null; kept = {};
    const ak = await importAccountKey(generateAccountKeyBytes());
    const kem = (await kemKey.generate(ak, 'moi', 'kem')).publicKey;
    const dsa = (await kemKey.generate(ak, 'moi', 'sign-pq')).publicKey;
    // Copie d'avant la migration : scellée pour l'ancienne clé RSA, archivée.
    const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    c.privateKey.value = null;
    c.privateSignKey.value = null;
    c.archivedPrivateKeys.value = [rsa.privateKey];
    c.kemPublicKey.value = kem;
    mine = { kem, dsa };
    user.value = { id: 'moi', publicKey: kem, publicSignKey: dsa } as never;
    openedOrg.value = { members: [{ userId: 'pair', user: { id: 'pair', publicKey: kem, publicSignKey: dsa } }] } as never;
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
            rotateBody = b;
            served = { version: b.fromVersion + 1, encryptedKey: b.encryptedKeyForMe, creatorId: 'moi', commitment: b.commitment, signature: b.signature, peerCopy: b.encryptedKeyForPeer };
            links = b.chain ? [{ version: served.version, chain: b.chain }, ...links] : links;
            return json({ version: served.version });
        }
        if (path.includes('/transitions')) return json([]);
        if (path.endsWith('/key/envelope')) { attested.push(JSON.parse(String(init!.body))); return json({ signed: 2 }); }
        const wanted = /[?]version=(\d+)$/.exec(path)?.[1];
        if (wanted) return kept[+wanted] ? json({ version: +wanted, encryptedKey: kept[+wanted] }) : json({}, 404);
        if (init?.method === 'POST') { created.push(JSON.parse(String(init.body))); if (createStatus === 409) served = his; return json({}, createStatus); }
        if (!served) return json({ error: 'Key not found' }, 404);
        if (!served.encryptedKey) return json({ error: 'Key not found', currentVersion: served.version }, 404);
        return json(served);
    }) as never;
    await usedHere(); // appareil qui utilisait déjà la conversation ; un appareil neuf vide ses épingles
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
        clearAllKeyCaches(); store.clear(); // autre appareil, encore en version 1
        await usedHere();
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
        await expect(peekDMConversationKey('pair')).rejects.toThrow();
    });

    test('l’autre participant a déjà renouvelé : sa clé fait foi ; pair en RSA : pas de rotation', async () => {
        rotateStatus = 409;
        expect(await rotateDMConversationKey('pair')).toBe(false);
        openedOrg.value = { members: [{ userId: 'pair', user: { id: 'pair', publicKey: '{"kty":"RSA","n":"x","e":"AQAB"}' } }] } as never;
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

describe('origine de la clé de conversation', () => {
    const dm = () => encryptDm('secret', mine.kem, mine.kem, { senderId: 'moi', recipientId: 'pair' });
    const signed = async (key: CryptoKey, version: number, creatorId: string) =>
        ({ creatorId, ...await signKeyEnvelope(key, creatorId === 'moi' ? 'dm:pair' : 'dm:moi', version) });
    const sealed = (key: CryptoKey, version: number) => c.encryptSpaceKeyForMember(key, mine.kem, { ctx: 'dm:moi:pair', version });

    test('appareil neuf, clé sans enveloppe : lecture seule, ni message ni pièce jointe', async () => {
        store.clear();
        expect((await peekDMConversationKey('pair'))!.writable).toBe(false);
        expect(await hex(await getDMConversationKeyAt('pair', 1))).toBe(await hex(old));
        expect(await hex(await resolveFileKekAtVersion({ dmPeerId: 'pair' }, 1))).toBe(await hex(old));
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(UnprovenKeyError);
        await expect(resolveFileKek({ dmPeerId: 'pair' })).rejects.toBeInstanceOf(UnprovenKeyError);
        await expect(resolveFileKekAtVersionForWriting({ dmPeerId: 'pair' }, 1)).rejects.toBeInstanceOf(UnprovenKeyError);
        c.messageKeyId.value = 'mk-test';
        try { await expect(dm()).rejects.toBeInstanceOf(UnprovenKeyError); } finally { c.messageKeyId.value = null; }
        await settle();
        expect([attested.length, rotations]).toEqual([0, 0]);
        expect([...store.keys()].filter((k) => k.startsWith('key-'))).toEqual([]);
    });

    test('pièces jointes d’un compte v4 : même règle ; son texte `d2` ne dépend pas de cette clé', async () => {
        store.clear();
        // Compte v4 : RSA + ECDSA, pas d’identité dans le Worker.
        const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
        const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const pub = JSON.stringify(await crypto.subtle.exportKey('jwk', rsa.publicKey));
        await kemKey.wipe();
        c.kemPublicKey.value = null; c.archivedPrivateKeys.value = [];
        c.privateKey.value = rsa.privateKey; c.privateSignKey.value = ec.privateKey;
        user.value = { id: 'moi', publicKey: pub, publicSignKey: JSON.stringify(await crypto.subtle.exportKey('jwk', ec.publicKey)) } as never;
        served = { version: 1, encryptedKey: await c.encryptSpaceKeyForMember(old, pub, { ctx: 'dm:moi:pair', version: 1 }) };
        try {
            await expect(resolveFileKek({ dmPeerId: 'pair' })).rejects.toBeInstanceOf(UnprovenKeyError);
            expect((await dm()).iv.startsWith('d2.')).toBe(true);
            // Une fois signée, elle s’écrit.
            served = { ...served, creatorId: 'moi', ...await signKeyEnvelope(old, 'dm:pair', 1) };
            expect((await resolveFileKek({ dmPeerId: 'pair' })).version).toBe(1);
        } finally { c.privateKey.value = null; c.privateSignKey.value = null; }
    });

    test('appareil qui l’utilisait déjà : continue d’écrire et signe la clé, une fois', async () => {
        await getDMConversationKey('pair');
        await settle();
        expect(attested.map((a) => a.version)).toEqual([1]);
        forgetDMConversationKey('pair');
        await getDMConversationKey('pair');
        await settle();
        expect(attested.length).toBe(1);
    });

    test('la preuve arrive (signée par l’un ou l’autre) : l’écriture s’ouvre sans rouvrir la session', async () => {
        for (const by of ['moi', 'pair']) {
            store.clear(); clearAllKeyCaches();
            const bare = { version: 1, encryptedKey: served.encryptedKey };
            served = bare;
            await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(UnprovenKeyError);
            served = { ...bare, ...await signed(old, 1, by) };
            expect((await getDMConversationKey('pair')).version).toBe(1);
        }
    });

    test('enveloppe signée par un tiers, ou pour une autre clé : reste en lecture seule', async () => {
        store.clear();
        served = { ...served, ...await signed(old, 1, 'moi'), creatorId: 'tiers' };
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(UnprovenKeyError);
        served = { ...served, ...await signed(await c.generateSpaceKey(), 1, 'moi') };
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(UnprovenKeyError);
    });

    test('retour à une version antérieure : refusé, même en lecture', async () => {
        const before = { ...served };
        await rotateDMConversationKey('pair');
        clearAllKeyCaches();
        served = before;
        await expect(peekDMConversationKey('pair')).rejects.toThrow();
        await expect(getDMConversationKey('pair')).rejects.toThrow();
    });

    test('conversation neuve : créée ici, écriture immédiate, y compris à la session suivante', async () => {
        store.clear(); served = null;
        expect(await peekDMConversationKey('pair')).toBeNull();
        expect(created.length).toBe(0); // ouvrir la conversation ne crée rien
        const [a, b] = await Promise.all([getDMConversationKey('pair'), getDMConversationKey('pair')]);
        expect([created.length, await hex(a.key)]).toEqual([1, await hex(b.key)]);
        clearAllKeyCaches();
        served = { version: 1, encryptedKey: created[0].encryptedKeyForMe }; // l'API a perdu l'enveloppe
        expect((await getDMConversationKey('pair')).version).toBe(1);
    });

    test('créée par l’autre au même moment, sans enveloppe : la sienne se lit, rien ne s’écrit', async () => {
        store.clear(); his = served; served = null; createStatus = 409;
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(UnprovenKeyError);
        expect(created.length).toBe(1);
        expect((await peekDMConversationKey('pair'))!.writable).toBe(false);
    });

    test('nouvelle clé demandée : signée, historique gardé par la chaîne', async () => {
        store.clear();
        expect(await renewDMConversationKey('pair')).toBe(true);
        expect([rotateBody.manual, rotateBody.fromVersion, !!rotateBody.chain]).toEqual([true, 1, true]);
        expect((await getDMConversationKey('pair')).version).toBe(2);
        expect(await hex(await getDMConversationKeyAt('pair', 1))).toBe(await hex(old));
        expect(await renewDMConversationKey('pair')).toBe(false); // déjà utilisable : rien à faire
        expect(rotations).toBe(1);
    });

    test('compte réinitialisé : clé qui ne s’ouvre plus, puis nouvelle clé sans maillon', async () => {
        store.clear();
        c.archivedPrivateKeys.value = [];
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(DmKeyUnusableError);
        expect(await renewDMConversationKey('pair')).toBe(true);
        expect([rotateBody.fromVersion, rotateBody.chain]).toEqual([1, undefined]);
        expect((await getDMConversationKey('pair')).version).toBe(2);
        // Copie disparue côté API : même issue.
        clearAllKeyCaches(); store.clear(); served = { version: 4 };
        await expect(getDMConversationKey('pair')).rejects.toBeInstanceOf(DmKeyUnusableError);
        expect(await renewDMConversationKey('pair')).toBe(true);
        expect(rotateBody.fromVersion).toBe(4);
    });

    test('l’autre a repris sans maillon : l’ancienne copie se lit toujours ; elle ne sert à écrire que si elle était connue', async () => {
        kept[1] = served.encryptedKey;
        const next = await c.generateSpaceKey();
        served = { version: 2, encryptedKey: await sealed(next, 2), ...await signed(next, 2, 'pair') };
        expect(await hex(await getDMConversationKeyAt('pair', 1))).toBe(await hex(old));
        expect(await hex(await resolveFileKekAtVersionForWriting({ dmPeerId: 'pair' }, 1))).toBe(await hex(old));
        clearAllKeyCaches(); store.clear();
        expect(await hex(await getDMConversationKeyAt('pair', 1))).toBe(await hex(old));
        await expect(resolveFileKekAtVersionForWriting({ dmPeerId: 'pair' }, 1)).rejects.toBeInstanceOf(UnprovenKeyError);
        // Avec un maillon présent, la copie n'est jamais demandée : un maillon faux est refusé.
        clearAllKeyCaches();
        links = [{ version: 2, chain: `skc1.${'A'.repeat(80)}` }];
        await expect(getDMConversationKeyAt('pair', 1)).rejects.toThrow();
    });

    test('clé de l’autre changée sans preuve : pas de nouvelle clé', async () => {
        store.clear();
        const { requireTrustedKey } = await import('./keyTrust');
        await requireTrustedKey('pair', mine.kem);
        const ak = await importAccountKey(generateAccountKeyBytes());
        const { KemKeyHolder } = await import('./kemKeyCore');
        const other = (await new KemKeyHolder().generate({ op: 'generate', ak, userId: 'autre', slot: 'kem' })).publicKey;
        openedOrg.value = { members: [{ userId: 'pair', user: { id: 'pair', publicKey: other, publicSignKey: mine.dsa } }] } as never;
        await expect(renewDMConversationKey('pair')).rejects.toThrow();
        expect(rotations).toBe(0);
    });
});
