import { describe, expect, test } from "bun:test";
import {
    BoardCryptoError, SeqTracker, createSessionKey, messageAad, newClientId, openMessage, openSessionKey, sealMessage,
    toBase64, type IncomingEnvelope,
} from "./boardCrypto";

const kek256 = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const codeOf = async (p: Promise<unknown>) => {
    try { await p; } catch (e) { return e instanceof BoardCryptoError ? e.code : `autre: ${e}`; }
    return "aucune erreur";
};

const FILE = "file-1";
const SESSION = "session-1";
const alice = { userId: "alice", cid: "tab-alice-1" };

async function session() {
    const kek = await kek256();
    const { key, wrapped } = await createSessionKey(kek, { fileId: FILE, sessionId: SESSION, keyVersion: 4 });
    return { kek, key, wrapped, ctx: { fileId: FILE, sessionId: SESSION, key } };
}

/** Ce que le serveur relaie : l'enveloppe émise + l'expéditeur authentifié. */
const relay = (env: object, from = { userId: "alice", socketId: "s-a" }) => ({ ...env, from }) as IncomingEnvelope;

describe("clé de session", () => {
    test("aller-retour : la BSK ouverte par un autre membre déchiffre les messages", async () => {
        const { kek, wrapped, ctx } = await session();
        const opened = await openSessionKey(kek, { fileId: FILE, sessionId: SESSION }, wrapped);
        const env = await sealMessage(ctx, alice, "op", 1, { elements: [{ id: "r1" }] });
        expect(await openMessage({ ...ctx, key: opened }, relay(env))).toEqual({ elements: [{ id: "r1" }] });
        expect(opened.extractable).toBe(false);
    });

    test("mauvais fichier, mauvaise session, autre version de clé ou autre KEK : refus", async () => {
        const { kek, wrapped } = await session();
        expect(await codeOf(openSessionKey(kek, { fileId: "file-2", sessionId: SESSION }, wrapped))).toBe("bad_key");
        expect(await codeOf(openSessionKey(kek, { fileId: FILE, sessionId: "session-2" }, wrapped))).toBe("bad_key");
        expect(await codeOf(openSessionKey(kek, { fileId: FILE, sessionId: SESSION }, { ...wrapped, keyVersion: 5 }))).toBe("bad_key");
        expect(await codeOf(openSessionKey(await kek256(), { fileId: FILE, sessionId: SESSION }, wrapped))).toBe("bad_key");
        expect(await codeOf(openSessionKey(kek, { fileId: FILE, sessionId: SESSION }, { ...wrapped, iv: toBase64(new Uint8Array(8)) }))).toBe("bad_key");
    });

    test("une KEK qui n'est pas de l'AES-256 est refusée", async () => {
        const kek128 = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, false, ["encrypt", "decrypt"]);
        expect(await codeOf(createSessionKey(kek128, { fileId: FILE, sessionId: SESSION, keyVersion: 1 }))).toBe("weak_key");
    });
});

