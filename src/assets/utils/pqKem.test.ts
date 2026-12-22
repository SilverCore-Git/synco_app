import { describe, expect, test } from "bun:test";
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import {
    PQ_SEAL_PREFIX, canonicalEncryptionKey, encryptionKeyKind, fromB64, fromB64u, generateKemSeed, isPqSealed,
    kemPublicKeyFromSeed, openSealedWithSeed, sealAad, sealTo, toB64, toB64u,
} from "./pqKem";

const raw = () => crypto.getRandomValues(new Uint8Array(32));
const flip = (sealed: string, at: number) => {
    const b = fromB64(sealed.slice(PQ_SEAL_PREFIX.length));
    b[at] ^= 1;
    return PQ_SEAL_PREFIX + toB64(b);
};

describe("pqKem : clé publique ML-KEM-1024", () => {
    test("graine → clé publique canonique, identique à keygen(seed)", () => {
        const seed = generateKemSeed();
        const pub = kemPublicKeyFromSeed(seed);
        expect(pub).toBe(JSON.stringify({ alg: "ML-KEM-1024", kty: "AKP", pub: toB64u(ml_kem1024.keygen(seed).publicKey) }));
        expect(pub).toBe(kemPublicKeyFromSeed(seed));
        expect(pub.startsWith('{"alg":"ML-KEM-1024","kty":"AKP","pub":"')).toBe(true);
        expect(fromB64u(JSON.parse(pub).pub).length).toBe(1568);
    });

    test("type et forme canonique (RSA inchangé, AKP réordonné)", () => {
        const pub = kemPublicKeyFromSeed(generateKemSeed());
        const { alg, kty, pub: p } = JSON.parse(pub);
        expect(encryptionKeyKind(pub)).toBe("ml-kem-1024");
        expect(canonicalEncryptionKey(JSON.stringify({ pub: p, kty, alg, kid: "x" }))).toBe(pub);
        const rsa = { kty: "RSA", n: "abc", e: "AQAB", alg: "RSA-OAEP-256", ext: true };
        expect(encryptionKeyKind(rsa)).toBe("rsa");
        expect(canonicalEncryptionKey(rsa)).toBe('{"e":"AQAB","kty":"RSA","n":"abc"}');
    });

    test("clés refusées : type inconnu, longueur, priv, base64url non canonique", () => {
        const pub = JSON.parse(kemPublicKeyFromSeed(generateKemSeed()));
        expect(() => encryptionKeyKind({ kty: "EC", crv: "P-256" })).toThrow();
        expect(() => encryptionKeyKind({ kty: "AKP", alg: "ML-KEM-768", pub: pub.pub })).toThrow();
        expect(() => canonicalEncryptionKey({ ...pub, pub: pub.pub.slice(0, -4) })).toThrow();
        expect(() => canonicalEncryptionKey({ ...pub, priv: "AAAA" })).toThrow();
        expect(() => canonicalEncryptionKey({ ...pub, pub: pub.pub + "=" })).toThrow();
        expect(fromB64u("AA")).toEqual(new Uint8Array([0]));
        expect(() => fromB64u("AB")).toThrow(); // bits de remplissage non nuls
        expect(fromB64("AA==")).toEqual(new Uint8Array([0]));
        expect(() => fromB64("AB==")).toThrow(); // idem en base64 standard (comme from_b64 en Rust)
        expect(() => fromB64("AA")).toThrow(); // remplissage obligatoire
    });
});

describe("pqKem : scellé pq1", () => {
    test("aller-retour, taille, préfixe", async () => {
        const seed = generateKemSeed();
        const k = raw();
        const sealed = await sealTo(kemPublicKeyFromSeed(seed), k, "thread:t1", 3);
        expect(isPqSealed(sealed)).toBe(true);
        expect(sealed.length).toBe(2176);
        expect(await openSealedWithSeed(sealed, seed, "thread:t1", 3)).toEqual(k);
    });

    test("lié au contexte et à la version (D5)", async () => {
        const seed = generateKemSeed();
        const sealed = await sealTo(kemPublicKeyFromSeed(seed), raw(), "space:s1", 1);
        await expect(openSealedWithSeed(sealed, seed, "space:s2", 1)).rejects.toThrow();
        await expect(openSealedWithSeed(sealed, seed, "space:s1", 2)).rejects.toThrow();
        await expect(openSealedWithSeed(sealed, seed, "thread:s1", 1)).rejects.toThrow();
    });

    test("altérations du chiffré KEM, de l'IV et du GCM : échec franc", async () => {
        const seed = generateKemSeed();
        const sealed = await sealTo(kemPublicKeyFromSeed(seed), raw(), "dm:c1", 0);
        for (const at of [0, 1567, 1568, 1579, 1580, 1580 + 47]) {
            await expect(openSealedWithSeed(flip(sealed, at), seed, "dm:c1", 0)).rejects.toThrow();
        }
    });

    test("mauvaise graine, scellé tronqué, préfixe absent", async () => {
        const seed = generateKemSeed();
        const sealed = await sealTo(kemPublicKeyFromSeed(seed), raw(), "dm:c1", 0);
        await expect(openSealedWithSeed(sealed, generateKemSeed(), "dm:c1", 0)).rejects.toThrow();
        await expect(openSealedWithSeed(sealed.slice(0, 200), seed, "dm:c1", 0)).rejects.toThrow();
        await expect(openSealedWithSeed(sealed.slice(4), seed, "dm:c1", 0)).rejects.toThrow();
        await expect(openSealedWithSeed(sealed, seed.slice(1), "dm:c1", 0)).rejects.toThrow();
    });

    test("clé publique invalide (modulus FIPS 203) refusée au scellé", async () => {
        const bad = new Uint8Array(1568).fill(0xff);
        const jwk = JSON.stringify({ alg: "ML-KEM-1024", kty: "AKP", pub: toB64u(bad) });
        await expect(sealTo(jwk, raw(), "thread:t1", 1)).rejects.toThrow();
    });

    test("contexte et version contrôlés", () => {
        expect(sealAad("thread:t1", 1)).toBe("synco-pq-seal-v1|thread:t1|v1");
        expect(() => sealAad("thread:t|1" as any, 1)).toThrow();
        expect(() => sealAad("thread:" as any, 1)).toThrow();
        expect(() => sealAad("thread:t1", -1)).toThrow();
        expect(() => sealAad("thread:t1", 1.5)).toThrow();
    });
});
