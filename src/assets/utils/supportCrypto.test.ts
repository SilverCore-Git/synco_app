import { beforeEach, describe, expect, mock, test } from "bun:test";

const store = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

/** Chaînes de transitions servies par l'API, par utilisateur. */
const chains = new Map<string, unknown[]>();
mock.module("./sfetch", () => ({
    default: async (url: string, init?: { body?: string }) => {
        if (!url.endsWith("/transitions/lookup")) return new Response("[]", { status: 404 });
        const { userIds } = JSON.parse(init?.body ?? "{}") as { userIds: string[] };
        return Response.json({ chains: Object.fromEntries(userIds.map(id => [id, chains.get(id) ?? []])) });
    },
}));

const { user } = await import("@/assets/var");
const { privateSignKey, encryptMessageWithContentKey, decryptMessageWithContentKey } = await import("./crypto");
const { KeyEnvelopeError } = await import("./keyEnvelope");
const { KeyChangedError } = await import("./keyPinning");
const {
    generateStaffKeyPair, signStaffKey, verifyStaffKey, StaffKeyError,
    encryptStaffKeyShare, decryptStaffKeyShare, staffShareSeal,
    generateTicketKey, sealTicketKey, signTicketKey, openTicketKey, supportKeyContext,
} = await import("./supportCrypto");

