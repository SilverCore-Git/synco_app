import { beforeEach, describe, expect, test } from "bun:test";
import { getLocalDevice, switchVault } from "../deviceVault/localDevice";
import { PinVault } from "../deviceVault/pinVault";
import { identityPairGeneration } from "../utils/identitySig";
import { installFakeKemWorker } from "../utils/kemKeyTestkit";
import * as kemKey from "../utils/kemKey";
import { provenPredecessorKeys } from "../utils/e2eeV4";
import { workerIdentitySigner } from "../utils/identitySigner";
import { sealTo } from "../utils/pqKem";
import {
    IdentityMismatchError, V4ApiError, acknowledgeFormerKeys, answerLink, checkDevices, linkQrPayload, parseLinkQr, prepareV4Account, recoverWithKey, regenerateRecoveryKey,
    rotateIdentity, startLink, unlockV4,
} from "./session";
import { U, device, errName, fakeServer, memory, sealedOf, served } from "./testkit";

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

async function linkV5(server: ReturnType<typeof fakeServer>, from: ReturnType<typeof device>, pin = "1111", trust?: ReturnType<typeof device>["dev"]["trust"]) {
    const b = device(server.api, pin);
    if (trust) b.dev.trust = trust;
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

    test("identité réinitialisée sans transition : un navigateur qui connaissait l'ancienne se reconnecte par QR ou clé de récupération", async () => {
        const { server, a } = await createV5Account();
        const [{ b }, { b: b2 }] = [await linkV5(server, a), await linkV5(server, a, "2222")];
        const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "reset" });
        await prepared.commit(true);
        const pinned = (d: typeof b) => (d.dev.trust as { pinned?: { publicKey: string } }).pinned?.publicKey;
        expect(pinned(b)).not.toBe(server.state.user!.publicKey);
        await linkV5(server, a, "5555", b.dev.trust);
        expect(pinned(b)).toBe(server.state.user!.publicKey);
        const c = device(server.api, "6666");
        c.dev.trust = b2.dev.trust;
        expect((await recoverWithKey(c.dev, prepared.recoveryKeyText, sealedOf(server.state), served(server.state), c.opts)).generation).toBe("v5");
        expect(pinned(b2)).toBe(server.state.user!.publicKey);
    });

    test("retrait d'un appareil : l'appareil restant se rouvre, avec une identité et une clé de messages neuves", async () => {
        const { server, a, prepared } = await createV5Account();
        const { b } = await linkV5(server, a);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        const result = await rotateIdentity(a.dev, [bId], a.dev.fetchSealed, a.ctx);
        expect(result.removed).toEqual([bId]);
        expect(result.recoveryKeyText).toBeTruthy();
        expect(server.state.devices.size).toBe(1);
        await kemKey.wipe();
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(server.state.user!.publicKey).not.toBe(prepared.identity.publicKey);
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(true); // l'historique se lit toujours
        expect(keys.messageKeyId).not.toBe(prepared.keys.messageKeyId!);
        expect(server.state.messageKeys.filter(k => k.deviceId !== bId && !k.revokedAt).map(k => k.mkid)).toEqual([keys.messageKeyId!]);
        expect(await errName(unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx))).toBe("DeviceRevokedError");
    });

    test("rotation d'identité v5 → v5 (D32) : clés neuves, anciens scellés lisibles, autre appareil suivi, clés de messages renouvelées", async () => {
        const { server, a, prepared } = await createV5Account();
        const { b } = await linkV5(server, a);
        const oldKem = prepared.identity.publicKey;
        const result = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(result.removed).toEqual([]);
        expect(result.keys?.generation).toBe("v5");
        expect(server.state.user!.publicKey).not.toBe(oldKem);
        expect(await workerOpensFor(server.state.user!.publicKey)).toBe(true);
        expect(await workerOpensFor(oldKem)).toBe(true);
        for (const [dev, c] of [[a, a.ctx], [b, b.ctx]] as const) {
            await kemKey.wipe();
            const keys = await unlockV4(dev.dev, sealedOf(server.state), served(server.state), c);
            expect(await workerOpensFor(oldKem)).toBe(true);
            expect(keys.messageKeyId).not.toBeNull();
            expect(server.state.messageKeys.find(k => k.mkid === keys.messageKeyId)?.revokedAt).toBeFalsy();
        }
        // Deux rotations de suite : la première clé reste lisible.
        await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(await workerOpensFor(oldKem)).toBe(true);
        expect(server.state.transitions).toHaveLength(2);
    });

    test("reprise après un 409 (v5 → v5) : nouvelle identité tirée à chaque essai, la dernière fait foi", async () => {
        const { server, a, prepared } = await createV5Account();
        const real = server.api.rotateIdentity;
        const offered: string[] = [];
        server.api.rotateIdentity = async (body) => { offered.push(body.transition.publicKey); if (offered.length === 1) throw new V4ApiError(409, "liste"); return real(body); };
        const r = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(offered[0]).not.toBe(offered[1]);
        expect([server.state.user!.publicKey, r.keys!.kemPublicKey!]).toEqual([offered[1]!, offered[1]!]);
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(true);
        await kemKey.wipe();
        expect((await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx)).generation).toBe("v5");
    });

    test("rotation v5 → v5 refusée par le serveur : l'identité actuelle reste en service", async () => {
        const { server, a, prepared } = await createV5Account();
        server.api.rotateIdentity = async () => { throw new V4ApiError(500, "panne"); };
        expect(await errName(rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx))).toBe("V4ApiError");
        expect(await workerOpensFor(prepared.identity.publicKey)).toBe(true);
        await kemKey.wipe();
        expect((await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx)).messageKeyId).toBe(prepared.keys.messageKeyId!);
    });
});

