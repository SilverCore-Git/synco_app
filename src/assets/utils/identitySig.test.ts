import { describe, expect, test } from "bun:test";
import { canonicalDeviceKey, canonicalIdentityEncryptionKey, canonicalIdentitySignKey, identityPairGeneration, verifyIdentitySignature } from "./identitySig";
import { generateKemSeed, kemPublicKeyFromSeed, toB64 } from "./pqKem";
import { pqSignPublicKeyFromSeed, pqSignWithSeed } from "./pqSig";
import { identityChainPath, predecessorSignKeys, verifyDeviceCertificate, type IdentityTransition } from "./e2eeV4";
import { envelopeSignedBy, KeyEnvelopeError } from "./keyEnvelope";

const enc = new TextEncoder();
const seed = () => crypto.getRandomValues(new Uint8Array(32));

function v5Identity() {
    const signSeed = seed();
    return {
        signSeed,
        publicSignKey: pqSignPublicKeyFromSeed("ML-DSA-87", signSeed),
        publicKey: kemPublicKeyFromSeed(generateKemSeed()),
        sign: (msg: Uint8Array, domain: string) => toB64(pqSignWithSeed("ML-DSA-87", signSeed, msg, domain)),
    };
}

async function v4Identity() {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    return {
        publicSignKey: JSON.stringify({ crv: "P-256", kty: "EC", x: jwk.x, y: jwk.y }),
        publicKey: JSON.stringify({ e: "AQAB", kty: "RSA", n: "nnnn" }),
        sign: async (msg: Uint8Array) => toB64(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, msg as BufferSource))),
    };
}

const transitionBytes = (u: string, seq: number, oldSign: string, newPub: string, newSign: string) =>
    enc.encode(`synco-e4-identity-transition|${u}|${seq}|${oldSign}|${newPub}|${newSign}`);