const newSigningPair = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
// 2048 bits suffisent pour les tests (paramètres OAEP/SHA-256 identiques).
const newUserPair = () => crypto.subtle.generateKey(
    { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["encrypt", "decrypt"]
);
const jwkString = async (k: CryptoKey) => JSON.stringify(await crypto.subtle.exportKey("jwk", k));

const asUser = async (id: string) => {
    const sign = await newSigningPair();
    const rsa = await newUserPair();
    const publicSignKey = await jwkString(sign.publicKey);
    const publicKey = await jwkString(rsa.publicKey);
    (user as any).value = { id, publicKey, publicSignKey };
    privateSignKey.value = sign.privateKey;
    return { id, sign, rsa, publicKey, publicSignKey };
};

const staffPair = generateStaffKeyPair();
/** Version d'avant l'E2EE v5 : RSA, toujours lue. */
const legacy = await newUserPair();
const legacyPair = { publicKey: await jwkString(legacy.publicKey), privateKey: legacy.privateKey };

beforeEach(() => { store.clear(); chains.clear(); });

describe("clé d'équipe du support", () => {

    test("clé neuve : ML-KEM-1024, clé de ticket scellée en pq1", async () => {
        expect(JSON.parse(staffPair.publicKey)).toMatchObject({ kty: "AKP", alg: "ML-KEM-1024" });
        expect((await sealTicketKey(await generateTicketKey(), staffPair.publicKey, "t", "PUBLIC")).startsWith("pq1:")).toBe(true);
    });

    for (const [name, staffPair] of [["ML-KEM", generateStaffKeyPair()], ["RSA (ancienne version)", legacyPair]] as const)
    test(`aller-retour ${name} : copie scellée pour un membre, déchiffrement d'une clé de ticket`, async () => {
        const member = await asUser("member");

        const share = await encryptStaffKeyShare(staffPair.privateKey, member.publicKey, staffShareSeal('m1', 1));
        expect(share.startsWith("v1.")).toBe(true);
        expect(share.length).toBeLessThanOrEqual(16384);

        const opened = await decryptStaffKeyShare(share, member.rsa.privateKey, staffShareSeal('m1', 1), staffPair.publicKey);

        const ticketKey = await generateTicketKey();
        const sealed = await sealTicketKey(ticketKey, staffPair.publicKey, "t-roundtrip", "PUBLIC");
        const { ciphertext, iv } = await encryptMessageWithContentKey("bonjour", ticketKey);
        const key = await openTicketKey(sealed, opened, "t-roundtrip", "PUBLIC", {}, () => null);
        expect(await decryptMessageWithContentKey(ciphertext, iv, key)).toBe("bonjour");
    });

    test("copie fabriquée avec une autre paire : refusée (key-mismatch)", async () => {
        const member = await asUser("member");
        const other = await newUserPair();
        const share = await encryptStaffKeyShare(other.privateKey, member.publicKey, staffShareSeal('m1', 1));
        await expect(decryptStaffKeyShare(share, member.rsa.privateKey, staffShareSeal('m1', 1), staffPair.publicKey))
            .rejects.toMatchObject({ reason: "key-mismatch" });
    });

    test("copie illisible : bad-share", async () => {
        const member = await asUser("member");
        await expect(decryptStaffKeyShare("v1.AAAA.AAAA.AAAA", member.rsa.privateKey, staffShareSeal('m1', 1)))
            .rejects.toBeInstanceOf(StaffKeyError);
    });

    test("signature valide : acceptée, signataire épinglé", async () => {
        const admin = await asUser("super");
        const signature = await signStaffKey(1, staffPair.publicKey);
        const info = { version: 1, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: admin.publicSignKey };
        await verifyStaffKey(info);
        // Seconde vérification : signataire et clé de signature déjà épinglés.
        await verifyStaffKey(info);
    });

    test("signature invalide : version modifiée, ou signée par une autre clé", async () => {
        const admin = await asUser("super");
        const signature = await signStaffKey(1, staffPair.publicKey);
        await expect(verifyStaffKey({ version: 2, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: admin.publicSignKey }))
            .rejects.toMatchObject({ reason: "bad-signature" });

        // Appareil vierge : l'essai précédent a épinglé la clé de la session, qui a vraiment signé la version 1.
        store.clear();
        const intruder = await newSigningPair();
        await expect(verifyStaffKey({ version: 1, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: await jwkString(intruder.publicKey) }))
            .rejects.toMatchObject({ reason: "bad-signature" });
    });

    test("changement de signataire après l'épinglage : alerte", async () => {
        const admin = await asUser("super");
        const signature = await signStaffKey(1, staffPair.publicKey);
        await verifyStaffKey({ version: 1, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: admin.publicSignKey });

        // Même utilisateur local, un autre « super-admin » signe la v2.
        const me = (user as any).value;
        const rogue = await newSigningPair();
        privateSignKey.value = rogue.privateKey;
        const sig2 = await signStaffKey(2, staffPair.publicKey);
        (user as any).value = me;
        await expect(verifyStaffKey({ version: 2, publicKey: staffPair.publicKey, signature: sig2, signerId: "rogue", signerPublicSignKey: await jwkString(rogue.publicKey) }))
            .rejects.toMatchObject({ reason: "signer-changed" });
    });

    test("identité du signataire renouvelée : une ancienne version reste valable si sa clé est prouvée ici, sinon refusée", async () => {
        const admin = await asUser("super");
        const signature = await signStaffKey(1, staffPair.publicKey);
        const next = await newSigningPair();
        const nextPub = await jwkString(next.publicKey);
        const { canonicalSignJwk } = await import("./keyTrust");
        const info = { version: 1, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: nextPub };
        // Appareil qui ne connaît que la nouvelle clé : pas de preuve, refus.
        store.set("trusted-signkey:super:super", canonicalSignJwk(nextPub));
        await expect(verifyStaffKey(info)).rejects.toMatchObject({ reason: "bad-signature" });
        // Ancienne clé prouvée (chaîne de transitions suivie).
        store.set("trusted-signkey-history:super:super", [canonicalSignJwk(admin.publicSignKey)]);
        await verifyStaffKey(info);
    });

    describe("appareil neuf du super-admin, identité renouvelée depuis la signature", () => {
        // Rien d'épinglé : seule la chaîne servie par l'API peut relier l'ancienne clé à la nouvelle.
        const renewed = async (id: string, countersigned: boolean) => {
            const { signIdentityTransition, signPredecessorList } = await import("./e2eeV4");
            const admin = await asUser(id);
            const info = { version: 1, publicKey: staffPair.publicKey, signature: await signStaffKey(1, staffPair.publicKey), signerId: id };
            const next = await asUser(id);
            const link = await signIdentityTransition(admin.sign.privateKey, id, 1, admin.publicSignKey, next.publicKey, next.publicSignKey);
            const list = countersigned ? await signPredecessorList(next.sign.privateKey, id, next.publicSignKey, [admin.publicSignKey]) : null;
            chains.set(id, [{ ...link, predecessors: list?.keys ?? null, predecessorsSignature: list?.signature ?? null }]);
            return { ...info, signerPublicSignKey: next.publicSignKey };
        };

        test("ancienne clé reconnue par la nouvelle : acceptée, à signer à nouveau", async () => {
            const info = await renewed("super-a", true);
            expect(await verifyStaffKey(info)).toBe(false);
            const signature = await signStaffKey(1, staffPair.publicKey);
            expect(await verifyStaffKey({ ...info, signature })).toBe(true);
        });

        test("ancienne clé non reconnue : refusée", async () => {
            await expect(verifyStaffKey(await renewed("super-b", false))).rejects.toMatchObject({ reason: "bad-signature" });
        });

        test("clé servie qui n'est pas celle de la session : refusée, rien n'est épinglé", async () => {
            const info = await renewed("super-c", true);
            privateSignKey.value = (await newSigningPair()).privateKey;
            await expect(verifyStaffKey(info)).rejects.toMatchObject({ reason: "bad-signature" });
            expect([...store.keys()]).toEqual([]);
        });
    });

    test("le signataire épinglé change de clé de signature : refus", async () => {
        const admin = await asUser("super");
        const signature = await signStaffKey(1, staffPair.publicKey);
        await verifyStaffKey({ version: 1, publicKey: staffPair.publicKey, signature, signerId: "super", signerPublicSignKey: admin.publicSignKey });

        const newSign = await newSigningPair();
        privateSignKey.value = newSign.privateKey;
        const sig2 = await signStaffKey(2, staffPair.publicKey);
        await expect(verifyStaffKey({ version: 2, publicKey: staffPair.publicKey, signature: sig2, signerId: "super", signerPublicSignKey: await jwkString(newSign.publicKey) }))
            .rejects.toMatchObject({ reason: "signer-key-changed" });
    });
});

describe("clés de ticket", () => {

    test("copie créateur et copie équipe : même clé, enveloppe vérifiée des deux côtés", async () => {
        const client = await asUser("client");
        const ticketId = "11111111-1111-4111-8111-111111111111";
        const key = await generateTicketKey();
        const envelope = await signTicketKey(key, ticketId, "PUBLIC");
        expect(envelope).not.toBeNull();

        const forCreator = await sealTicketKey(key, client.publicKey, ticketId, "PUBLIC");
        const forStaff = await sealTicketKey(key, staffPair.publicKey, ticketId, "PUBLIC");
        const data = { creatorId: "client", ...envelope! };

        // Côté client (sa propre clé de signature, lue sur `user`).
        const k1 = await openTicketKey(forCreator, client.rsa.privateKey, ticketId, "PUBLIC", data, () => null);

        // Côté équipe : autre utilisateur local, signataire résolu par l'annuaire.
        (user as any).value = { id: "moderator" };
        const k2 = await openTicketKey(forStaff, staffPair.privateKey, ticketId, "PUBLIC", data, (id) => id === "client" ? client.publicSignKey : null);

        const raw = async (k: CryptoKey) => Array.from(new Uint8Array(await crypto.subtle.exportKey("raw", k)));
        expect(await raw(k1)).toEqual(await raw(k2));
    });

    test("enveloppe falsifiée (autre clé, autre canal) : refusée", async () => {
        const client = await asUser("client");
        const ticketId = "22222222-2222-4222-8222-222222222222";
        const key = await generateTicketKey();
        const envelope = (await signTicketKey(key, ticketId, "PUBLIC"))!;

        // Le serveur substitue une autre clé en gardant l'enveloppe d'origine.
        const forged = await generateTicketKey();
        const sealedForged = await sealTicketKey(forged, client.publicKey, ticketId, "PUBLIC");
        await expect(openTicketKey(sealedForged, client.rsa.privateKey, ticketId, "PUBLIC", { creatorId: "client", ...envelope }, () => null))
            .rejects.toBeInstanceOf(KeyEnvelopeError);

        // Rejeu de l'enveloppe PUBLIC sur le canal INTERNAL.
        const sealed = await sealTicketKey(key, client.publicKey, ticketId, "PUBLIC");
        await expect(openTicketKey(sealed, client.rsa.privateKey, ticketId, "INTERNAL", { creatorId: "client", ...envelope }, () => null))
            .rejects.toBeInstanceOf(KeyEnvelopeError);
    });

    test("clé remplacée après épinglage (sans enveloppe) : KeyChangedError", async () => {
        const client = await asUser("client");
        const ticketId = "33333333-3333-4333-8333-333333333333";
        await openTicketKey(await sealTicketKey(await generateTicketKey(), client.publicKey, ticketId, "PUBLIC"), client.rsa.privateKey, ticketId, "PUBLIC", {}, () => null);
        await expect(openTicketKey(await sealTicketKey(await generateTicketKey(), client.publicKey, ticketId, "PUBLIC"), client.rsa.privateKey, ticketId, "PUBLIC", {}, () => null))
            .rejects.toBeInstanceOf(KeyChangedError);
    });

    test("contexte FC4 conforme à la spec §2.2", () => {
        expect(supportKeyContext("abc", "PUBLIC")).toBe("support:abc:public");
        expect(supportKeyContext("abc", "INTERNAL")).toBe("support:abc:internal");
    });
});
