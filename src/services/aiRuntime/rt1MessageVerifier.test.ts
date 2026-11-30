import { describe, expect, mock, test } from "bun:test";

/**
 * Vérificateur d'auteur `rt1:` (12 §4.3, 03 §10 ; L15-rt) : mandat v2 servi, certificat du runtime signé par l'admin,
 * mandat signé par l'expéditeur, signature `csk` sur les octets `m3` (déclaration comprise), règle `rt1Policy`.
 */

mock.module("idb-keyval", () => ({ get: async () => undefined, set: async () => undefined, del: async () => undefined }));

const { canonicalRuntimeEcJwk, signRuntimeCertificate, runtimeFingerprintHex, toB64, toB64u } = await import("@/assets/utils/runtimeCert");
const { signMandateV2, signMandate } = await import("@/assets/utils/runtimeDelegation");
const { threadSignedV3, formatM3Iv } = await import("@/assets/utils/agentMessage");
const { createRt1AuthorVerifier, createDelegationChecker, resolveRuntimeAuthoredMessages } = await import("./rt1MessageVerifier");
const { editedMessageIds } = await import("./actionPlan");

const enc = new TextEncoder();
const ORG = "org1";
const USER = "alice";
const RUNTIME = "7d3f2c1e-8a4b-4c6d-9e0f-1a2b3c4d5e6f";
const DELEG = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const THREAD = "t1";
const TD = "td1:eyJ2IjoxfQ:" + "A".repeat(86);
const pair = () => crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = async (k: CryptoKey) => canonicalRuntimeEcJwk(await crypto.subtle.exportKey("jwk", k));

interface World {
    admin: CryptoKeyPair; user: CryptoKeyPair; csk: CryptoKeyPair; other: CryptoKeyPair;
    mandate: Record<string, unknown>; keys: Record<string, string>;
}

async function world(o: { mode?: "auto" | "plan"; version?: 1 | 2; mandateUser?: string; certOrg?: string } = {}): Promise<World> {
    const [admin, user, csk, other, kex] = await Promise.all([pair(), pair(), pair(), pair(), crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])]);
    const keys = { sig: toB64u(new Uint8Array(32).fill(1)), kex: await jwk(kex.publicKey), csk: await jwk(csk.publicKey) };
    const cert = { orgId: o.certOrg ?? ORG, runtimeId: RUNTIME, url: "https://runtime.example.com", keys, adminId: "admin", issuedAt: 1_795_000_000, serial: 1 };
    const certSig = await signRuntimeCertificate(admin.privateKey, cert);
    const fprHex = await runtimeFingerprintHex(RUNTIME, keys);
    const userId = o.mandateUser ?? USER;
    const ctx = { userId, orgId: ORG, runtimeId: RUNTIME, delegationId: DELEG, scope: "org" as const, iat: 1_795_000_000, exp: 1_795_604_800 };
    const wrap = "srd1.test";
    const owner = "ab".repeat(32);
    const version = o.version ?? 2;
    const signature = version === 2 ? await signMandateV2(user.privateKey, ctx, fprHex, wrap, owner, o.mode ?? "auto") : await signMandate(user.privateKey, ctx, fprHex, wrap);
    const wrapHash = toB64u(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(wrap))));
    const mandate = {
        delegationId: DELEG, userId, orgId: ORG, runtimeId: RUNTIME, scope: "org", iat: ctx.iat, exp: ctx.exp, wrapHash, signature,
        version, mode: version === 2 ? (o.mode ?? "auto") : "plan", ownerRsaSpkiHex: version === 2 ? owner : null,
        certificate: { v: 1, ...cert, signature: certSig },
    };
    return { admin, user, csk, other, mandate, keys };
}

