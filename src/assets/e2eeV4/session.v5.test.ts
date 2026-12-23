import { beforeEach, describe, expect, test } from "bun:test";
import { getLocalDevice } from "../deviceVault/localDevice";
import { identityPairGeneration } from "../utils/identitySig";
import { installFakeKemWorker } from "../utils/kemKeyTestkit";
import * as kemKey from "../utils/kemKey";
import { sealTo } from "../utils/pqKem";
import {
    IdentityMismatchError, answerLink, linkQrPayload, parseLinkQr, prepareV4Account, recoverWithKey, regenerateRecoveryKey,
    removeDevices, rotateIdentity, startLink, unlockV4,
} from "./session";
import { U, device, errName, fakeServer, sealedOf, served } from "./testkit";

/** E2EE v5 côté session (P2) : identité ML-KEM-1024 + ML-DSA-87 dans le Worker (ici, le faux Worker en processus). */

beforeEach(() => { installFakeKemWorker(); });

async function createV5Account(withRecovery = true) {
    const server = fakeServer();
    server.state.v5Enabled = true;
    const a = device(server.api);
    const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
    await prepared.commit(withRecovery);
    return { server, a, prepared };
}

/** Le Worker détient-il la graine ML-KEM de l'identité ? (scellé pq1 vers elle, puis ouverture). */
async function workerOpensFor(kemPublicKey: string) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const sealed = await sealTo(kemPublicKey, raw, `file:${U}:t`, 0);
    try {
        return Buffer.from(await kemKey.open(sealed, `file:${U}:t`, 0)).equals(Buffer.from(raw));
    } catch {
        return false;
    }
}

async function linkV5(server: ReturnType<typeof fakeServer>, from: ReturnType<typeof device>, pin = "1111") {
    const b = device(server.api, pin);
    const started = await startLink(b.dev, "Nouveau", "web", served(server.state));
    expect(started.qrPayload.startsWith("synco-link:2:")).toBe(true);
    expect(started.codeText.replace(/-/g, "")).toHaveLength(56);
    const fromQr = (await parseLinkQr(started.qrPayload))!;
    expect(fromQr.linkSecret).toHaveLength(32);
    const pending = (await server.api.pendingLinks()).find(p => p.id === fromQr.requestId)!;
    expect(JSON.parse(pending.publicKey).kty).toBe("AKP");
    const { sas } = await answerLink(from.dev, pending, fromQr.linkSecret, from.ctx);
    const opened = (await started.poll())!;
    expect(opened.sas).toBe(sas);
    const keys = await opened.confirm(sealedOf(server.state), served(server.state), b.opts);
    return { b, keys };
}

describe("compte v5 : création", () => {
    test("v5 ouverte : identité ML-KEM + ML-DSA-87, appareil ML-KEM, clé de messages publiée ; rien de secret envoyé", async () => {
        const { server, a, prepared } = await createV5Account();
        const user = server.state.user!;
        expect(identityPairGeneration(user.publicKey, user.publicSignKey)).toBe("v5");
        expect(prepared.keys.generation).toBe("v5");
        expect(prepared.keys.privateKey).toBeNull();
        expect(prepared.keys.kemPublicKey).toBe(prepared.identity.publicKey);
        const [d] = [...server.state.devices.values()];
        expect(JSON.parse(d!.publicKey).kty).toBe("AKP");
        expect(d!.envelope.startsWith("pq1:")).toBe(true);
        expect(server.state.messageKeys).toHaveLength(1);
        expect(prepared.keys.messageKeyId).toBe(server.state.messageKeys[0]!.mkid);
        const record = await getLocalDevice(a.dev.store, U);
        expect(record?.messageKey?.published).toBe(true);
        expect(record?.messageKey?.mkid).toBe(prepared.keys.messageKeyId!);
        const sent = JSON.stringify(server.state.calls);
        expect(sent).not.toContain("4821");
        expect(sent).not.toContain(prepared.recoveryKeyText.replace(/-/g, ""));
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(true);
    });

    test("v5 fermée : identité v4 comme avant", async () => {
        const server = fakeServer();
        const a = device(server.api);
        const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
        await prepared.commit(true);
        expect(prepared.keys.generation).toBe("v4");
        expect(identityPairGeneration(server.state.user!.publicKey, server.state.user!.publicSignKey)).toBe("v4");
    });

    test("réinitialisation d'un compte v4 une fois la v5 ouverte : nouvelle identité v5 (D6, D36)", async () => {
        const server = fakeServer();
        const a = device(server.api);
        await (await prepareV4Account(a.dev, { ...a.opts, mode: "create" })).commit(false);
        server.state.v5Enabled = true;
        const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "reset" });
        await prepared.commit(false);
        expect(identityPairGeneration(server.state.user!.publicKey, server.state.user!.publicSignKey)).toBe("v5");
        expect((a.dev.trust as { pinned?: { publicSignKey: string } }).pinned?.publicSignKey).toBe(prepared.identity.publicSignKey);
    });

    test("échec de l'envoi : appareil oublié, Worker vidé", async () => {
        const server = fakeServer();
        server.state.v5Enabled = true;
        const a = device(server.api);
        const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
        server.api.init = async () => { throw new Error("réseau"); };
        expect(await errName(prepared.commit(true))).toBe("Error");
        expect(await getLocalDevice(a.dev.store, U)).toBeUndefined();
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(false);
    });
});

