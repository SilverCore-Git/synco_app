import { describe, expect, test } from "bun:test";
import { KemKeyHolder } from "./kemKeyCore";
import { importAccountKey, generateAccountKeyBytes, sealIdentityKey } from "./e2eeV4";
import { sealTo, generateKemSeed, kemPublicKeyFromSeed } from "./pqKem";
import { pqVerify } from "./pqSig";

const newAk = () => importAccountKey(generateAccountKeyBytes());
const raw = () => crypto.getRandomValues(new Uint8Array(32));
const msg = new TextEncoder().encode("objet à signer");

describe("KemKeyHolder : génération puis déverrouillage", () => {
    test("generate kem / sign-pq / msg-pq, puis unlock dans un nouveau Worker : mêmes clés publiques", async () => {
        const ak = await newAk();
        const a = new KemKeyHolder();
        const kem = await a.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        const sig = await a.generate({ op: "generate", ak, userId: "u1", slot: "sign-pq" });
        const msgKey = await a.generate({ op: "generate", ak, userId: "u1", slot: "msg-pq", deviceId: "d1" });
        expect(JSON.parse(kem.publicKey).alg).toBe("ML-KEM-1024");
        expect(JSON.parse(sig.publicKey).alg).toBe("ML-DSA-87");
        expect(JSON.parse(msgKey.publicKey).alg).toBe("ML-DSA-44");
        expect(a.loaded().sort()).toEqual(["kem", "msg-pq", "sign-pq"]);

        const b = new KemKeyHolder();
        const pubs = await b.unlock({
            op: "unlock", ak, userId: "u1",
            kem: { ciphertext: kem.ciphertext, iv: kem.iv },
            signPq: { ciphertext: sig.ciphertext, iv: sig.iv },
            msgPq: { sealed: { ciphertext: msgKey.ciphertext, iv: msgKey.iv }, deviceId: "d1" },
        });
        expect(pubs).toEqual({ kemPublicKey: kem.publicKey, signPublicKey: sig.publicKey, msgPublicKey: msgKey.publicKey });
    });

    test("AAD : mauvais utilisateur, mauvais appareil, mauvais but, mauvaise AK → refus, rien de chargé", async () => {
        const ak = await newAk();
        const a = new KemKeyHolder();
        const kem = await a.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        const m = await a.generate({ op: "generate", ak, userId: "u1", slot: "msg-pq", deviceId: "d1" });
        const sealedKem = { ciphertext: kem.ciphertext, iv: kem.iv };
        const sealedMsg = { ciphertext: m.ciphertext, iv: m.iv };
        const b = new KemKeyHolder();
        await expect(b.unlock({ op: "unlock", ak, userId: "u2", kem: sealedKem })).rejects.toThrow();
        await expect(b.unlock({ op: "unlock", ak, userId: "u1", signPq: sealedKem })).rejects.toThrow();
        await expect(b.unlock({ op: "unlock", ak: await newAk(), userId: "u1", kem: sealedKem })).rejects.toThrow();
        await expect(b.unlock({ op: "unlock", ak, userId: "u1", msgPq: { sealed: sealedMsg, deviceId: "d2" } })).rejects.toThrow();
        // Tout ou rien : kem valide + msg-pq invalide → aucune graine chargée.
        await expect(b.unlock({ op: "unlock", ak, userId: "u1", kem: sealedKem, msgPq: { sealed: sealedMsg, deviceId: "d2" } })).rejects.toThrow();
        expect(b.loaded()).toEqual([]);
    });

    test("une graine RSA (PKCS#8) scellée sous le but rsa ne s'ouvre pas comme graine ML-KEM", async () => {
        const ak = await newAk();
        const sealed = await sealIdentityKey(ak, "rsa", "u1", generateKemSeed() as BufferSource);
        await expect(new KemKeyHolder().unlock({ op: "unlock", ak, userId: "u1", kem: sealed })).rejects.toThrow();
    });

    test("entrées refusées : AK qui n'est pas un CryptoKey, userId avec |, msg-pq sans appareil", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        await expect(h.generate({ op: "generate", ak: {} as CryptoKey, userId: "u1", slot: "kem" })).rejects.toThrow();
        await expect(h.generate({ op: "generate", ak, userId: "u|1", slot: "kem" })).rejects.toThrow();
        await expect(h.generate({ op: "generate", ak, userId: "u1", slot: "msg-pq" })).rejects.toThrow();
        await expect(h.generate({ op: "generate", ak, userId: "u1", slot: "rsa" as any })).rejects.toThrow();
        await expect(Promise.resolve().then(() => h.handle({ op: "nope" } as any))).rejects.toThrow();
    });
});