/** Compte v4 (v5 fermée à la création), puis migration ouverte. */
async function v4Account() {
    const server = fakeServer();
    const a = device(server.api);
    const prepared = await prepareV4Account(a.dev, { ...a.opts, mode: "create" });
    await prepared.commit(true);
    return { server, a, prepared, recoveryKey: prepared.recoveryKeyText };
}
const openMigration = (server: ReturnType<typeof fakeServer>) => { server.state.v5Enabled = true; server.state.migrationOpen = true; };

/** Deuxième appareil v4 relié par la clé de récupération. */
async function secondV4(server: ReturnType<typeof fakeServer>, key: string, pin = "3333") {
    const b = device(server.api, pin);
    await recoverWithKey(b.dev, key, sealedOf(server.state), served(server.state), b.opts);
    return b;
}

describe("migration v4 → v5 (P4, D45, D46)", () => {
    test("les appareils préparés restent connectés, l'ancienne clé RSA reste lisible, plus rien de RSA côté identité", async () => {
        const { server, a, recoveryKey } = await v4Account();
        const b = await secondV4(server, recoveryKey);
        const oldPublic = await crypto.subtle.importKey("jwk", JSON.parse(server.state.user!.publicKey), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
        const old = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, oldPublic, new Uint8Array([1, 2, 3]));
        openMigration(server);

        const result = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(result.removed).toEqual([]);
        expect(result.recoveryKeyText).toBeTruthy();
        expect(identityPairGeneration(server.state.user!.publicKey, server.state.user!.publicSignKey)).toBe("v5");
        expect(result.keys).toMatchObject({ generation: "v5", privateKey: null, privateSignKey: null });
        expect(result.keys!.messageKeyId).toBe(server.state.messageKeys[0]!.mkid);
        expect([...server.state.devices.values()].every(d => JSON.parse(d.publicKey).kty === "AKP" && d.envelope.startsWith("pq1:"))).toBe(true);

        for (const d of [a, b]) {
            await kemKey.wipe();
            const keys = await unlockV4(d.dev, sealedOf(server.state), served(server.state), d.ctx);
            expect(keys.generation).toBe("v5");
            expect(keys.messageKeyId).not.toBeNull();
            expect(keys.archivedKeys).toHaveLength(1);
            expect(new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, keys.archivedKeys[0]!, old))).toEqual(new Uint8Array([1, 2, 3]));
            const record = (await getLocalDevice(d.dev.store, U))!;
            expect(record.prepared).toBeUndefined();
            expect(record.publicKey.kty).toBe("AKP");
        }
        // Et la rotation suivante (v5 → v5) garde les deux générations d'archives.
        const again = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(again.keys!.archivedKeys).toHaveLength(1);
        // L'ancienne clé de récupération ne vaut plus, la nouvelle oui.
        const c = device(server.api, "5555");
        expect(await errName(recoverWithKey(c.dev, recoveryKey, sealedOf(server.state), served(server.state), c.opts))).not.toBe("ok");
        expect((await recoverWithKey(c.dev, again.recoveryKeyText!, sealedOf(server.state), served(server.state), c.opts)).generation).toBe("v5");
    });

    test("un appareil sans clé préparée est annoncé (ready faux) puis retiré", async () => {
        const { server, a, recoveryKey } = await v4Account();
        const b = await secondV4(server, recoveryKey);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        server.state.devices.get(bId)!.prepared = null;
        openMigration(server);
        expect((await checkDevices(a.dev)).find(d => d.id === bId)).toMatchObject({ certified: true, ready: false });
        const result = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(result.removed).toEqual([bId]);
        expect(await errName(unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx))).toBe("DeviceRevokedError");
    });

    test("clé préparée substituée par le serveur : jamais utilisée", async () => {
        const { server, a, recoveryKey } = await v4Account();
        const b = await secondV4(server, recoveryKey);
        const other = await v4Account();
        await unlockV4(other.a.dev, sealedOf(other.server.state), served(other.server.state), other.a.ctx);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        const foreign = [...other.server.state.devices.values()][0]!.prepared!;
        server.state.devices.get(bId)!.prepared = { ...server.state.devices.get(bId)!.prepared!, publicKey: foreign.publicKey };
        openMigration(server);
        expect((await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx)).removed).toEqual([bId]);
    });

    test("migration fermée : rotation v4 comme avant ; la clé préparée est certifiée à nouveau par la nouvelle identité", async () => {
        const { server, a } = await v4Account();
        await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        const first = [...server.state.devices.values()][0]!.prepared!;
        expect((await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx)).keys?.generation).toBe("v4");
        await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        const second = [...server.state.devices.values()][0]!.prepared!;
        expect(second.publicKey).toBe(first.publicKey);
        expect(second.certificate).not.toBe(first.certificate);
        expect((await checkDevices(a.dev))[0]!.ready).toBe(true);
    });

    test("échec du serveur : le compte reste v4 et utilisable, le Worker est vide", async () => {
        const { server, a } = await v4Account();
        openMigration(server);
        const rotate = server.api.rotateIdentity;
        server.api.rotateIdentity = async () => { throw new V4ApiError(500, "panne"); };
        expect(await errName(rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx))).toBe("V4ApiError");
        expect((await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx)).generation).toBe("v4");
        server.api.rotateIdentity = rotate;
        expect((await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx)).keys?.generation).toBe("v5");
    });

    test("réponse perdue après acceptation : le déverrouillage suivant reprend en v5 sur le même appareil", async () => {
        const { server, a } = await v4Account();
        openMigration(server);
        const rotate = server.api.rotateIdentity;
        server.api.rotateIdentity = async (body) => { await rotate(body); throw new Error("réseau"); };
        expect(await errName(rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx))).toBe("Error");
        const keys = await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx);
        expect(keys.generation).toBe("v5");
        expect(keys.archivedKeys).toHaveLength(1);
    });

    test("changement de coffre : la clé préparée suit", async () => {
        const { server, a } = await v4Account();
        const to = new PinVault(memory(), 1000);
        Object.defineProperty(to, "capabilities", { value: { ...a.vault.capabilities, kind: "os-keyring" } });
        await switchVault({ userId: U, store: a.dev.store, from: a.vault, to, fromCtx: a.ctx, toCtx: { pin: "9999" } });
        openMigration(server);
        expect((await rotateIdentity({ ...a.dev, vaultFor: () => to }, [], a.dev.fetchSealed, { pin: "9999" })).keys?.generation).toBe("v5");
        expect((await unlockV4({ ...a.dev, vaultFor: () => to }, sealedOf(server.state), served(server.state), { pin: "9999" })).generation).toBe("v5");
    });
});

