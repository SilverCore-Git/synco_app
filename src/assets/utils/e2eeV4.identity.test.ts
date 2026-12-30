import { describe, expect, test } from "bun:test";
import { followIdentityChain, generateAccountKeyBytes, importAccountKey, openIdentityArchive, sealIdentityArchive, signIdentityTransition, type IdentityTransition } from "./e2eeV4";

const U = "user-1";
const ec = async () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const rsa = async () => (await crypto.subtle.generateKey({ name: "RSA-OAEP", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["encrypt", "decrypt"]));
const jwk = async (k: CryptoKey) => crypto.subtle.exportKey("jwk", k);

async function step(from: CryptoKeyPair, seq: number, signer = from.privateKey) {
    const next = await ec();
    const pub = (await rsa()).publicKey;
    const t = await signIdentityTransition(signer, U, seq, await jwk(from.publicKey), await jwk(pub), await jwk(next.publicKey));
    return { next, t };
}

describe("chaîne de transitions d'identité", () => {
    test("suivie depuis la clé épinglée jusqu'à la dernière identité", async () => {
        const k0 = await ec();
        const a = await step(k0, 0);
        const b = await step(a.next, 1);
        const end = await followIdentityChain(U, await jwk(k0.publicKey), [b.t, a.t]);
        expect(end).toEqual({ publicKey: b.t.newPublicKey, publicSignKey: b.t.newPublicSignKey });
    });

    test("maillon signé par une autre clé, autre utilisateur ou rang modifié : ignoré", async () => {
        const k0 = await ec();
        const intruder = await ec();
        const forged = await step(k0, 0, intruder.privateKey);
        expect(await followIdentityChain(U, await jwk(k0.publicKey), [forged.t])).toBeNull();
        const good = await step(k0, 0);
        expect(await followIdentityChain("user-2", await jwk(k0.publicKey), [good.t])).toBeNull();
        expect(await followIdentityChain(U, await jwk(k0.publicKey), [{ ...good.t, seq: 3 } as IdentityTransition])).toBeNull();
        // chaîne ne partant pas de la clé épinglée
        expect(await followIdentityChain(U, await jwk(intruder.publicKey), [good.t])).toBeNull();
    });

    test("archive : aller-retour sous AK, liée à l'utilisateur", async () => {
        const ak = await importAccountKey(generateAccountKeyBytes());
        const items = [crypto.getRandomValues(new Uint8Array(50)), crypto.getRandomValues(new Uint8Array(60))];
        const sealed = await sealIdentityArchive(ak, U, items);
        expect(await openIdentityArchive(ak, U, sealed)).toEqual(items);
        await expect(openIdentityArchive(ak, "user-2", sealed)).rejects.toThrow();
    });
});

import { actionProofMessage, stableStringify } from "./e2eeV4";

describe("preuve de possession de l'identité (V4A1)", () => {
    test("JSON stable et message identiques à synco_api (vecteur figé)", async () => {
        expect(stableStringify({ b: [2, { d: 1, c: undefined, a: "x" }], a: null, proof: "p" })).toBe('{"a":null,"b":[2,{"a":"x","d":1}],"proof":"p"}');
        // Même vecteur que synco_api (security/v4-proof-vector.test.ts) : toute divergence casse l'interopérabilité.
        expect(await actionProofMessage("u1", "rotate", "SEALED", { z: 1, a: [1, 2], proof: "ignored" }))
            .toBe("synco-e4-proof|u1|rotate|2OKD2VnXWQNiCehoyksY+wMGu+nwTBNSZ+ARMa2lZsw=|YDtxW4uHng0daBbeos3jsiQvIUkytfn+YGxT46AdEEI=");
    });
});

import { createDeviceEnvelope, createDeviceEnvelopePq, openDeviceEnvelopePq, openIdentityArchiveEntries } from "./e2eeV4";
import { generateKemSeed, kemPublicKeyFromSeed } from "./pqKem";

describe("E2EE v5 : archive v2 et enveloppes d'appareil pq1 (spéc §9.3, D15)", () => {
    test("archive RSA seule : ancien format (lisible par un client pré-P1)", async () => {
        const ak = await importAccountKey(generateAccountKeyBytes());
        const rsaKey = crypto.getRandomValues(new Uint8Array(40));
        const sealed = await sealIdentityArchive(ak, U, [{ kind: "rsa", pkcs8: rsaKey }]);
        expect(await openIdentityArchiveEntries(ak, U, sealed)).toEqual([{ kind: "rsa", pkcs8: rsaKey }]);
        expect(await openIdentityArchive(ak, U, sealed)).toEqual([rsaKey]);
    });

    test("archive avec graine ML-KEM : v2, entrées conservées dans l'ordre", async () => {
        const ak = await importAccountKey(generateAccountKeyBytes());
        const entries = [
            { kind: "rsa" as const, pkcs8: crypto.getRandomValues(new Uint8Array(40)) },
            { kind: "ml-kem-1024" as const, seed: generateKemSeed() },
        ];
        const sealed = await sealIdentityArchive(ak, U, entries);
        expect(await openIdentityArchiveEntries(ak, U, sealed)).toEqual(entries);
        expect(await openIdentityArchive(ak, U, sealed)).toEqual([entries[0]!.pkcs8]);
        await expect(sealIdentityArchive(ak, U, [{ kind: "ml-kem-1024", seed: new Uint8Array(10) }]).then((s) => openIdentityArchiveEntries(ak, U, s))).rejects.toThrow();
    });

    test("enveloppe d'appareil pq1 : aller-retour, liée à l'utilisateur et à l'appareil", async () => {
        const seed = generateKemSeed();
        const pub = kemPublicKeyFromSeed(seed);
        const ak = generateAccountKeyBytes();
        const env = await createDeviceEnvelope(JSON.parse(pub), ak, U, "d1");
        expect(env.startsWith("pq1:")).toBe(true);
        expect(await openDeviceEnvelopePq(seed, env, U, "d1")).toEqual(ak);
        await expect(openDeviceEnvelopePq(seed, env, U, "d2")).rejects.toThrow();
        await expect(openDeviceEnvelopePq(seed, env, "user-2", "d1")).rejects.toThrow();
        await expect(openDeviceEnvelopePq(generateKemSeed(), await createDeviceEnvelopePq(pub, ak, U, "d1"), U, "d1")).rejects.toThrow();
    });
});