async function depsOf(w: World, o: { production?: boolean; adminKey?: CryptoKey } = {}) {
    const keyOf: Record<string, string> = { admin: await jwk((o.adminKey ?? w.admin.publicKey)), [USER]: await jwk(w.user.publicKey) };
    let mandateCalls = 0;
    return {
        calls: () => mandateCalls,
        deps: {
            api: { request: async (_m: string, path: string) => { mandateCalls++; return path.endsWith(`/delegations/${DELEG}/mandate`) ? { status: 200, body: w.mandate } : { status: 404, body: {} }; } },
            signTrust: { verify: async (_u: string, served: string | null, verify: (k: string) => Promise<boolean>) => (served && (await verify(served)) ? "trusted" as const : "none" as const) },
            signKeyOf: (_o: string, u: string) => keyOf[u] ?? null,
            production: o.production ?? true,
        },
    };
}

async function signedMessage(csk: CryptoKey, td: string | null = TD) {
    const bytes = threadSignedV3(THREAD, USER, "cid1", `rt1:${DELEG}`, "AAECAwQFBgcICQoL", "Y2hpZmZyZQ==", 0, td);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, csk, enc.encode(bytes)));
    return { signed: enc.encode(bytes), signature: sig };
}

const input = (m: { signed: Uint8Array; signature: Uint8Array }, extra: Record<string, unknown> = {}) =>
    ({ delegationId: DELEG, senderId: USER, threadId: THREAD, orgId: ORG, ...m, ...extra });