describe("appareil retiré, remis en service par le serveur", () => {
    test("avant la migration : il ne reçoit pas l'identité v5 ; l'appareil gardé, si", async () => {
        const { server, a, recoveryKey } = await v4Account();
        const b = await secondV4(server, recoveryKey);
        const c = await secondV4(server, recoveryKey, "4444");
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        const row = structuredClone(server.state.devices.get(bId)!);
        expect((await rotateIdentity(a.dev, [bId], a.dev.fetchSealed, a.ctx)).removed).toEqual([bId]);
        for (const d of [a, c]) await unlockV4(d.dev, sealedOf(server.state), served(server.state), d.ctx); // clé préparée recertifiée
        server.state.devices.set(bId, row);
        openMigration(server);
        const r = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx, undefined, { requirePq: true });
        expect([r.removed, r.keys?.generation]).toEqual([[bId], "v5"]);
        await kemKey.wipe();
        expect(await errName(unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx))).not.toBe("ok");
        await kemKey.wipe();
        expect((await unlockV4(c.dev, sealedOf(server.state), served(server.state), c.ctx)).generation).toBe("v5");
    });

    test("compte v5 : même règle", async () => {
        const { server, a } = await createV5Account();
        const { b } = await linkV5(server, a);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;
        const row = structuredClone(server.state.devices.get(bId)!);
        await rotateIdentity(a.dev, [bId], a.dev.fetchSealed, a.ctx);
        server.state.devices.set(bId, row);
        expect((await checkDevices(a.dev)).find(d => d.id === bId)?.certified).toBe(false);
        expect((await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx)).removed).toEqual([bId]);
    });

    test("compte v4, migration ouverte : retirer CET appareil laisse les autres en v5 ; aucun autre prêt : refusé, rien ne change", async () => {
        const { server, a, recoveryKey } = await v4Account();
        const b = await secondV4(server, recoveryKey);
        const [aId, bId] = await Promise.all([a, b].map(async d => (await getLocalDevice(d.dev.store, U))!.deviceId)) as [string, string];
        openMigration(server);
        const prepared = server.state.devices.get(bId)!.prepared;
        server.state.devices.get(bId)!.prepared = null;
        const e = await rotateIdentity(a.dev, [aId], a.dev.fetchSealed, a.ctx).catch(x => x);
        expect(e.message).toContain("No other device");
        expect(server.state.devices.size).toBe(2);
        server.state.devices.get(bId)!.prepared = prepared;
        expect((await rotateIdentity(a.dev, [aId], a.dev.fetchSealed, a.ctx)).removedThisDevice).toBe(true);
        expect((await unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx)).generation).toBe("v5");
    });
});

