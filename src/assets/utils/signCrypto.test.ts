import { describe, expect, test } from "bun:test";
import { deriveLinkKeys } from "./linkCrypto";
import {
    buildSignUrl, deriveSignKeys, extendsBase, fileUidOf, newSignRequestId, newSignSecret, openSignMeta, parseSignLocation,
    sealSignMeta, sha256Hex, signAuthHashOf, unwrapDekForSignature, unwrapSignSecretFromSpace, wrapDekForSignature,
    wrapSignSecretForSpace,
} from "./signCrypto";

const UID = btoa(String.fromCharCode(...new Uint8Array(16).fill(7)));
const KEY = `v3:${UID}:d3JhcHBlZA==:bWFuaWZlc3Q=`;
const spaceKey = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

describe("signCrypto", () => {
    test("dérivation déterministe, liée à la demande, distincte des liens", async () => {
        const id = newSignRequestId();
        const secret = newSignSecret();
        const a = await deriveSignKeys(id, secret);
        const b = await deriveSignKeys(id, secret);
        expect(a.auth).toBe(b.auth);
        expect((await deriveSignKeys(newSignRequestId(), secret)).auth).not.toBe(a.auth);
        expect((await deriveLinkKeys(id, secret)).auth).not.toBe(a.auth);
        expect(await signAuthHashOf(a.auth)).toMatch(/^[0-9a-f]{64}$/);
    });

    test("DEK : aller-retour, refusée pour une autre demande ou un autre fichier", async () => {
        const id = newSignRequestId();
        const { kek } = await deriveSignKeys(id, newSignSecret());
        const dek = crypto.getRandomValues(new Uint8Array(32));
        const copy = dek.slice();
        const wrapped = await wrapDekForSignature(dek, kek, id, fileUidOf(KEY));
        expect(wrapped).toStartWith("s1:");
        expect(await unwrapDekForSignature(wrapped, kek, id, UID)).toEqual(copy);
        await expect(unwrapDekForSignature(wrapped, kek, newSignRequestId(), UID)).rejects.toThrow();
        await expect(unwrapDekForSignature(wrapped, kek, id, "autre")).rejects.toThrow();
        expect(() => fileUidOf("legacy")).toThrow();
    });

    test("métadonnées et secret d'espace", async () => {
        const id = newSignRequestId();
        const { kek } = await deriveSignKeys(id, newSignSecret());
        const meta = { fileName: "contrat.pdf", message: "Merci de signer", from: "Alice", field: "Signature2", signerLabel: "Jean" };
        expect(await openSignMeta(await sealSignMeta(meta, kek, id), kek, id)).toEqual(meta);
        await expect(openSignMeta(await sealSignMeta(meta, kek, id), kek, newSignRequestId())).rejects.toThrow();

        const key = await spaceKey();
        const secret = newSignSecret();
        const wrapped = await wrapSignSecretForSpace(key, id, secret);
        expect(await unwrapSignSecretFromSpace(wrapped, key, id)).toEqual(secret);
    });

    test("URL : secret dans le fragment, relu à l'identique", () => {
        const id = newSignRequestId();
        const secret = newSignSecret();
        const url = new URL(buildSignUrl("https://share.synco.one/", id, secret));
        expect(url.pathname).toBe(`/s/${id}`);
        expect(parseSignLocation(url.pathname, url.hash)).toEqual({ requestId: id, secret });
        expect(parseSignLocation(`/l/${id}`, url.hash)).toBeNull();
        expect(parseSignLocation(url.pathname, "")).toBeNull();
    });

    test("le PDF signé doit prolonger la version préparée", async () => {
        const base = new TextEncoder().encode("%PDF-1.7 base");
        const hash = await sha256Hex(base);
        const signed = new Uint8Array([...base, ...new TextEncoder().encode(" révision")]);
        expect(await extendsBase(signed, hash, base.length)).toBe(true);
        const tampered = signed.slice();
        tampered[3] = 0;
        expect(await extendsBase(tampered, hash, base.length)).toBe(false);
        expect(await extendsBase(base, hash, base.length)).toBe(false);
    });
});
