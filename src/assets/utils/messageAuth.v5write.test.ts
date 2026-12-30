import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

const store = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

/**
 * E2EE v5 (P2) : un compte v5 ÉCRIT m4 / d4 (D27) et m5 / d5 (D31) avec la clé de messages ML-DSA-44 du
 * Worker ; un autre membre les lit et les vérifie (certificat mkc1, identité ML-DSA-87).
 */

const { user, openedOrg } = await import("@/assets/var");
const crypto_ = await import("./crypto");
const kemKey = await import("./kemKey");
const { installFakeKemWorker } = await import("./kemKeyTestkit");
const {
    decryptThreadMessageV2, decryptDmV2, encryptThreadMessage, encryptAgentThreadMessage, encryptDmV4, encryptDmV5,
    encryptDm, isAgentIv, isAgentDmNonce, isConversationKeyDm, clientMsgIdOf, revisionOf, dmClientMsgIdOf, dmRevisionOf, MessageAuthError,
} = await import("./messageAuth");
const { messageKeyId, mkc1Bytes, MKC1_DOMAIN, isM4Iv, isM5Iv, isD4Nonce, isD5Nonce } = await import("./msgV5");
const { setMessageKeyLookup } = await import("./msgV5Reader");
const { importAccountKey, generateAccountKeyBytes } = await import("./e2eeV4");
const { toB64 } = await import("./pqKem");

type Cert = { mkid: string; userId: string; deviceId: string; publicKey: string; issuedAt: number; certificate: string; revokedAt: number | null };
let served: Cert[] = [];
const NOW = "2026-12-23T10:00:00.000Z";
const aesKey = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

beforeAll(async () => {
    installFakeKemWorker();
    const ak = await importAccountKey(generateAccountKeyBytes());
    const kem = await kemKey.generate(ak, "alice", "kem");
    const identity = await kemKey.generate(ak, "alice", "sign-pq");
    const mk = await kemKey.generate(ak, "alice", "msg-pq", "dev1");
    const mkid = await messageKeyId(mk.publicKey);
    const body = { userId: "alice", deviceId: "dev1", mkid, publicKey: mk.publicKey, issuedAt: 1_700_000_000_000 };
    served = [{ ...body, certificate: toB64(await kemKey.sign("identity", mkc1Bytes(body), MKC1_DOMAIN)), revokedAt: null }];
    setMessageKeyLookup(async (mkids) => served.filter((c) => mkids.includes(c.mkid)));
    // Session v5 de alice ; bob lit (même processus, l'annuaire sert l'identité d'alice).
    crypto_.kemPublicKey.value = kem.publicKey;
    crypto_.messageKeyId.value = mkid;
    (user as any).value = { id: "bob" };
    (openedOrg as any).value = { members: [{ userId: "alice", user: { publicSignKey: identity.publicKey } }] };
});

afterAll(() => {
    setMessageKeyLookup(null);
    crypto_.kemPublicKey.value = null;
    crypto_.messageKeyId.value = null;
});