describe("KemKeyHolder : open, sign, wipe", () => {
    test("open d'un scellé pq1 ; graine archivée après rotation", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const first = await h.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        const k1 = raw();
        const s1 = await sealTo(first.publicKey, k1, "thread:t1", 1);
        expect(await h.open({ op: "open", sealed: s1, ctx: "thread:t1", version: 1 })).toEqual(k1);
        const second = await h.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        const k2 = raw();
        const s2 = await sealTo(second.publicKey, k2, "thread:t1", 2);
        expect(await h.open({ op: "open", sealed: s2, ctx: "thread:t1", version: 2 })).toEqual(k2);
        expect(await h.open({ op: "open", sealed: s1, ctx: "thread:t1", version: 1 })).toEqual(k1);
        await expect(h.open({ op: "open", sealed: s1, ctx: "thread:t1", version: 2 })).rejects.toThrow();
        const stranger = await sealTo(kemPublicKeyFromSeed(generateKemSeed()), raw(), "thread:t1", 1);
        await expect(h.open({ op: "open", sealed: stranger, ctx: "thread:t1", version: 1 })).rejects.toThrow();
    });

    test("sign : identité ML-DSA-87 et messages ML-DSA-44, chacun sa clé", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const id = await h.generate({ op: "generate", ak, userId: "u1", slot: "sign-pq" });
        const m = await h.generate({ op: "generate", ak, userId: "u1", slot: "msg-pq", deviceId: "d1" });
        const s1 = h.sign({ op: "sign", key: "identity", message: msg, domain: "synco-e5-device-cert" });
        const s2 = h.sign({ op: "sign", key: "message", message: msg, domain: "synco-e5-message" });
        expect(pqVerify(id.publicKey, s1, msg, "synco-e5-device-cert", "ML-DSA-87")).toBe(true);
        expect(pqVerify(m.publicKey, s2, msg, "synco-e5-message", "ML-DSA-44")).toBe(true);
        expect(() => h.sign({ op: "sign", key: "identity", message: msg, domain: "pas-un-domaine" })).toThrow();
    });

    test("wipe : graines remises à zéro, plus rien ne s'ouvre ni ne se signe", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const kem = await h.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        await h.generate({ op: "generate", ak, userId: "u1", slot: "sign-pq" });
        const seeds = Object.values((h as any).seeds) as Uint8Array[];
        const sealed = await sealTo(kem.publicKey, raw(), "space:s1", 1);
        h.wipe();
        expect(seeds.every(s => s.every(b => b === 0))).toBe(true);
        expect(h.loaded()).toEqual([]);
        await expect(h.open({ op: "open", sealed, ctx: "space:s1", version: 1 })).rejects.toThrow();
        expect(() => h.sign({ op: "sign", key: "identity", message: msg, domain: "synco-e5-x" })).toThrow();
    });

    test("aucune réponse ne contient de graine", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const g = await h.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        expect(Object.keys(g).sort()).toEqual(["ciphertext", "iv", "publicKey"]);
        const seed = (h as any).seeds.kem as Uint8Array;
        const hex = Buffer.from(seed).toString("base64");
        expect(JSON.stringify(g).includes(hex)).toBe(false);
    });
});

