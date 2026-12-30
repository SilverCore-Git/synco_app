import { describe, expect, test } from "bun:test";
import { ml_dsa44, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
    SIG_LENGTHS, canonicalPqSignKey, generatePqSignSeed, pqSignPublicKeyFromSeed, pqSignWithSeed, pqVerify, signDomain, signKeyKind,
} from "./pqSig";
import { fromB64u } from "./pqKem";

const msg = new TextEncoder().encode("synco-e4-identity-transition|u1|1|newPub|…");
const D = "synco-e5-test";

describe("pqSig : longueurs alignées sur noble", () => {
    test("ML-DSA-87 et ML-DSA-44", () => {
        for (const [alg, s] of [["ML-DSA-87", ml_dsa87], ["ML-DSA-44", ml_dsa44]] as const) {
            expect(SIG_LENGTHS[alg].publicKey).toBe(s.lengths.publicKey!);
            expect(SIG_LENGTHS[alg].signature).toBe(s.lengths.signature!);
            expect(SIG_LENGTHS[alg].seed).toBe(s.lengths.seed!);
        }
    });
});

for (const alg of ["ML-DSA-87", "ML-DSA-44"] as const) {
    describe(`pqSig : ${alg}`, () => {
        test("graine → clé publique canonique ; signature vérifiée", () => {
            const seed = generatePqSignSeed();
            const pub = pqSignPublicKeyFromSeed(alg, seed);
            expect(pub.startsWith(`{"alg":"${alg}","kty":"AKP","pub":"`)).toBe(true);
            expect(fromB64u(JSON.parse(pub).pub).length).toBe(SIG_LENGTHS[alg].publicKey);
            expect(signKeyKind(pub)).toBe(alg === "ML-DSA-87" ? "ml-dsa-87" : "ml-dsa-44");
            const sig = pqSignWithSeed(alg, seed, msg, D);
            expect(sig.length).toBe(SIG_LENGTHS[alg].signature);
            expect(pqVerify(pub, sig, msg, D)).toBe(true);
            expect(pqVerify(pub, sig, msg, D, alg)).toBe(true);
        });

        test("signature « hedged » (D24) : deux signatures du même message diffèrent, toutes deux valides", () => {
            const seed = generatePqSignSeed();
            const pub = pqSignPublicKeyFromSeed(alg, seed);
            const a = pqSignWithSeed(alg, seed, msg, D);
            const b = pqSignWithSeed(alg, seed, msg, D);
            expect(a).not.toEqual(b);
            expect(pqVerify(pub, a, msg, D) && pqVerify(pub, b, msg, D)).toBe(true);
        });

        test("domaine (contexte FIPS 204, D25), message, clé, signature altérés : false", () => {
            const seed = generatePqSignSeed();
            const pub = pqSignPublicKeyFromSeed(alg, seed);
            const sig = pqSignWithSeed(alg, seed, msg, D);
            expect(pqVerify(pub, sig, msg, "synco-e5-autre")).toBe(false);
            expect(pqVerify(pub, sig, msg.slice(1), D)).toBe(false);
            expect(pqVerify(pqSignPublicKeyFromSeed(alg, generatePqSignSeed()), sig, msg, D)).toBe(false);
            const bad = sig.slice(); bad[10] ^= 1;
            expect(pqVerify(pub, bad, msg, D)).toBe(false);
            expect(pqVerify(pub, sig.slice(1), msg, D)).toBe(false);
            // Sans contexte (signature ML-DSA « nue ») : refusée.
            const { secretKey } = (alg === "ML-DSA-87" ? ml_dsa87 : ml_dsa44).keygen(seed);
            expect(pqVerify(pub, (alg === "ML-DSA-87" ? ml_dsa87 : ml_dsa44).sign(msg, secretKey), msg, D)).toBe(false);
        });
    });
}

describe("pqSig : clés et domaines", () => {
    test("le niveau attendu est imposé", () => {
        const seed = generatePqSignSeed();
        const pub44 = pqSignPublicKeyFromSeed("ML-DSA-44", seed);
        const sig = pqSignWithSeed("ML-DSA-44", seed, msg, D);
        expect(() => pqVerify(pub44, sig, msg, D, "ML-DSA-87")).toThrow();
    });

    test("forme canonique, types reconnus et refusés", () => {
        const pub = JSON.parse(pqSignPublicKeyFromSeed("ML-DSA-87", generatePqSignSeed()));
        expect(canonicalPqSignKey({ pub: pub.pub, kid: "k", kty: "AKP", alg: "ML-DSA-87" })).toBe(JSON.stringify(pub));
        expect(signKeyKind({ kty: "EC", crv: "P-256", x: "a", y: "b" })).toBe("ecdsa-p256");
        expect(() => signKeyKind({ kty: "AKP", alg: "ML-DSA-65", pub: pub.pub })).toThrow();
        expect(() => canonicalPqSignKey({ ...pub, priv: "AAAA" })).toThrow();
        expect(() => canonicalPqSignKey({ ...pub, alg: "ML-DSA-44" })).toThrow(); // longueur
    });

    test("domaines contrôlés", () => {
        expect(new TextDecoder().decode(signDomain("synco-e5-device-cert"))).toBe("synco-e5-device-cert");
        for (const bad of ["", "synco-e4-x", "synco-e5-", "synco-e5-A", "synco-e5-a|b", "synco-e5-" + "a".repeat(250)]) {
            expect(() => signDomain(bad)).toThrow();
        }
        expect(() => pqSignWithSeed("ML-DSA-44", generatePqSignSeed(), msg, "x")).toThrow();
    });
});
