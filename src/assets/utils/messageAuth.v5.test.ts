import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";

const store = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

const { user, openedOrg } = await import("@/assets/var");
const { decryptThreadMessageV2, decryptDmV2, clientMsgIdOf, revisionOf, isAuthenticatedIv, isAuthenticatedDmNonce, dmClientMsgIdOf, findReplayedMessages } = await import("./messageAuth");
const { formatM4, formatD4, m4Aad, m4Signed, d4Aad, d4Signed, messageKeyId, mkc1Bytes, MKC1_DOMAIN, MESSAGE_DOMAIN } = await import("./msgV5");
const { setMessageKeyLookup } = await import("./msgV5Reader");
const { pqSignPublicKeyFromSeed, pqSignWithSeed } = await import("./pqSig");
const { toB64 } = await import("./pqKem");

const enc = new TextEncoder();
const seed = () => crypto.getRandomValues(new Uint8Array(32));
const aesKey = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

type Cert = { mkid: string; userId: string; deviceId: string; publicKey: string; issuedAt: number; certificate: string; revokedAt: number | null };

/** Compte v5 : identité ML-DSA-87 et clé de messages ML-DSA-44 certifiée (mkc1). */
async function v5Sender(userId: string) {
    const idSeed = seed();
    const mkSeed = seed();
    const identity = pqSignPublicKeyFromSeed("ML-DSA-87", idSeed);
    const publicKey = pqSignPublicKeyFromSeed("ML-DSA-44", mkSeed);
    const mkid = await messageKeyId(publicKey);
    const body = { userId, deviceId: "dev1", mkid, publicKey, issuedAt: 1_700_000_000_000 };
    const cert: Cert = { ...body, certificate: toB64(pqSignWithSeed("ML-DSA-87", idSeed, mkc1Bytes(body), MKC1_DOMAIN)), revokedAt: null };
    return { identity, mkid, cert, signMsg: (b: Uint8Array) => toB64(pqSignWithSeed("ML-DSA-44", mkSeed, b, MESSAGE_DOMAIN)) };
}

let served: Cert[] = [];
setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
afterAll(() => setMessageKeyLookup(null));

async function m4Message(s: Awaited<ReturnType<typeof v5Sender>>, key: CryptoKey, threadId: string, senderId: string, text: string, cid = crypto.randomUUID(), rev = 0) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = toB64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: m4Aad(threadId, senderId, cid, s.mkid, rev) as BufferSource }, key, enc.encode(text))));
    const ivB64 = toB64(iv);
    const signature = s.signMsg(m4Signed(threadId, senderId, cid, s.mkid, ivB64, ct, rev));
    return { ciphertext: ct, iv: formatM4({ iv: ivB64, clientMsgId: cid, mkid: s.mkid, signature, rev }) };
}

async function d4Message(s: Awaited<ReturnType<typeof v5Sender>>, key: CryptoKey, k: number, senderId: string, recipientId: string, text: string, cid = crypto.randomUUID()) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = toB64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: d4Aad(senderId, recipientId, cid, k, s.mkid, 0) as BufferSource }, key, enc.encode(text))));
    const ivB64 = toB64(iv);
    const signature = s.signMsg(d4Signed(senderId, recipientId, cid, k, s.mkid, ivB64, ct, 0));
    return { content: ct, nonce: formatD4({ iv: ivB64, clientMsgId: cid, k, mkid: s.mkid, signature, rev: 0 }), encryptedAesKey: null, selfEncryptedAesKey: null };
}

async function setup() {
    store.clear();
    const alice = await v5Sender("alice");
    served = [alice.cert];
    setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
    (user as any).value = { id: "bob" };
    (openedOrg as any).value = { members: [{ userId: "alice", user: { publicSignKey: alice.identity } }] };
    return alice;
}

const NOW = "2026-12-23T10:00:00.000Z";

