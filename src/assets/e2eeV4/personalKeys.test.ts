import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { archivedPrivateKeys, openForMe, privateKey, sealForRecipient } from "../utils/crypto";
import { ecdsaIdentitySigner } from "../utils/identitySigner";
import { envelopeSignedBy, signKeyEnvelope } from "../utils/keyEnvelope";
import { installFakeKemWorker } from "../utils/kemKeyTestkit";
import type { KeyContext } from "../utils/keyPinning";
import { resealPersonalKeys, type PersonalKeysDeps } from "./personalKeys";
import { prepareV4Account, rotateIdentity, type PersonalKey } from "./session";
import { U, device, fakeServer, sealedOf, served } from "./testkit";

/** Re-scellement des clés personnelles après migration v4 → v5 (P4, inventaire §4.5). */

beforeEach(() => { installFakeKemWorker(); privateKey.value = null; archivedPrivateKeys.value = []; });
afterAll(() => { privateKey.value = null; archivedPrivateKeys.value = []; });

const raw = (n: number) => new Uint8Array(32).fill(n).buffer as ArrayBuffer;

async function migrated() {
    const server = fakeServer();
    const a = device(server.api);
    const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
    await prepared.commit(true);
    const old = { keys: prepared.keys, publicKey: server.state.user!.publicKey, publicSignKey: server.state.user!.publicSignKey };
    const stranger = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);

    const key = async (kind: PersonalKey["kind"], ref: string, ctx: KeyContext, n: number, over: Partial<PersonalKey> = {}, signer: CryptoKey | null = old.keys.privateSignKey): Promise<PersonalKey> => ({
        kind, ref, orgId: "org1", version: 1, encryptedKey: await sealForRecipient(old.publicKey, raw(n), { ctx, version: 1 }),
        creatorId: signer ? U : null, commitment: null, signature: null,
        ...(signer ? await signKeyEnvelope(raw(n), ctx, 1, ecdsaIdentitySigner(signer)) : {}), ...over,
    });
    const conv = (ref: string) => `aiconv:org1:${ref}` as KeyContext;
    server.state.personalKeys = [
        await key("memory", "org1", `aimem:org1:${U}`, 1),
        await key("memory", "org2", `aimem:org2:${U}`, 2, { orgId: "org2" }, stranger.privateKey),
        await key("whiteboard", "org1", `wb:org1:${U}`, 3, {}, null),
        await key("ai", "org1", "ai:org1", 4),
        await key("ai", "org3", "ai:org3", 5, { orgId: "org3" }, stranger.privateKey),
        await key("conversation", "s1", conv("s1"), 6, { envelopeCtxVersion: 2 }),
        { ...(await key("conversation", "perdue", conv("perdue"), 7)), encryptedKey: btoa("x".repeat(256)) },
    ];

    server.state.v5Enabled = true;
    server.state.migrationOpen = true;
    return { server, a, old };
}

describe("clés personnelles", () => {
    test("migration : chaque clé lisible repasse en pq1 avec la même valeur ; seule une enveloppe de soi est resignée", async () => {
        const { server, a, old } = await migrated();
        const result = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        archivedPrivateKeys.value = result.keys!.archivedKeys;
        const now = served(server.state);
        const deps: PersonalKeysDeps = {
            api: server.api, userId: U, ownPublicKey: now.publicKey, fetchSealed: a.dev.fetchSealed,
            verifySelf: async (verify) => ((await verify(now.publicSignKey)) || (await verify(old.publicSignKey)) ? "trusted" : "none"),
        };
        const before = structuredClone(server.state.personalKeys);
        expect(await resealPersonalKeys(deps, { all: true })).toEqual({ resealed: 5, skipped: 2 });

        const by = (kind: string, ref: string) => server.state.personalKeys.find((k) => k.kind === kind && k.ref === ref)!;
        const opens = async (k: PersonalKey, ctx: KeyContext) => new Uint8Array(await openForMe(k.encryptedKey, { ctx, version: 1 }))[0];
        expect(await opens(by("memory", "org1"), `aimem:org1:${U}`)).toBe(1);
        expect(await opens(by("whiteboard", "org1"), `wb:org1:${U}`)).toBe(3);
        expect(await opens(by("ai", "org1"), "ai:org1")).toBe(4);
        expect(await opens(by("ai", "org3"), "ai:org3")).toBe(5);
        expect(await opens(by("conversation", "s1"), "aiconv:org1:s1")).toBe(6);

        const resigned = (k: PersonalKey, ctx: KeyContext) => envelopeSignedBy({ ctx, version: 1, commitment: k.commitment!, signature: k.signature! }, now.publicSignKey).catch(() => false);
        expect(await resigned(by("memory", "org1"), `aimem:org1:${U}`)).toBe(true);
        expect(await resigned(by("ai", "org1"), "ai:org1")).toBe(true);
        expect(await resigned(by("conversation", "s1"), "aiconv:org1:s1")).toBe(true);
        // Enveloppe d'un autre : mémoire sautée, session IA rescellée sans signature neuve.
        expect(by("memory", "org2")).toEqual(before.find((k) => k.ref === "org2")!);
        expect(by("ai", "org3").signature).toBe(before.find((k) => k.ref === "org3")!.signature);
        expect(by("conversation", "perdue").encryptedKey.startsWith("pq1:")).toBe(false);
    });

    test("jamais vers une clé RSA", async () => {
        const server = fakeServer();
        const rsa = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
        const ownPublicKey = JSON.stringify(await crypto.subtle.exportKey("jwk", rsa.publicKey));
        await expect(resealPersonalKeys({ api: server.api, userId: U, ownPublicKey, fetchSealed: async () => sealedOf(server.state), verifySelf: async () => "none" })).rejects.toThrow("ML-KEM");
    });
});