describe("messages", () => {
    test("AAD falsifiée : expéditeur, type, seq, instance cliente ou version changés => refus", async () => {
        const { ctx } = await session();
        const env = await sealMessage(ctx, alice, "op", 7, { x: 1 });
        expect(await codeOf(openMessage(ctx, relay(env, { userId: "bob", socketId: "s-b" })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, type: "file-chunk" })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, seq: 8 })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, cid: "tab-autre" })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, sig: "AAAA" })))).toBe("bad_message");
    });

    test("message déplacé vers un autre tableau ou une autre session : refus", async () => {
        const { ctx } = await session();
        const env = await sealMessage(ctx, alice, "op", 1, { x: 1 });
        expect(await codeOf(openMessage({ ...ctx, fileId: "file-2" }, relay(env)))).toBe("bad_message");
        expect(await codeOf(openMessage({ ...ctx, sessionId: "session-2" }, relay(env)))).toBe("bad_message");
        // Même tableau et même session mais autre clé (session renouvelée) : refus aussi.
        const other = await session();
        expect(await codeOf(openMessage(other.ctx, relay(env)))).toBe("bad_message");
    });

    test("corps altéré ou tronqué : refus", async () => {
        const { ctx } = await session();
        const env = await sealMessage(ctx, alice, "op", 1, { x: 1 });
        const flipped = env.body.slice(0, 20) + (env.body[20] === "A" ? "B" : "A") + env.body.slice(21);
        expect(await codeOf(openMessage(ctx, relay({ ...env, body: flipped })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, body: env.body.slice(0, 16) })))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, relay({ ...env, body: "%%%" })))).toBe("bad_message");
    });

    test("v2 signée acceptée (vérifiée si possible), v2 sans signature refusée, v3 inconnue", async () => {
        const { ctx } = await session();
        // Message v2 fabriqué comme le fera un futur client : AAD v2, signature dans `sig`.
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const aad = messageAad(2, FILE, SESSION, "alice", alice.cid, "op", 3);
        const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, ctx.key, new TextEncoder().encode('{"ok":true}')));
        const body = new Uint8Array([...iv, ...ct]);
        const v2 = relay({ fileId: FILE, sessionId: SESSION, v: 2, type: "op", cid: alice.cid, seq: 3, body: toBase64(body), sig: toBase64(new Uint8Array(3309)) });
        // Sans clés d'identité PQ : acceptée avec les garanties de la v1 (un ancien client n'ignore pas un récent).
        expect(await openMessage(ctx, v2)).toEqual({ ok: true });
        expect(await openMessage(ctx, v2, async () => true)).toEqual({ ok: true });
        expect(await codeOf(openMessage(ctx, { ...v2, sig: "" }))).toBe("unsigned");
        expect(await codeOf(openMessage(ctx, v2, async () => false))).toBe("bad_message");
        expect(await codeOf(openMessage(ctx, { ...v2, v: 3 }))).toBe("unsupported_version");
        // La v1 reste lue à l'identique.
        const v1 = await sealMessage(ctx, alice, "op", 4, { v: 1 });
        expect(await openMessage(ctx, relay(v1))).toEqual({ v: 1 });
    });

    test("deux chiffrements du même contenu diffèrent (IV aléatoire)", async () => {
        const { ctx } = await session();
        const a = await sealMessage(ctx, alice, "pointer", 1, { x: 1 });
        const b = await sealMessage(ctx, alice, "pointer", 1, { x: 1 });
        expect(a.body).not.toBe(b.body);
    });
});

describe("suivi des seq", () => {
    test("rejeu et seq qui recule rejetés", () => {
        const t = new SeqTracker();
        expect(t.check("alice/tab", 1, true)).toBe("ok");
        expect(t.check("alice/tab", 2, true)).toBe("ok");
        expect(t.check("alice/tab", 2, true)).toBe("replay");
        expect(t.check("alice/tab", 1, true)).toBe("replay");
    });

    test("trou détecté en mode strict ; arrivée en cours de session acceptée", () => {
        const t = new SeqTracker();
        expect(t.check("bob/tab", 40, true)).toBe("ok");
        expect(t.check("bob/tab", 43, true)).toBe("gap");
        expect(t.check("bob/tab", 44, true)).toBe("ok");
        expect(t.check("bob/pointer", 10, false)).toBe("ok");
        expect(t.check("bob/pointer", 20, false)).toBe("ok");
        expect(t.check("bob/pointer", 15, false)).toBe("replay");
    });

    test("flux indépendants par instance cliente", () => {
        const t = new SeqTracker();
        expect(t.check("alice/tab-1", 1, true)).toBe("ok");
        expect(t.check("alice/tab-2", 1, true)).toBe("ok");
        expect(newClientId()).toMatch(/^[A-Za-z0-9_-]{22}$/);
    });
});