describe("KemKeyHolder : rotation d'AK et archive (D35)", () => {
    test("reseal : la même graine se rouvre sous la nouvelle AK ; msg-pq lié à son appareil", async () => {
        const [ak1, ak2] = [await newAk(), await newAk()];
        const a = new KemKeyHolder();
        const kem = await a.generate({ op: "generate", ak: ak1, userId: "u1", slot: "kem" });
        const m = await a.generate({ op: "generate", ak: ak1, userId: "u1", slot: "msg-pq", deviceId: "d1" });
        const kem2 = await a.reseal({ op: "reseal", ak: ak2, userId: "u1", slot: "kem" });
        const m2 = await a.reseal({ op: "reseal", ak: ak2, userId: "u1", slot: "msg-pq", deviceId: "d1" });
        await expect(a.reseal({ op: "reseal", ak: ak2, userId: "u1", slot: "msg-pq", deviceId: "d2" })).rejects.toThrow();
        await expect(a.reseal({ op: "reseal", ak: ak2, userId: "u1", slot: "sign-pq" })).rejects.toThrow("verrouillée");
        const b = new KemKeyHolder();
        const pubs = await b.unlock({ op: "unlock", ak: ak2, userId: "u1", kem: kem2, msgPq: { sealed: m2, deviceId: "d1" } });
        expect(pubs).toEqual({ kemPublicKey: kem.publicKey, msgPublicKey: m.publicKey });
        await expect(new KemKeyHolder().unlock({ op: "unlock", ak: ak1, userId: "u1", kem: kem2 })).rejects.toThrow();
    });

    test("archive : graines ML-KEM gardées dans le Worker, PKCS#8 RSA rendus, rescellée en v2 sous la nouvelle AK", async () => {
        const { sealIdentityArchive, openIdentityArchiveEntries } = await import("./e2eeV4");
        const [ak1, ak2] = [await newAk(), await newAk()];
        const oldSeed = generateKemSeed();
        const rsa = new Uint8Array([1, 2, 3, 4]);
        const archive = await sealIdentityArchive(ak1, "u1", [{ kind: "rsa", pkcs8: rsa.slice() }, { kind: "ml-kem-1024", seed: oldSeed.slice() }]);
        const h = new KemKeyHolder();
        const kem = await h.generate({ op: "generate", ak: ak1, userId: "u1", slot: "kem" });
        const out = await h.unlock({ op: "unlock", ak: ak1, userId: "u1", kem, archive });
        expect(out.archivedRsa).toEqual([rsa]);
        // Un scellé pour l'ancienne clé ML-KEM s'ouvre (graine archivée), un pour la courante aussi.
        const k = raw();
        expect(await h.open({ op: "open", sealed: await sealTo(kemPublicKeyFromSeed(oldSeed), k, "aimem:o:u1", 2), ctx: "aimem:o:u1", version: 2 })).toEqual(k);
        expect(await h.open({ op: "open", sealed: await sealTo(kem.publicKey, k, "aimem:o:u1", 2), ctx: "aimem:o:u1", version: 2 })).toEqual(k);

        const resealed = await h.sealArchive({ op: "sealArchive", ak: ak2, userId: "u1" });
        const entries = await openIdentityArchiveEntries(ak2, "u1", resealed);
        expect(entries.map(e => e.kind)).toEqual(["rsa", "ml-kem-1024"]);
        await expect(openIdentityArchiveEntries(ak1, "u1", resealed)).rejects.toThrow();
    });

    test("archive illisible : tout ou rien, aucune graine chargée", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const kem = await new KemKeyHolder().generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        await expect(h.unlock({ op: "unlock", ak, userId: "u1", kem, archive: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" })).rejects.toThrow();
        expect(h.loaded()).toEqual([]);
        await expect(h.sealArchive({ op: "sealArchive", ak, userId: "u1" })).rejects.toThrow("Archive non chargée");
    });

    test("recharger la même graine ne l'archive pas une seconde fois ; wipe efface tout", async () => {
        const ak = await newAk();
        const h = new KemKeyHolder();
        const kem = await h.generate({ op: "generate", ak, userId: "u1", slot: "kem" });
        await h.unlock({ op: "unlock", ak, userId: "u1", kem });
        await h.unlock({ op: "unlock", ak, userId: "u1", kem });
        expect((h as unknown as { archivedKem: Uint8Array[] }).archivedKem.length).toBe(0);
        h.wipe();
        expect(h.loaded()).toEqual([]);
    });
});