describe("identitySig (E2EE v5, D22/D29)", () => {
    test("canonisation : générations, clé de messages refusée comme identité", () => {
        const v5 = v5Identity();
        expect(canonicalIdentitySignKey(v5.publicSignKey)?.generation).toBe("v5");
        expect(canonicalIdentitySignKey(pqSignPublicKeyFromSeed("ML-DSA-44", seed()))).toBeNull();
        expect(canonicalIdentityEncryptionKey(v5.publicKey)?.generation).toBe("v5");
        expect(canonicalIdentityEncryptionKey('{"kty":"RSA","n":"a","e":"AQAB","alg":"x"}')?.canonical).toBe('{"e":"AQAB","kty":"RSA","n":"a"}');
        expect(canonicalDeviceKey('{"kty":"RSA","n":"a","e":"AQAB"}')).toBeNull();
        expect(identityPairGeneration(v5.publicKey, v5.publicSignKey)).toBe("v5");
        expect(identityPairGeneration('{"kty":"RSA","n":"a","e":"AQAB"}', v5.publicSignKey)).toBeNull();
    });

    test("ML-DSA-87 : liée au domaine de sa famille", async () => {
        const v5 = v5Identity();
        const msg = enc.encode("objet");
        const sig = v5.sign(msg, "synco-e5-key-envelope");
        expect(await verifyIdentitySignature(v5.publicSignKey, sig, msg, "keyEnvelope")).toBe(true);
        expect(await verifyIdentitySignature(v5.publicSignKey, sig, msg, "deviceCert")).toBe(false);
        expect(await verifyIdentitySignature(v5.publicSignKey, sig, enc.encode("autre"), "keyEnvelope")).toBe(false);
        expect(await verifyIdentitySignature(v5.publicSignKey, sig.replace(/=+$/, ""), msg, "keyEnvelope")).toBe(false);
    });

    test("ECDSA (v4) inchangé, sans domaine", async () => {
        const v4 = await v4Identity();
        const msg = enc.encode("objet");
        expect(await verifyIdentitySignature(v4.publicSignKey, await v4.sign(msg), msg, "deviceCert")).toBe(true);
    });

    test("enveloppe FC4 signée par une identité v5", async () => {
        const v5 = v5Identity();
        const env = { ctx: "thread:t1" as const, version: 2, commitment: "c0mm" };
        const signature = v5.sign(enc.encode(`synco-key-envelope-v1|thread:t1|2|c0mm`), "synco-e5-key-envelope");
        expect(await envelopeSignedBy({ ...env, signature }, v5.publicSignKey)).toBe(true);
        expect(await envelopeSignedBy({ ...env, version: 3, signature }, v5.publicSignKey)).toBe(false);
        await expect(envelopeSignedBy({ ...env, signature }, '{"kty":"oct"}')).rejects.toBeInstanceOf(KeyEnvelopeError);
    });

    test("certificat d'appareil : ML-DSA-87 certifie ML-KEM, pas de mélange de générations", async () => {
        const v5 = v5Identity();
        const device = kemPublicKeyFromSeed(generateKemSeed());
        const cert = v5.sign(enc.encode(`synco-e4-device-cert|u1|d1|web|${device}`), "synco-e5-device-cert");
        expect(await verifyDeviceCertificate(v5.publicSignKey, cert, "u1", "d1", "web", device)).toBe(true);
        expect(await verifyDeviceCertificate(v5.publicSignKey, cert, "u1", "d2", "web", device)).toBe(false);
        const ec = { kty: "EC", crv: "P-256", x: "x", y: "y" };
        const certEc = v5.sign(enc.encode(`synco-e4-device-cert|u1|d1|web|${JSON.stringify(ec)}`), "synco-e5-device-cert");
        expect(await verifyDeviceCertificate(v5.publicSignKey, certEc, "u1", "d1", "web", ec)).toBe(false);
    });

    test("chaîne d'identité : v4 → v5 suivie, v5 → v4 et paire mixte refusées", async () => {
        const a = await v4Identity();
        const b = v5Identity();
        const c = v5Identity();
        const t1: IdentityTransition = {
            seq: 1, oldPublicSignKey: a.publicSignKey, newPublicKey: b.publicKey, newPublicSignKey: b.publicSignKey,
            signature: await a.sign(transitionBytes("u", 1, a.publicSignKey, b.publicKey, b.publicSignKey)),
        };
        const t2: IdentityTransition = {
            seq: 2, oldPublicSignKey: b.publicSignKey, newPublicKey: c.publicKey, newPublicSignKey: c.publicSignKey,
            signature: b.sign(transitionBytes("u", 2, b.publicSignKey, c.publicKey, c.publicSignKey), "synco-e5-identity-transition"),
        };
        const path = await identityChainPath("u", a.publicSignKey, [t2, t1]);
        expect(path.map((p) => p.publicSignKey)).toEqual([b.publicSignKey, c.publicSignKey]);
        expect(await predecessorSignKeys("u", c.publicSignKey, [t1, t2])).toEqual([b.publicSignKey, a.publicSignKey]);

        // v5 → v4 : refusé même correctement signé.
        const d = await v4Identity();
        const down: IdentityTransition = {
            seq: 3, oldPublicSignKey: c.publicSignKey, newPublicKey: d.publicKey, newPublicSignKey: d.publicSignKey,
            signature: c.sign(transitionBytes("u", 3, c.publicSignKey, d.publicKey, d.publicSignKey), "synco-e5-identity-transition"),
        };
        expect((await identityChainPath("u", c.publicSignKey, [down])).length).toBe(0);

        // Paire mixte (RSA + ML-DSA-87) : refusée.
        const mixed: IdentityTransition = {
            seq: 1, oldPublicSignKey: a.publicSignKey, newPublicKey: a.publicKey, newPublicSignKey: b.publicSignKey,
            signature: await a.sign(transitionBytes("u", 1, a.publicSignKey, a.publicKey, b.publicSignKey)),
        };
        expect((await identityChainPath("u", a.publicSignKey, [mixed])).length).toBe(0);

        // Transition v5 signée sans le domaine : refusée.
        const noDomain: IdentityTransition = { ...t2, signature: b.sign(transitionBytes("u", 2, b.publicSignKey, c.publicKey, c.publicSignKey), "synco-e5-key-envelope") };
        expect((await identityChainPath("u", b.publicSignKey, [noDomain])).length).toBe(0);
    });
});