describe("vérificateur rt1: (mandat, certificat, csk)", () => {
    test("chaîne complète et signature csk couvrant td : verified ; mandat et certificat lus une fois (cache)", async () => {
        const w = await world();
        const { deps, calls } = await depsOf(w);
        const verify = createRt1AuthorVerifier(deps);
        const m = await signedMessage(w.csk.privateKey);
        expect(await verify(input(m))).toBe("verified");
        expect(await verify(input(m))).toBe("verified");
        expect(calls()).toBe(1);
    });

    test("signature csk fausse, d'une autre clé, ou sans la déclaration dans les octets : invalid", async () => {
        const w = await world();
        const verify = createRt1AuthorVerifier((await depsOf(w)).deps);
        const good = await signedMessage(w.csk.privateKey);
        const otherKey = await signedMessage(w.other.privateKey);
        expect(await verify(input(otherKey))).toBe("invalid");
        // Octets présentés sans `td` (septième partie ôtée par le serveur) : la signature ne couvre plus ces octets.
        const withoutTd = enc.encode(threadSignedV3(THREAD, USER, "cid1", `rt1:${DELEG}`, "AAECAwQFBgcICQoL", "Y2hpZmZyZQ==", 0, null));
        expect(await verify(input({ signed: withoutTd, signature: good.signature }))).toBe("invalid");
        const flipped = good.signature.slice();
        flipped[10] = (flipped[10] ?? 0) ^ 1;
        expect(await verify(input({ signed: good.signed, signature: flipped }))).toBe("invalid");
    });

    test("expéditeur différent du mandat, autre org, autre délégation : invalid", async () => {
        const w = await world();
        const verify = createRt1AuthorVerifier((await depsOf(w)).deps);
        const m = await signedMessage(w.csk.privateKey);
        expect(await verify(input(m, { senderId: "bob" }))).toBe("invalid");
        expect(await verify(input(m, { orgId: "org2" }))).toBe("invalid");
        expect(await verify(input(m, { delegationId: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e" }))).toBe("invalid");
        expect(await verify(input(m, { orgId: null }))).toBe("invalid");
    });

    test("mandat signé par un autre que l'expéditeur, certificat d'un autre signataire ou d'une autre org : invalid", async () => {
        const forged = await world({ mandateUser: "mallory" });
        expect(await createRt1AuthorVerifier((await depsOf(forged)).deps)(input(await signedMessage(forged.csk.privateKey), { senderId: "mallory" }))).toBe("invalid");
        const w = await world();
        const intruder = await pair();
        const badAdmin = (await depsOf(w, { adminKey: intruder.publicKey })).deps;
        expect(await createRt1AuthorVerifier(badAdmin)(input(await signedMessage(w.csk.privateKey)))).toBe("invalid");
        const otherOrg = await world({ certOrg: "org2" });
        expect(await createRt1AuthorVerifier((await depsOf(otherOrg)).deps)(input(await signedMessage(otherOrg.csk.privateKey)))).toBe("invalid");
    });

    test("règle rt1Policy : v2 plan → invalid ; v1 → invalid en production, unsigned hors production", async () => {
        const plan = await world({ mode: "plan" });
        expect(await createRt1AuthorVerifier((await depsOf(plan)).deps)(input(await signedMessage(plan.csk.privateKey)))).toBe("invalid");
        const v1 = await world({ version: 1 });
        const m = await signedMessage(v1.csk.privateKey);
        expect(await createRt1AuthorVerifier((await depsOf(v1)).deps)(input(m))).toBe("invalid");
        expect(await createRt1AuthorVerifier((await depsOf(v1, { production: false })).deps)(input(m))).toBe("unsigned");
    });
});

describe("cache des délégations (relecture I3) : seuls les verdicts sur données lues", () => {
    /** API scriptée : réponses successives (une exception = échec de transport). */
    function scripted(w: World, replies: Array<"ok" | "throw" | number>) {
        let calls = 0;
        const request = async () => {
            const r = replies[Math.min(calls, replies.length - 1)]!;
            calls++;
            if (r === "throw") throw new Error("réseau");
            return r === "ok" ? { status: 200, body: w.mandate } : { status: r, body: {} };
        };
        return { request, calls: () => calls };
    }

    test("échec de transport, 401, 429, 500 : jamais retenus, la vérification suivante relit et réussit", async () => {
        const w = await world();
        const base = (await depsOf(w)).deps;
        for (const first of ["throw", 401, 429, 500] as const) {
            const api = scripted(w, [first, "ok"]);
            const check = createDelegationChecker({ ...base, api: { request: api.request } });
            expect(await check(ORG, DELEG)).toBeNull();
            expect(await check(ORG, DELEG)).not.toBeNull();
            expect(api.calls()).toBe(2);
            // Verdict positif retenu.
            expect(await check(ORG, DELEG)).not.toBeNull();
            expect(api.calls()).toBe(2);
        }
    });

    test("clé de signature indisponible (unknown) ou annuaire en échec : non retenu", async () => {
        const w = await world();
        const { deps } = await depsOf(w);
        let mode: "unknown" | "throw" | "real" = "unknown";
        const signTrust = {
            verify: async (u: string, served: string | null, verify: (k: string) => Promise<boolean>) => {
                if (mode === "throw") throw new Error("annuaire");
                if (mode === "unknown") return "unknown" as const;
                return deps.signTrust.verify(u, served, verify);
            },
        };
        let calls = 0;
        const check = createDelegationChecker({ ...deps, signTrust, api: { request: async (m: string, p: string) => { calls++; return deps.api.request(m, p); } } });
        expect(await check(ORG, DELEG)).toBeNull();
        mode = "throw";
        expect(await check(ORG, DELEG)).toBeNull();
        mode = "real";
        expect(await check(ORG, DELEG)).not.toBeNull();
        expect(calls).toBe(3);
    });

    test("404, 200 mal formé, signature du mandat fausse : verdicts retenus (une seule lecture)", async () => {
        const w = await world();
        const base = (await depsOf(w)).deps;
        const api404 = scripted(w, [404, "ok"]);
        const c404 = createDelegationChecker({ ...base, api: { request: api404.request } });
        expect(await c404(ORG, DELEG)).toBeNull();
        expect(await c404(ORG, DELEG)).toBeNull();
        expect(api404.calls()).toBe(1);

        let calls = 0;
        const malformed = createDelegationChecker({ ...base, api: { request: async () => { calls++; return { status: 200, body: { ...w.mandate, scope: "space" } }; } } });
        expect(await malformed(ORG, DELEG)).toBeNull();
        expect(await malformed(ORG, DELEG)).toBeNull();
        expect(calls).toBe(1);

        const forged = await world({ mandateUser: USER });
        const other = await pair();
        // Mandat signé par une autre clé que celle de l'utilisateur : refus `none`, retenu.
        const deps = (await depsOf(forged)).deps;
        let n = 0;
        const badSig = createDelegationChecker({
            ...deps,
            signKeyOf: (_o: string, u: string) => (u === USER ? null : deps.signKeyOf(_o, u)),
            signTrust: { verify: async (u: string, served: string | null, verify: (k: string) => Promise<boolean>) => {
                if (u !== USER) return deps.signTrust.verify(u, served, verify);
                return (await verify(await jwk(other.publicKey))) ? "trusted" as const : "none" as const;
            } },
            api: { request: async (m: string, p: string) => { n++; return deps.api.request(m, p); } },
        });
        expect(await badSig(ORG, DELEG)).toBeNull();
        expect(await badSig(ORG, DELEG)).toBeNull();
        expect(n).toBe(1);
    });
});

describe("runtimeAuthoredMessages (12 §4.2)", () => {
    async function served(csk: CryptoKey, o: { author?: string; senderId?: string; content?: string } = {}) {
        const author = o.author ?? `rt1:${DELEG}`;
        const bytes = threadSignedV3(THREAD, o.senderId ?? USER, "cid1", author, "AAECAwQFBgcICQoL", "Y2hpZmZyZQ==", 0, null);
        const sig = toB64(new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, csk, enc.encode(bytes))));
        const iv = formatM3Iv({ iv: "AAECAwQFBgcICQoL", clientMsgId: "cid1", author, signature: sig, rev: 0, td: null });
        return { threadId: THREAD, senderId: o.senderId ?? USER, content: o.content ?? "Y2hpZmZyZQ==", iv };
    }

    test("seul un message de l'utilisateur, m3 rt1: signé par la csk, d'une délégation de lui vers le runtime courant", async () => {
        const w = await world();
        const { deps } = await depsOf(w);
        const checker = createDelegationChecker(deps);
        const verify = createRt1AuthorVerifier(deps, checker);
        const ai = formatM3Iv({ iv: "AAECAwQFBgcICQoL", clientMsgId: "cid1", author: "ai", signature: "c2ln", rev: 0 });
        const messages: Record<string, { threadId: string; senderId: string; content: string; iv: string }> = {
            agent: await served(w.csk.privateKey),
            device: { threadId: THREAD, senderId: USER, content: "Y2hpZmZyZQ==", iv: ai },
            human: { threadId: THREAD, senderId: USER, content: "Y2hpZmZyZQ==", iv: "m2.AAECAwQFBgcICQoL.c1.c2ln" },
            otherSender: await served(w.csk.privateKey, { senderId: "bob" }),
            // Relecture M2 : en-tête rt1: valide recopié sur un autre chiffré, ou signé par une autre clé que la csk.
            copiedHeader: { ...(await served(w.csk.privateKey)), content: "QXV0cmUgY2hpZmZyw6k=" },
            otherKey: await served(w.other.privateKey),
        };
        const run = (runtimeId: string | null) => resolveRuntimeAuthoredMessages({
            orgId: ORG, userId: USER, runtimeId, messageIds: [...Object.keys(messages), "absent"], fetchMessage: async id => messages[id] ?? null,
        }, checker, verify);
        expect([...await run(RUNTIME)]).toEqual(["agent"]);
        expect([...await run("11111111-2222-4333-8444-555555555555")]).toEqual([]);
        expect([...await run(null)]).toEqual([]);
    });

    test("messageId des message.edit d'un plan", () => {
        const plan = { actions: [
            { n: 1, kind: "message.edit", args: { messageId: "m1", text: "x" } },
            { n: 2, kind: "message.send", args: { threadId: "t", text: "x" } },
            { n: 3, kind: "message.edit", args: { text: "x" }, argsRefs: { messageId: "$1.id" } },
        ] };
        expect(editedMessageIds(plan)).toEqual(["m1"]);
    });
});

