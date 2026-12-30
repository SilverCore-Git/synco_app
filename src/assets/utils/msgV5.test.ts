import { describe, expect, test } from "bun:test";
import { pqSignPublicKeyFromSeed, pqSignWithSeed } from "./pqSig";
import { toB64 } from "./pqKem";
import {
    MESSAGE_DOMAIN, MKC1_DOMAIN, MsgV5Error, d4Aad, d4Signed, formatD4, formatM4, isD4Nonce, isM4Iv, m4Aad, m4Signed, messageKeyId,
    messageKeyValidAt, mkc1Bytes, parseD4, parseM4, verifyMessageSignature, verifyMkc1,
} from "./msgV5";

const seed = (b: number) => new Uint8Array(32).fill(b);
const idSeed = seed(1);
const mkSeed = seed(2);
const idPk = pqSignPublicKeyFromSeed("ML-DSA-87", idSeed);
const mkPk = pqSignPublicKeyFromSeed("ML-DSA-44", mkSeed);
const iv = toB64(new Uint8Array(12).fill(7));
const ct = toB64(new Uint8Array(40).fill(9));

async function cert(issuedAt = 1_766_000_000_000) {
    const mkid = await messageKeyId(mkPk);
    const body = { userId: "u1", deviceId: "dev1", mkid, publicKey: mkPk, issuedAt };
    return { ...body, certificate: toB64(pqSignWithSeed("ML-DSA-87", idSeed, mkc1Bytes(body), MKC1_DOMAIN)) };
}

describe("mkid", () => {
    test("22 caractères base64url, stable, indépendant de l'ordre des membres", async () => {
        const id = await messageKeyId(mkPk);
        expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
        const { alg, kty, pub } = JSON.parse(mkPk);
        expect(await messageKeyId(JSON.stringify({ pub, kty, alg }))).toBe(id);
    });
    test("refuse une clé ML-DSA-87", async () => {
        await expect(messageKeyId(idPk)).rejects.toThrow();
    });
});

describe("certificat mkc1", () => {
    test("octets signés", async () => {
        const c = await cert(42);
        const s = new TextDecoder().decode(mkc1Bytes(c));
        expect(s).toBe(`synco-mkc1|u1|dev1|${c.mkid}|${mkPk}|42`);
    });
    test("valide avec la bonne identité", async () => {
        expect(await verifyMkc1(await cert(), idPk)).toBe(true);
    });
    test("refusé : autre identité, champ modifié, mkid faux, domaine faux", async () => {
        const c = await cert();
        expect(await verifyMkc1(c, pqSignPublicKeyFromSeed("ML-DSA-87", seed(3)))).toBe(false);
        expect(await verifyMkc1({ ...c, deviceId: "dev2" }, idPk)).toBe(false);
        expect(await verifyMkc1({ ...c, issuedAt: c.issuedAt + 1 }, idPk)).toBe(false);
        expect(await verifyMkc1({ ...c, mkid: "A".repeat(22) }, idPk)).toBe(false);
        const otherDomain = toB64(pqSignWithSeed("ML-DSA-87", idSeed, mkc1Bytes(c), "synco-e5-message"));
        expect(await verifyMkc1({ ...c, certificate: otherDomain }, idPk)).toBe(false);
        expect(await verifyMkc1({ ...c, certificate: "!!" }, idPk)).toBe(false);
    });
    test("séparateur interdit dans les identifiants", () => {
        expect(() => mkc1Bytes({ userId: "u|1", deviceId: "d", mkid: "A".repeat(22), publicKey: mkPk, issuedAt: 1 })).toThrow(MsgV5Error);
    });
    test("révocation : date du serveur (D28)", () => {
        expect(messageKeyValidAt({ revokedAt: null }, 5)).toBe(true);
        expect(messageKeyValidAt({ revokedAt: 10 }, 9)).toBe(true);
        expect(messageKeyValidAt({ revokedAt: 10 }, 10)).toBe(false);
        expect(messageKeyValidAt({ revokedAt: 10 }, NaN)).toBe(false);
    });
});