describe("salon m4 (E2EE v5, D26-D28)", () => {
    beforeEach(() => store.clear());

    test("aller-retour : vérifié par mkc1 et l'identité ML-DSA-87", async () => {
        const alice = await setup();
        const key = await aesKey();
        const m = await m4Message(alice, key, "t1", "alice", "bonjour");
        expect(isAuthenticatedIv(m.iv)).toBe(true);
        expect(clientMsgIdOf(m.iv)).toBeString();
        expect(revisionOf(m.iv)).toBe(0);
        expect(await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).toEqual({ text: "bonjour", auth: "verified" });
    });

    test("déplacé ou réattribué : le déchiffrement échoue", async () => {
        const alice = await setup();
        const key = await aesKey();
        const m = await m4Message(alice, key, "t1", "alice", "x");
        await expect(decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t2", senderId: "alice", createdAt: NOW })).rejects.toThrow();
        await expect(decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "carol", createdAt: NOW })).rejects.toThrow();
    });

    test("certificat retenu par le serveur, ou d'un autre compte : invalid", async () => {
        const alice = await setup();
        const key = await aesKey();
        const m = await m4Message(alice, key, "t1", "alice", "x");
        served = [];
        expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).auth).toBe("invalid");

        store.clear();
        const carol = await v5Sender("carol");
        served = [{ ...alice.cert, userId: "carol", certificate: carol.cert.certificate }];
        setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
        expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).auth).toBe("invalid");
    });

    test("certificat signé par une autre identité : invalid", async () => {
        const alice = await setup();
        const mallory = await v5Sender("alice");
        const key = await aesKey();
        const m = await m4Message(mallory, key, "t1", "alice", "faux");
        served = [mallory.cert];
        setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
        expect(alice.identity).not.toBe(mallory.identity);
        expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).auth).toBe("invalid");
    });

    test("D28 : clé révoquée, message antérieur vérifié, postérieur ou non daté invalide", async () => {
        const alice = await setup();
        served = [{ ...alice.cert, revokedAt: Date.parse(NOW) }];
        setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
        const key = await aesKey();
        const before = await m4Message(alice, key, "t1", "alice", "avant");
        const after = await m4Message(alice, key, "t1", "alice", "après");
        const undated = await m4Message(alice, key, "t1", "alice", "?");
        expect((await decryptThreadMessageV2(before.ciphertext, before.iv, key, { threadId: "t1", senderId: "alice", createdAt: "2026-12-22T10:00:00Z" })).auth).toBe("verified");
        expect((await decryptThreadMessageV2(after.ciphertext, after.iv, key, { threadId: "t1", senderId: "alice", createdAt: "2026-12-24T10:00:00Z" })).auth).toBe("invalid");
        expect((await decryptThreadMessageV2(undated.ciphertext, undated.iv, key, { threadId: "t1", senderId: "alice" })).auth).toBe("invalid");
    });

    test("rejeu d'un identifiant de message : détecté, invalid", async () => {
        const alice = await setup();
        const key = await aesKey();
        const m = await m4Message(alice, key, "t1", "alice", "x", "cid-1");
        const replayed = findReplayedMessages([
            { id: "a", threadId: "t1", senderId: "alice", iv: m.iv, createdAt: "2026-12-22T10:00:00Z" },
            { id: "b", threadId: "t1", senderId: "alice", iv: m.iv, createdAt: "2026-12-22T11:00:00Z" },
        ]);
        expect([...replayed]).toEqual(["b"]);
        expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW }, true)).auth).toBe("invalid");
    });

    test("expéditeur dont l'identité est EC (v4) : un m4 est invalide", async () => {
        const alice = await setup();
        const ec = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
        (openedOrg as any).value = { members: [{ userId: "alice", user: { publicSignKey: JSON.stringify(await crypto.subtle.exportKey("jwk", ec.publicKey)) } }] };
        const key = await aesKey();
        const m = await m4Message(alice, key, "t1", "alice", "x");
        expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).auth).toBe("invalid");
    });
});

describe("MP d4 (E2EE v5, D27)", () => {
    test("chiffré avec la clé de conversation de version k, vérifié", async () => {
        const alice = await setup();
        const k1 = await aesKey();
        const k2 = await aesKey();
        const msg = await d4Message(alice, k1, 1, "alice", "bob", "salut");
        expect(isAuthenticatedDmNonce(msg.nonce)).toBe(true);
        expect(dmClientMsgIdOf(msg.nonce)).toBeString();
        const asked: number[] = [];
        const keyAt = async (v: number) => { asked.push(v); return v === 1 ? k1 : k2; };
        const r = await decryptDmV2(msg, null, null, { senderId: "alice", recipientId: "bob", createdAt: NOW }, false, keyAt);
        expect(r).toEqual({ text: "salut", auth: "verified" });
        expect(asked).toEqual([1]);
    });

    test("version de clé ou destinataire changés : le déchiffrement échoue ; sans résolveur : erreur", async () => {
        const alice = await setup();
        const k1 = await aesKey();
        const msg = await d4Message(alice, k1, 1, "alice", "bob", "salut");
        const forged = { ...msg, nonce: msg.nonce.replace(/^(d4\.[^.]+\.[^.]+\.)1\./, "$12.") };
        await expect(decryptDmV2(forged, null, null, { senderId: "alice", recipientId: "bob", createdAt: NOW }, false, async () => k1)).rejects.toThrow();
        await expect(decryptDmV2(msg, null, null, { senderId: "alice", recipientId: "carol", createdAt: NOW }, false, async () => k1)).rejects.toThrow();
        await expect(decryptDmV2(msg, null, null, { senderId: "alice", recipientId: "bob", createdAt: NOW })).rejects.toThrow();
    });
});

describe("compte v5 réinitialisé (aucune chaîne vers l'ancienne identité)", () => {
    const since = "2026-12-24T00:00:00.000Z";
    /** Alice a écrit avec une identité v5 qu'elle n'a plus ; son certificat est révoqué par la réinitialisation. */
    async function afterReset() {
        const old = await setup();
        const now = await v5Sender("alice");
        served = [{ ...old.cert, revokedAt: Date.parse(since) }];
        setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
        (openedOrg as any).value = { members: [{ userId: "alice", user: { signIdentity: { publicSignKey: now.identity, since } } }] };
        return old;
    }

    test("salon et MP antérieurs : affichés, jamais vérifiés", async () => {
        const old = await afterReset();
        const key = await aesKey();
        const m = await m4Message(old, key, "t1", "alice", "avant");
        expect(await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).toEqual({ text: "avant", auth: "unsigned" });
        const d = await d4Message(old, key, 1, "alice", "bob", "avant");
        expect((await decryptDmV2(d, null, null, { senderId: "alice", recipientId: "bob", createdAt: NOW }, false, async () => key)).auth).toBe("unsigned");
    });

    test("postérieurs, sans date, ou signature du message fausse : masqués", async () => {
        const old = await afterReset();
        const key = await aesKey();
        const m = await m4Message(old, key, "t1", "alice", "x");
        for (const createdAt of ["2026-12-25T00:00:00.000Z", undefined]) {
            expect((await decryptThreadMessageV2(m.ciphertext, m.iv, key, { threadId: "t1", senderId: "alice", createdAt })).auth).toBe("invalid");
        }
        const forged = await m4Message({ ...old, signMsg: (await v5Sender("alice")).signMsg }, key, "t1", "alice", "faux");
        expect((await decryptThreadMessageV2(forged.ciphertext, forged.iv, key, { threadId: "t1", senderId: "alice", createdAt: NOW })).auth).toBe("invalid");
    });
});