describe("compte v5 : déverrouillage", () => {
    test("après verrouillage : identité rechargée dans le Worker, même clé de messages", async () => {
        const { server, a, prepared } = await createV5Account();
        await kemKey.wipe();
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(false);
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(keys.generation).toBe("v5");
        expect(keys.kemPublicKey).toBe(prepared.identity.publicKey);
        expect(keys.messageKeyId).toBe(prepared.keys.messageKeyId!);
        expect(server.state.messageKeys).toHaveLength(1);
        expect(await workerOpensFor(keys.kemPublicKey!)).toBe(true);
    });

    test("clé publique servie différente de la graine : refusé, Worker vidé", async () => {
        const { server, a, prepared } = await createV5Account();
        const other = await createV5Account();
        await kemKey.wipe();
        const forged = { ...served(server.state), publicKey: other.server.state.user!.publicKey };
        const err = await unlockV4(a.dev, sealedOf(server.state), forged, a.ctx).catch(e => e);
        expect(err).toBeInstanceOf(IdentityMismatchError);
        expect((err as IdentityMismatchError).kind).toBe("served");
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(false);
    });

    test("graine de la clé de messages illisible : nouvelle clé tirée et publiée (D33)", async () => {
        const { server, a, prepared } = await createV5Account();
        const record = (await getLocalDevice(a.dev.store, U))!;
        await a.dev.store.set(`e4-device:${U}`, { ...record, messageKey: { ...record.messageKey!, sealed: { ...record.messageKey!.sealed, iv: "AAAAAAAAAAAAAAAA" } } });
        await kemKey.wipe();
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(keys.messageKeyId).not.toBe(prepared.keys.messageKeyId!);
        expect(server.state.messageKeys).toHaveLength(2);
        expect(server.state.messageKeys[0]!.revokedAt).toBeTruthy();
        expect((await getLocalDevice(a.dev.store, U))?.messageKey?.mkid).toBe(keys.messageKeyId!);
    });

    test("publication échouée à la création : reprise au déverrouillage", async () => {
        const server = fakeServer();
        server.state.v5Enabled = true;
        const a = device(server.api);
        const publish = server.api.publishMessageKey;
        server.api.publishMessageKey = async () => { throw new Error("réseau"); };
        const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
        await prepared.commit(true);
        expect(prepared.keys.messageKeyId).toBeNull();
        expect((await getLocalDevice(a.dev.store, U))?.messageKey?.published).toBe(false);
        server.api.publishMessageKey = publish;
        await kemKey.wipe();
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(keys.messageKeyId).toBe(server.state.messageKeys[0]!.mkid);
        expect((await getLocalDevice(a.dev.store, U))?.messageKey?.published).toBe(true);
    });
});

describe("compte v5 : liaison (D34)", () => {
    test("QR synco-link:2, secret de 256 bits, pq1 sans clé du répondant ; l'appareil lié a sa propre clé de messages", async () => {
        const { server, a } = await createV5Account();
        const { b, keys } = await linkV5(server, a);
        expect(keys.generation).toBe("v5");
        expect(server.state.devices.size).toBe(2);
        expect(server.state.messageKeys).toHaveLength(2);
        expect(new Set(server.state.messageKeys.map(k => k.deviceId)).size).toBe(2);
        const answer = server.state.calls.find(c => c.route === "addDevice")!.body as { device: { publicKey: string } };
        expect(JSON.parse(answer.device.publicKey).kty).toBe("AKP");
        await kemKey.wipe();
        const again = await unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx);
        expect(again.messageKeyId).toBe(keys.messageKeyId!);
    });

    test("QR v2 avec un secret de 128 bits, ou v1 avec 256 bits : refusé", async () => {
        const id = crypto.randomUUID();
        const v1 = await linkQrPayload(id, crypto.getRandomValues(new Uint8Array(16)));
        const v2 = await linkQrPayload(id, crypto.getRandomValues(new Uint8Array(32)));
        expect(v1.startsWith("synco-link:1:")).toBe(true);
        expect(await parseLinkQr(v2.replace("synco-link:2:", "synco-link:1:"))).toBeNull();
        expect(await parseLinkQr(v1.replace("synco-link:1:", "synco-link:2:"))).toBeNull();
        expect((await parseLinkQr(v2))?.linkSecret).toHaveLength(32);
    });
});

describe("compte v5 : preuves, récupération, rotation d'AK", () => {
    test("régénération de la clé de récupération (preuve ML-DSA-87), puis connexion d'un appareil neuf avec elle", async () => {
        const { server, a } = await createV5Account();
        const text = await regenerateRecoveryKey(a.dev, a.ctx);
        const c = device(server.api, "2222");
        const keys = await recoverWithKey(c.dev, text, sealedOf(server.state), served(server.state), c.opts);
        expect(keys.generation).toBe("v5");
        expect(server.state.devices.size).toBe(2);
    });

    test("retrait d'un appareil : l'appareil restant se rouvre, sa clé de messages est rescellée (même mkid)", async () => {
        const { server, a, prepared } = await createV5Account();
        const { b } = await linkV5(server, a);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        const result = await removeDevices(a.dev, [bId], a.dev.fetchSealed, a.ctx);
        expect(result.removed).toEqual([bId]);
        expect(result.recoveryKeyText).toBeTruthy();
        expect(server.state.devices.size).toBe(1);
        await kemKey.wipe();
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(keys.messageKeyId).toBe(prepared.keys.messageKeyId!);
        expect(server.state.messageKeys.filter(k => k.deviceId !== bId)).toHaveLength(1);
        expect(await errName(unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx))).toBe("DeviceRevokedError");
    });

    test("rotation d'identité d'un compte v5 : refusée jusqu'à la P4 (D32), rien n'est envoyé", async () => {
        const { server, a } = await createV5Account();
        expect(await errName(rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx))).toBe("E2eeV4Error");
        expect(server.state.calls.some(c => c.route === "rotateIdentity")).toBe(false);
    });
});
