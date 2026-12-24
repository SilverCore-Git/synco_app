import { afterEach, describe, expect, mock, test } from "bun:test";
import { decryptChunk, encryptChunk, formatFileIv, parseFileIv, chunkCountForEncrypted, encryptedChunkRange } from "@/assets/utils/chunkedCryptoCore";

// Pas de Web Worker sous Bun : déchiffrement sur le thread principal.
mock.module("@/assets/utils/cryptoPool", () => ({
    decryptChunkInPool: (key: CryptoKey, prefix: Uint8Array, index: number, isLast: boolean, data: ArrayBuffer, uid?: Uint8Array) =>
        decryptChunk(key, prefix, index, isLast, data, uid),
}));

const { openManifestV3, unwrapFileKeyV3, wrapFileKeyV3 } = await import("@/assets/utils/fileKeyV3");
const { deriveSignKeys, fileUidOf, newSignRequestId, newSignSecret, sealSignMeta, sha256Hex, wrapDekForSignature } = await import("@/assets/utils/signCrypto");
const { SignedVersionStaleError, openSignRequest, uploadSignedPdf } = await import("./publicSigning");

const CHUNK = 1024;
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/** Un PDF chiffré comme l'app l'enregistre (v3, morceaux de CHUNK octets), et la demande qui le vise. */
async function fixture(plain: Uint8Array, base: Uint8Array = plain) {
    const spaceKek = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const fileUid = crypto.getRandomValues(new Uint8Array(16));
    const encryptedFileKey = await wrapFileKeyV3(raw.slice().buffer, spaceKek, fileUid, { v: 3, name: "contrat.pdf", mime: "application/pdf", size: plain.length });
    const dek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const noncePrefix = crypto.getRandomValues(new Uint8Array(8));
    const count = Math.max(1, Math.ceil(plain.length / CHUNK));
    const parts: Uint8Array[] = [];
    for (let i = 0; i < count; i++) {
        parts.push(new Uint8Array(await encryptChunk(dek, noncePrefix, i, i === count - 1, plain.slice(i * CHUNK, (i + 1) * CHUNK), fileUid)));
    }
    const blob = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((offset, p) => { blob.set(p, offset); return offset + p.length; }, 0);

    const requestId = newSignRequestId();
    const secret = newSignSecret();
    const { kek } = await deriveSignKeys(requestId, secret);
    const open = {
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        organization: { name: "Org", logo: null },
        wrappedDek: await wrapDekForSignature(raw, kek, requestId, fileUidOf(encryptedFileKey)),
        sealedMeta: await sealSignMeta({ fileName: "contrat.pdf", message: "Merci", from: "Alice", field: "Signature1" }, kek, requestId),
        encryptedFileKey,
        iv: formatFileIv({ chunkSize: CHUNK, noncePrefix }),
        size: blob.length,
        baseSha256: await sha256Hex(base),
        baseLength: base.length,
        seal: { algorithm: "sha256", maxCmsBytes: 16384 },
        blobId: "blob-1",
        download: { url: "https://cdn.test/v1/files/blob-1", ticket: "t", expiresAt: Date.now() + 3_600_000 },
    };
    return { spaceKek, encryptedFileKey, blob, requestId, secret, open };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** API et CDN simulés : rend ce que le signataire a envoyé. */
function serve(f: Fixture, stale = false) {
    const sent = { upload: null as null | { expectedBlobId: string; size: number; partSize: number; encryptedFileKey: string; iv: string }, parts: new Map<number, Uint8Array>(), completed: false, auth: [] as string[] };
    globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        const headers = new Headers(init.headers);
        if (url.includes("/api/public/signatures/")) sent.auth.push(headers.get("X-Signature-Auth") ?? "");
        if (url.endsWith("/open")) return Response.json(f.open);
        if (url.endsWith("/upload")) {
            if (stale) return Response.json({ error: "file_changed" }, { status: 409 });
            sent.upload = JSON.parse(String(init.body));
            return Response.json({ tid: "tid-1", cdnUrl: "https://cdn.test", ticket: "up", partSize: sent.upload!.partSize, partCount: 1 });
        }
        if (url === f.open.download.url) {
            const [, a, b] = /bytes=(\d+)-(\d+)/.exec(headers.get("Range") ?? "")!;
            return new Response(f.blob.slice(Number(a), Number(b) + 1), { status: 206 });
        }
        if (url.endsWith("/v1/uploads")) return new Response(null, { status: 201 });
        if (url.endsWith("/part")) {
            sent.parts.set(Number(headers.get("X-Part-Index")), new Uint8Array(init.body as ArrayBuffer));
            return new Response(null, { status: 204 });
        }
        if (url.endsWith("/complete")) { sent.completed = true; return Response.json({ ok: true }); }
        return new Response("introuvable", { status: 404 });
    }) as typeof fetch;
    return sent;
}