describe("écriture v5 (compte ML-KEM + ML-DSA)", () => {
    test("salon : m4, lu et vérifié ; édition (rev 1, même identifiant)", async () => {
        const key = await aesKey();
        const ctx = { threadId: "t1", senderId: "alice" };
        const m = await encryptThreadMessage("bonjour", key, ctx);
        expect(isM4Iv(m.iv)).toBe(true);
        expect(await decryptThreadMessageV2(m.ciphertext, m.iv, key, { ...ctx, createdAt: NOW })).toEqual({ text: "bonjour", auth: "verified" });
        const cid = clientMsgIdOf(m.iv)!;
        const edited = await encryptThreadMessage("bonjour !", key, ctx, cid, revisionOf(m.iv) + 1);
        expect(clientMsgIdOf(edited.iv)).toBe(cid);
        expect(revisionOf(edited.iv)).toBe(1);
        expect((await decryptThreadMessageV2(edited.ciphertext, edited.iv, key, { ...ctx, createdAt: NOW })).auth).toBe("verified");
    });

    test("salon, rédigé par l'IA : m5, vérifié, mention conservée", async () => {
        const key = await aesKey();
        const ctx = { threadId: "t1", senderId: "alice" };
        const m = await encryptAgentThreadMessage("résumé", key, ctx);
        expect(isM5Iv(m.iv)).toBe(true);
        expect(isAgentIv(m.iv)).toBe(true);
        expect(await decryptThreadMessageV2(m.ciphertext, m.iv, key, { ...ctx, createdAt: NOW })).toEqual({ text: "résumé", auth: "verified", agent: { author: "ai" } });
        // Un m5 relu comme m4 (préfixe changé par le serveur) ne s'ouvre pas.
        const parts = m.iv.slice(3).split(".");
        const asM4 = `m4.${parts[0]}.${parts[1]}.${parts[3]}.${parts[4]}.${parts[5]}`;
        await expect(decryptThreadMessageV2(m.ciphertext, asM4, key, { ...ctx, createdAt: NOW })).rejects.toThrow();
    });

    test("MP : d4 / d5 chiffrés avec la clé de conversation de version k, sans clé par message", async () => {
        const key = await aesKey();
        const ctx = { senderId: "alice", recipientId: "bob" };
        const currentKey = async () => ({ key, version: 3 });
        const dmKeyAt = async (k: number) => { if (k !== 3) throw new Error("version"); return key; };
        const d = await encryptDmV4("salut", ctx, undefined, 0, currentKey);
        expect(isD4Nonce(d.iv)).toBe(true);
        expect(isConversationKeyDm(d.iv)).toBe(true);
        expect("encryptedAesKey" in d).toBe(false);
        expect(await decryptDmV2({ content: d.ciphertext, nonce: d.iv, encryptedAesKey: null, selfEncryptedAesKey: null }, null, null, { ...ctx, createdAt: NOW }, false, dmKeyAt))
            .toEqual({ text: "salut", auth: "verified" });
        const a = await encryptDmV5("brouillon IA", ctx, undefined, 2, currentKey);
        expect(isD5Nonce(a.iv)).toBe(true);
        expect(isAgentDmNonce(a.iv)).toBe(true);
        expect(dmClientMsgIdOf(a.iv)).toBeString();
        expect(dmRevisionOf(a.iv)).toBe(2);
        expect(await decryptDmV2({ content: a.ciphertext, nonce: a.iv, encryptedAesKey: null, selfEncryptedAesKey: null }, null, null, { ...ctx, createdAt: NOW }, false, dmKeyAt))
            .toEqual({ text: "brouillon IA", auth: "verified", agent: { author: "ai" } });
    });

    test("MP v5 réattribué à un autre destinataire : le déchiffrement échoue", async () => {
        const key = await aesKey();
        const d = await encryptDmV4("x", { senderId: "alice", recipientId: "bob" }, undefined, 0, async () => ({ key, version: 1 }));
        await expect(decryptDmV2({ content: d.ciphertext, nonce: d.iv, encryptedAesKey: null, selfEncryptedAesKey: null }, null, null,
            { senderId: "alice", recipientId: "carol", createdAt: NOW }, false, async () => key)).rejects.toThrow();
    });

    test("sans clé de messages publiée : écriture refusée (jamais de message v5 non signé)", async () => {
        const saved = crypto_.messageKeyId.value;
        crypto_.messageKeyId.value = null;
        try {
            await expect(encryptThreadMessage("x", await aesKey(), { threadId: "t1", senderId: "alice" })).rejects.toBeInstanceOf(MessageAuthError);
            await expect(encryptDm("x", "{}", undefined, { senderId: "alice", recipientId: "bob" })).rejects.toBeInstanceOf(MessageAuthError);
        } finally {
            crypto_.messageKeyId.value = saved;
        }
    });
});
