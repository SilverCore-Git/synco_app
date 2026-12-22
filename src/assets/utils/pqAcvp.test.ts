import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import { ml_dsa44, ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

/**
 * Vecteurs NIST ACVP rejoués sur la version livrée de @noble/post-quantum (spécification §13) :
 * ML-KEM-1024 (keyGen, encapsulation, décapsulation, contrôles de clés) et ML-DSA-44 / ML-DSA-87
 * (keyGen, sigGen et sigVer, interfaces externe « pure » avec contexte et interne ; déterministe et
 * hedged). Les variantes HashML-DSA et « external mu » ne sont pas utilisées par Synco.
 *
 * Fichiers : `node scripts/fetch-acvp.mjs` (figés par tests/vectors/acvp.lock.json). En CI, leur
 * absence est un échec ; en local, les tests sont sautés avec un avertissement.
 */

const DIR = path.resolve(import.meta.dir, "../../../tests/vectors/acvp");
const load = (name: string) => JSON.parse(readFileSync(path.join(DIR, `${name}.json`), "utf8"));
const present = existsSync(path.join(DIR, "ML-DSA-sigVer-FIPS204.json"));
if (!present && process.env.CI) throw new Error("Vecteurs ACVP absents : lancer node scripts/fetch-acvp.mjs");
if (!present) console.warn("pqAcvp : vecteurs absents, tests sautés (node scripts/fetch-acvp.mjs)");

const h = (s: string) => Uint8Array.from(Buffer.from(s, "hex"));
const DSA = { "ML-DSA-44": ml_dsa44, "ML-DSA-87": ml_dsa87 } as const;
type Group = { tgId: number; parameterSet: string; tests: any[]; [k: string]: any };
const groups = (name: string, keep: (g: Group) => boolean): Group[] => (present ? load(name).testGroups.filter(keep) : []);
const ours = (g: Group) => g.parameterSet in DSA && (g.preHash ?? "pure") !== "preHash" && !g.externalMu;

describe.skipIf(!present)("ACVP ML-KEM-1024 (FIPS 203)", () => {
    test("keyGen", () => {
        let n = 0;
        for (const g of groups("ML-KEM-keyGen-FIPS203", g => g.parameterSet === "ML-KEM-1024")) {
            for (const t of g.tests) {
                const { publicKey, secretKey } = ml_kem1024.keygen(new Uint8Array([...h(t.d), ...h(t.z)]));
                expect(Buffer.from(publicKey).toString("hex")).toBe(t.ek.toLowerCase());
                expect(Buffer.from(secretKey).toString("hex")).toBe(t.dk.toLowerCase());
                n++;
            }
        }
        expect(n).toBe(25);
    });

    test("encapsulation, décapsulation, contrôles de clés", () => {
        let n = 0;
        for (const g of groups("ML-KEM-encapDecap-FIPS203", g => g.parameterSet === "ML-KEM-1024")) {
            for (const t of g.tests) {
                const id = `${g.function} ${g.tgId}/${t.tcId}`;
                if (g.function === "encapsulation") {
                    const { cipherText, sharedSecret } = ml_kem1024.encapsulate(h(t.ek), h(t.m));
                    expect([id, Buffer.from(cipherText).toString("hex"), Buffer.from(sharedSecret).toString("hex")]).toEqual([id, t.c.toLowerCase(), t.k.toLowerCase()]);
                } else if (g.function === "decapsulation") {
                    expect([id, Buffer.from(ml_kem1024.decapsulate(h(t.c), h(t.dk))).toString("hex")]).toEqual([id, t.k.toLowerCase()]);
                } else if (g.function === "encapsulationKeyCheck") {
                    let ok = true; try { ml_kem1024.encapsulate(h(t.ek)); } catch { ok = false; }
                    expect([id, ok]).toEqual([id, t.testPassed]);
                } else if (g.function === "decapsulationKeyCheck") {
                    let ok = true; try { ml_kem1024.decapsulate(new Uint8Array(1568), h(t.dk)); } catch { ok = false; }
                    expect([id, ok]).toEqual([id, t.testPassed]);
                } else continue;
                n++;
            }
        }
        expect(n).toBeGreaterThanOrEqual(20);
    });
});

describe.skipIf(!present)("ACVP ML-DSA-44 et ML-DSA-87 (FIPS 204)", () => {
    test("keyGen", () => {
        let n = 0;
        for (const g of groups("ML-DSA-keyGen-FIPS204", ours)) {
            const s = DSA[g.parameterSet as keyof typeof DSA];
            for (const t of g.tests) {
                const { publicKey, secretKey } = s.keygen(h(t.seed));
                expect(Buffer.from(publicKey).toString("hex")).toBe(t.pk.toLowerCase());
                expect(Buffer.from(secretKey).toString("hex")).toBe(t.sk.toLowerCase());
                n++;
            }
        }
        expect(n).toBe(50);
    });

    test("sigGen (externe pure avec contexte, interne ; déterministe et hedged)", () => {
        let n = 0;
        for (const g of groups("ML-DSA-sigGen-FIPS204", ours)) {
            const s = DSA[g.parameterSet as keyof typeof DSA];
            const { internal } = s;
            for (const t of g.tests) {
                const extraEntropy = g.deterministic ? false : h(t.rnd);
                const sig = g.signatureInterface === "external"
                    ? s.sign(h(t.message), h(t.sk), { context: h(t.context), extraEntropy })
                    : internal.sign(h(t.message), h(t.sk), { extraEntropy });
                expect([g.tgId, t.tcId, Buffer.from(sig).toString("hex")]).toEqual([g.tgId, t.tcId, t.signature.toLowerCase()]);
                n++;
            }
        }
        expect(n).toBe(120);
    });

    test("sigVer (externe pure avec contexte, interne)", () => {
        let n = 0;
        for (const g of groups("ML-DSA-sigVer-FIPS204", ours)) {
            const s = DSA[g.parameterSet as keyof typeof DSA];
            const { internal } = s;
            for (const t of g.tests) {
                let ok: boolean;
                try {
                    ok = g.signatureInterface === "external"
                        ? s.verify(h(t.signature), h(t.message), h(t.pk), { context: h(t.context) })
                        : internal.verify(h(t.signature), h(t.message), h(t.pk));
                } catch { ok = false; }
                expect([g.tgId, t.tcId, t.reason, ok]).toEqual([g.tgId, t.tcId, t.reason, t.testPassed]);
                n++;
            }
        }
        expect(n).toBe(60);
    });
});