describe("m4", () => {
    test("aller-retour, signature et AAD", async () => {
        const mkid = await messageKeyId(mkPk);
        const signed = m4Signed("t1", "u1", "c-1", mkid, iv, ct, 0);
        expect(new TextDecoder().decode(signed)).toBe(`synco-msg-v4|thread|t1|u1|c-1|${mkid}|${iv}|${ct}|rev:0`);
        expect(new TextDecoder().decode(m4Aad("t1", "u1", "c-1", mkid, 2))).toBe(`synco-msg-v4|t1|u1|c-1|${mkid}|rev:2`);
        const signature = toB64(pqSignWithSeed("ML-DSA-44", mkSeed, signed, MESSAGE_DOMAIN));
        const s = formatM4({ iv, clientMsgId: "c-1", mkid, signature, rev: 0 });
        expect(isM4Iv(s)).toBe(true);
        const p = parseM4(s);
        expect(p).toEqual({ iv, clientMsgId: "c-1", mkid, signature, rev: 0 });
        expect(verifyMessageSignature(mkPk, p.signature, signed)).toBe(true);
        expect(verifyMessageSignature(mkPk, p.signature, m4Signed("t2", "u1", "c-1", mkid, iv, ct, 0))).toBe(false);
        expect(verifyMessageSignature(mkPk, p.signature, m4Signed("t1", "u1", "c-1", mkid, iv, ct, 1))).toBe(false);
    });
    test("formes refusées", async () => {
        const mkid = await messageKeyId(mkPk);
        const sig = toB64(new Uint8Array(2420));
        const ok = formatM4({ iv, clientMsgId: "c", mkid, signature: sig, rev: 3 });
        expect(() => parseM4(ok + ".1")).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(/\.3$/, ".03"))).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(/\.3$/, ".-1"))).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(/\.3$/, "."))).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(mkid, mkid.slice(1)))).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(sig, toB64(new Uint8Array(2419))))).toThrow(MsgV5Error);
        expect(() => parseM4(ok.replace(iv, toB64(new Uint8Array(16))))).toThrow(MsgV5Error);
        expect(() => formatM4({ iv, clientMsgId: "a.b", mkid, signature: sig, rev: 0 })).toThrow(MsgV5Error);
        expect(() => parseM4("m2." + ok.slice(3))).toThrow(MsgV5Error);
        expect(isM4Iv("m2.x")).toBe(false);
    });
});

describe("d4", () => {
    test("aller-retour, signature et AAD", async () => {
        const mkid = await messageKeyId(mkPk);
        const signed = d4Signed("u1", "u2", "c-9", 3, mkid, iv, ct, 1);
        expect(new TextDecoder().decode(signed)).toBe(`synco-msg-v4|dm|u1|u2|c-9|v3|${mkid}|${iv}|${ct}|rev:1`);
        expect(new TextDecoder().decode(d4Aad("u1", "u2", "c-9", 3, mkid, 1))).toBe(`synco-dm-v4|u1|u2|c-9|v3|${mkid}|rev:1`);
        const signature = toB64(pqSignWithSeed("ML-DSA-44", mkSeed, signed, MESSAGE_DOMAIN));
        const s = formatD4({ iv, clientMsgId: "c-9", k: 3, mkid, signature, rev: 1 });
        expect(isD4Nonce(s)).toBe(true);
        const p = parseD4(s);
        expect(p.k).toBe(3);
        expect(verifyMessageSignature(mkPk, p.signature, d4Signed("u1", "u2", p.clientMsgId, p.k, p.mkid, p.iv, ct, p.rev))).toBe(true);
        // Un m4 et un d4 ne sont jamais interchangeables : la signature d'un MP ne vaut pas pour un salon.
        expect(verifyMessageSignature(mkPk, p.signature, m4Signed("u2", "u1", "c-9", mkid, iv, ct, 1))).toBe(false);
    });
    test("formes refusées", async () => {
        const mkid = await messageKeyId(mkPk);
        const sig = toB64(new Uint8Array(2420));
        const ok = formatD4({ iv, clientMsgId: "c", k: 1, mkid, signature: sig, rev: 0 });
        expect(() => parseD4(ok + ".0")).toThrow(MsgV5Error);
        expect(() => parseD4(ok.replace(".1.", ".01."))).toThrow(MsgV5Error);
        expect(() => formatD4({ iv, clientMsgId: "c", k: -1, mkid, signature: sig, rev: 0 })).toThrow(MsgV5Error);
        expect(() => formatD4({ iv, clientMsgId: "c", k: 1.5, mkid, signature: sig, rev: 0 })).toThrow(MsgV5Error);
    });
});
