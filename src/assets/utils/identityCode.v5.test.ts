import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { user } from "@/assets/var";
import { importAccountKey } from "./e2eeV4";
import { kemPublicKey, privateKey, privateSignKey } from "./crypto";
import { identityCodeWith } from "./identityCode";
import * as kemKey from "./kemKey";
import { installFakeKemWorker } from "./kemKeyTestkit";
import { generateKemSeed, kemPublicKeyFromSeed } from "./pqKem";
import { pqSignPublicKeyFromSeed } from "./pqSig";

/** Code de sécurité d'un compte v5 : ses clés servies sont confrontées à celles du Worker, comme en v4 à celles de la page. */
const contact = JSON.parse(JSON.stringify({
    publicKey: kemPublicKeyFromSeed(generateKemSeed()),
    publicSignKey: pqSignPublicKeyFromSeed("ML-DSA-87", crypto.getRandomValues(new Uint8Array(32))),
}));
let me: { publicKey: string; publicSignKey: string };
let before: unknown;

beforeEach(async () => {
    installFakeKemWorker();
    before = user.value;
    const ak = await importAccountKey(crypto.getRandomValues(new Uint8Array(32)));
    const [kem, sign] = [await kemKey.generate(ak, "me", "kem"), await kemKey.generate(ak, "me", "sign-pq")];
    me = { publicKey: kem.publicKey, publicSignKey: sign.publicKey };
    privateKey.value = null;
    privateSignKey.value = null;
    kemPublicKey.value = kem.publicKey;
    (user as any).value = { id: "me", ...me };
});
afterEach(() => { kemPublicKey.value = null; (user as any).value = before; });

describe("code de sécurité, compte v5", () => {
    test("le même code chez les deux personnes", async () => {
        const mine = await identityCodeWith(contact);
        const { identityCode } = await import("./keyTrust");
        expect(await identityCode(contact, me)).toBe(mine);
    });

    test("clé de chiffrement ou de signature servie à tort pour soi : aucun code affiché", async () => {
        (user as any).value = { id: "me", ...me, publicSignKey: contact.publicSignKey };
        await expect(identityCodeWith(contact)).rejects.toThrow();
        (user as any).value = { id: "me", ...me, publicKey: contact.publicKey };
        await expect(identityCodeWith(contact)).rejects.toThrow();
    });

    test("session verrouillée : aucun code affiché", async () => {
        kemPublicKey.value = null;
        await expect(identityCodeWith(contact)).rejects.toThrow();
    });
});