describe("migration demandée, v5 non obtenue", () => {
    test("statut en erreur, ou fermé entre-temps : refus clair, compte et appareil inchangés ; la migration reste possible ensuite", async () => {
        const { server, a } = await v4Account();
        openMigration(server);
        const before = structuredClone({ user: server.state.user, devices: [...server.state.devices], recovery: server.state.recovery, transitions: server.state.transitions });
        const calls = server.state.calls.length;
        const real = server.api.migration;
        for (const migration of [async () => { throw new V4ApiError(503, "panne"); }, async () => ({ ...(await real()), open: false })] as (typeof real)[]) {
            server.api.migration = migration;
            const e = await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx, undefined, { requirePq: true }).catch(x => x);
            expect(e.message).toBe("Migration is not open");
        }
        expect({ user: server.state.user, devices: [...server.state.devices], recovery: server.state.recovery, transitions: server.state.transitions }).toEqual(before);
        expect(server.state.calls.slice(calls).filter(c => c.route.startsWith("rotate"))).toEqual([]);
        server.api.migration = real;
        expect((await unlockV4(a.dev, sealedOf(server.state), served(server.state), a.ctx)).generation).toBe("v4");
        expect((await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx, undefined, { requirePq: true })).keys?.generation).toBe("v5");
    });
});

describe("anciennes clés reconnues par une identité v5", () => {
    const proven = (server: ReturnType<typeof fakeServer>) => provenPredecessorKeys(U, [server.state.user!.publicSignKey], server.state.transitions);

    test("migration puis renouvellement : la clé ECDSA et la première clé ML-DSA-87 sont prouvées pour un appareil neuf", async () => {
        const { server, a } = await v4Account();
        const v4Key = server.state.user!.publicSignKey;
        openMigration(server);
        await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(await proven(server)).toEqual([v4Key]);
        const firstV5 = server.state.user!.publicSignKey;
        await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        expect(await proven(server)).toEqual([v4Key, firstV5]);
        // Liste retirée, ou déplacée sur la transition d'une autre clé : plus aucune preuve.
        const [t0, t1] = server.state.transitions as [any, any];
        expect(await provenPredecessorKeys(U, [t1.newPublicSignKey], [t0, { ...t1, predecessors: null, predecessorsSignature: null }])).toEqual([]);
        expect(await provenPredecessorKeys(U, [t1.newPublicSignKey], [t0, { ...t1, predecessors: t0.predecessors, predecessorsSignature: t0.predecessorsSignature }])).toEqual([]);
    });

    test("migration faite par une ancienne app : reconnue ensuite avec la clé du Worker, une seule fois", async () => {
        const { server, a } = await v4Account();
        const v4Key = server.state.user!.publicSignKey;
        openMigration(server);
        await rotateIdentity(a.dev, [], a.dev.fetchSealed, a.ctx);
        const row = server.state.transitions[0]!;
        delete row.predecessors; delete row.predecessorsSignature;
        expect(await proven(server)).toEqual([]);
        expect(await acknowledgeFormerKeys(a.dev, workerIdentitySigner)).toBe(true);
        expect(await proven(server)).toEqual([v4Key]);
        expect(await acknowledgeFormerKeys(a.dev, workerIdentitySigner)).toBe(false);
    });
});
