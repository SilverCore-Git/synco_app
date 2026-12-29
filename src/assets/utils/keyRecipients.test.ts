import { beforeEach, describe, expect, mock, test } from 'bun:test';

/** Destinataires listés par le serveur : absents de la liste affichée, rien ; jamais vus, annoncés par l'appareil. */
const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    keys: async () => [...store.keys()],
}));
type Call = { path: string; body: any };
let calls: Call[] = [];
let served: (path: string) => Response = () => new Response('{}');
mock.module('@/assets/utils/sfetch', () => ({
    default: async (path: string, init?: { body?: string }) => { calls.push({ path, body: init?.body ? JSON.parse(init.body) : undefined }); return served(path); },
}));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const { rotateKey, defaultRotationDeps } = await import('./keyRotation');
const { isShownMember, readAccessGrants, shownMemberIds, UnknownRecipientError, dismissAccessGrants } = await import('./keyRecipients');
const { shareWorkspaceKeyWithMissingMembers } = await import('./workspaceCrypto');
const { trustKey } = await import('./keyTrust');
const { clearAllKeyCaches } = await import('./keyCaches');

const jwk = async (k: CryptoKey) => JSON.stringify(await crypto.subtle.exportKey('jwk', k));
const rsa = () => crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
const [mine, bobK, eveK] = await Promise.all([rsa(), rsa(), rsa()]);
const sign = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const [myPub, bobPub, evePub, mySignPub] = await Promise.all([jwk(mine.publicKey), jwk(bobK.publicKey), jwk(eveK.publicKey), jwk(sign.publicKey)]);
const aes = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const settle = () => new Promise((r) => setTimeout(r, 20));

let T = '', S = '', ORG = '';
const org = (members: string[], space: string[] = ['moi', 'bob'], priv: string[] | null = null) => ({
    id: ORG, ownerId: 'chef', members: members.map((id) => ({ userId: id, user: { id } })), home: { threads: [] },
    spaces: [{ id: S, membersId: space, threads: [], categories: [{ id: 'c', threads: [{ id: T, isPrivate: !!priv, membersId: priv ?? [] }] }] }],
});
beforeEach(() => {
    store.clear(); clearAllKeyCaches(); calls = []; served = () => new Response('{}');
    const id = crypto.randomUUID();
    [T, S, ORG] = [`t-${id}`, `s-${id}`, `o-${id}`];
    c.privateKey.value = mine.privateKey; c.privateSignKey.value = sign.privateKey;
    user.value = { id: 'moi', publicKey: myPub, publicSignKey: mySignPub } as never;
    openedOrg.value = org(['moi', 'bob', 'chef']) as never;
});

/** Rotation contre une API qui choisit les destinataires. */
const rotate = async (recipients: Array<{ userId: string; publicKey: string }>, manual?: boolean) => {
    const deps = defaultRotationDeps();
    const sent: string[] = [];
    let claimed: unknown;
    // Clé et scellé faits ici : d'autres fichiers de tests remplacent ces fonctions de ./crypto pour toute la suite.
    deps.crypto.generate = async () => aes();
    deps.crypto.sealFor = async (_k, _key, userId) => `copie-${userId}`;
    deps.api = { request: async (_m, p, b: any) => {
        if (p.endsWith('/claim')) { claimed = b; return { status: 200, body: { rotationId: 'r', epoch: 1, fromVersion: 1, toVersion: 2, recipientCount: recipients.length } }; }
        if (p.includes('/recipients')) return { status: 200, body: { recipients, next: null } };
        if (p.endsWith('/copies')) { sent.push(...b.copies.map((x: any) => x.userId)); return { status: 201, body: {} }; }
        return { status: 200, body: { version: 2 } };
    } };
    const run = rotateKey('thread', T, { key: await aes(), version: 1 }, { selfId: 'moi', manual }, deps);
    return { run, sent, claimed: () => claimed };
};

describe('renouvellement', () => {
    test('destinataire absent de la liste affichée : arrêt, aucune copie envoyée', async () => {
        const { run, sent } = await rotate([{ userId: 'moi', publicKey: myPub }, { userId: 'fantome', publicKey: evePub }]);
        await expect(run).rejects.toBeInstanceOf(UnknownRecipientError);
        expect(sent).toEqual([]);
    });

    test('légitime : un membre jamais vu reçoit la clé, et son accès est annoncé', async () => {
        const { run, sent } = await rotate([{ userId: 'moi', publicKey: myPub }, { userId: 'bob', publicKey: bobPub }]);
        expect((await run).version).toBe(2);
        expect(sent).toEqual(['moi', 'bob']);
        expect(await readAccessGrants('thread', T)).toEqual(['bob']);
        await dismissAccessGrants('thread', T);
        expect(await readAccessGrants('thread', T)).toEqual([]);
    });

    test('légitime : un membre déjà connu n’est pas annoncé', async () => {
        await trustKey('bob', bobPub);
        await (await rotate([{ userId: 'bob', publicKey: bobPub }])).run;
        expect(await readAccessGrants('thread', T)).toEqual([]);
    });
});

describe('nouvelle clé demandée par une personne', () => {
    const me = () => [{ userId: 'moi', publicKey: myPub }];
    test('la demande est annoncée au serveur, et donne la version suivante', async () => {
        const { run, claimed } = await rotate(me(), true);
        expect((await run).version).toBe(2);
        expect(claimed()).toEqual({ manual: true });
    });
    test('une rotation automatique ne se fait pas passer pour une demande', async () => {
        const { run, claimed } = await rotate(me());
        await run;
        expect(claimed()).toEqual({});
    });
});

describe('liste affichée', () => {
    test('salon d’espace, salon privé, propriétaire de l’organisation', () => {
        openedOrg.value = org(['moi', 'bob', 'eve', 'chef']) as never;
        expect([...shownMemberIds('thread', T)].sort()).toEqual(['bob', 'chef', 'moi']);
        expect(shownMemberIds('space', S).has('eve')).toBe(false);
        openedOrg.value = org(['moi', 'bob', 'eve', 'chef'], ['moi', 'bob', 'eve'], ['moi', 'eve']) as never;
        expect([...shownMemberIds('thread', T)].sort()).toEqual(['chef', 'eve', 'moi']);
    });

    test('légitime : un membre tout juste ajouté apparaît après relecture', async () => {
        const realNow = Date.now;
        Date.now = () => realNow() + 3_600_000;
        try {
            served = () => Response.json(org(['moi', 'bob', 'chef', 'nouvelle'], ['moi', 'bob', 'nouvelle']));
            expect(await isShownMember('space', S, 'nouvelle')).toBe(true);
            expect(openedOrg.value?.members.some((m: any) => m.userId === 'nouvelle')).toBe(true);
        } finally { Date.now = realNow; }
    });
});

test('partage d’une clé d’espace : le membre affiché reçoit et est annoncé, l’autre ne reçoit rien', async () => {
    served = (p) => (p.endsWith('/key/missing') ? Response.json({ version: 1, members: [{ id: 'bob', publicKey: bobPub }, { id: 'fantome', publicKey: evePub }] }) : new Response('{}'));
    await shareWorkspaceKeyWithMissingMembers(S, await aes(), 1, true);
    await settle();
    const share = calls.find((x) => x.path.endsWith('/key/share'))!;
    expect(share.body.keys.map((k: any) => k.userId)).toEqual(['bob']);
    expect(await readAccessGrants('space', S)).toEqual(['bob']);
});