describe("publicSigning", () => {
    test("ouvre, vérifie, puis renvoie le PDF signé sous la même DEK, manifeste à jour", async () => {
        const base = crypto.getRandomValues(new Uint8Array(3000));
        const f = await fixture(base);
        const sent = serve(f);

        const opened = await openSignRequest(f.requestId, f.secret);
        expect(opened.pdf).toEqual(base);
        expect(opened.meta.from).toBe("Alice");

        const signed = new Uint8Array(base.length + 5000);
        signed.set(base, 0);
        signed.set(crypto.getRandomValues(new Uint8Array(5000)), base.length);
        await uploadSignedPdf(opened, signed);

        expect(sent.completed).toBe(true);
        expect(sent.upload!.expectedBlobId).toBe("blob-1");
        expect(new Set(sent.auth).size).toBe(1);
        const up = sent.upload!;
        // Même fileUid et même DEK emballée : seul le manifeste change (sameDataKey côté API).
        const prefix = (k: string) => k.slice(0, k.lastIndexOf(":"));
        expect(prefix(up.encryptedFileKey)).toBe(prefix(f.encryptedFileKey));
        expect(up.iv).not.toBe(f.open.iv);

        // Le créateur relit le fichier avec la clé d'espace, comme l'app.
        const { raw, fileUid } = await unwrapFileKeyV3(up.encryptedFileKey, f.spaceKek);
        const dek = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
        const manifest = await openManifestV3(up.encryptedFileKey, dek);
        expect(manifest).toMatchObject({ name: "contrat.pdf", size: signed.length });
        const format = parseFileIv(up.iv)!;
        const encrypted = new Uint8Array(up.size);
        for (const [i, part] of sent.parts) encrypted.set(part, encryptedChunkRange(i, up.size, format.chunkSize).start);
        const count = chunkCountForEncrypted(up.size, format.chunkSize);
        const out: Uint8Array[] = [];
        for (let i = 0; i < count; i++) {
            const { start, end } = encryptedChunkRange(i, up.size, format.chunkSize);
            out.push(new Uint8Array(await decryptChunk(dek, format.noncePrefix, i, i === count - 1, encrypted.slice(start, end), fileUid)));
        }
        expect(new Uint8Array(await new Blob(out as BlobPart[]).arrayBuffer())).toEqual(signed);
    });

    test("refuse un PDF qui ne prolonge pas la base, et un contenu servi différent", async () => {
        const base = crypto.getRandomValues(new Uint8Array(2000));
        const f = await fixture(base);
        const sent = serve(f);
        const opened = await openSignRequest(f.requestId, f.secret);

        const tampered = new Uint8Array(base.length + 100);
        tampered.set(base, 0);
        tampered[10] = tampered[10]! ^ 1;
        await expect(uploadSignedPdf(opened, tampered)).rejects.toThrow(/prolonge/);
        expect(sent.upload).toBeNull();

        const other = await fixture(base);
        serve({ ...other, open: { ...other.open, baseSha256: "0".repeat(64) } });
        await expect(openSignRequest(other.requestId, other.secret)).rejects.toThrow(/préparé/);
    });

    test("multisignature : ouvre une version déjà signée par un autre, et la prolonge", async () => {
        const base = crypto.getRandomValues(new Uint8Array(2000));
        const first = new Uint8Array(base.length + 700);
        first.set(base, 0);
        first.set(crypto.getRandomValues(new Uint8Array(700)), base.length);
        const f = await fixture(first, base);
        const sent = serve(f);

        const opened = await openSignRequest(f.requestId, f.secret);
        expect(opened.pdf).toEqual(first);

        // Un PDF qui prolonge la base mais efface la signature précédente est refusé.
        const dropped = new Uint8Array(base.length + 900);
        dropped.set(base, 0);
        await expect(uploadSignedPdf(opened, dropped)).rejects.toThrow(/prolonge/);
        expect(sent.upload).toBeNull();

        const second = new Uint8Array(first.length + 600);
        second.set(first, 0);
        await uploadSignedPdf(opened, second);
        expect(sent.completed).toBe(true);
    });

    test("refuse à l'ouverture un contenu qui ne commence pas par la base", async () => {
        const base = crypto.getRandomValues(new Uint8Array(1500));
        const other = crypto.getRandomValues(new Uint8Array(2500));
        const f = await fixture(other, base);
        serve(f);
        await expect(openSignRequest(f.requestId, f.secret)).rejects.toThrow(/préparé/);
    });

    test("409 file_changed : erreur dédiée, pour rouvrir et resigner", async () => {
        const base = crypto.getRandomValues(new Uint8Array(1200));
        const f = await fixture(base);
        serve(f, true);
        const opened = await openSignRequest(f.requestId, f.secret);
        const signed = new Uint8Array(base.length + 300);
        signed.set(base, 0);
        await expect(uploadSignedPdf(opened, signed)).rejects.toBeInstanceOf(SignedVersionStaleError);
    });
});
