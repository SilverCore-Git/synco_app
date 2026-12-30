import { describe, expect, test } from "bun:test";
import { p256_oprf } from "@noble/curves/nist.js";
import { getLocalDevice } from "../deviceVault/localDevice";
import { prepareV4Account, rotateIdentity, unlockV4 } from "./session";
import { PinRecoveryFailure, disablePinRecovery, enablePinRecovery, keepPinRecovery, pinRecoveryStatus, recoverWithPin, type OprfActor, type PinRecoveryActors } from "./pinRecovery";
import { KeyguardLoginNeeded } from "./keyguardAuth";
import { U, device, errName, fakeServer, sealedOf, served, trustStore } from "./testkit";
import { actionProofMessage } from "../utils/e2eeV4";

const oprf = p256_oprf.oprf;
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const MAX = 10;

/** Acteur OPRF simulé, mêmes règles que synco_api et synco_keyguard. */
function fakeActor(envelopeStore?: { get(): string | null; set(v: string | null): void }) {
    const st = { key: null as Uint8Array | null, verifyHash: null as string | null, version: 1, failures: 0, pending: null as null | { id: string; key: Uint8Array }, seen: [] as string[], tokens: [] as string[] };
    const err = (status: number) => Object.assign(new Error(String(status)), { status });
    const actor: OprfActor & { commit(id: string, h: string, env?: string, proof?: string): Promise<void> } = {
        async status() { const enabled = !!st.key && (!envelopeStore || !!envelopeStore.get()); return { enabled, attemptsLeft: enabled ? MAX - st.failures : 0, locked: enabled && st.failures >= MAX, separateProof: enabled && st.version === 2 }; },
        async begin(blinded) { st.seen.push(blinded); const { secretKey } = oprf.generateKeyPair(); st.pending = { id: crypto.randomUUID(), key: secretKey }; return { setupId: st.pending.id, evaluated: toB64(oprf.blindEvaluate(secretKey, fromB64(blinded))) }; },
        async commit(id, h, env, _proof?: string) { if (st.pending?.id !== id) throw err(409); st.key = st.pending.key; st.verifyHash = h; st.version = 2; st.failures = 0; st.pending = null; if (envelopeStore && env) envelopeStore.set(env); },
        async evaluate(blinded) {
            st.seen.push(blinded);
            if (!st.key || (envelopeStore && !envelopeStore.get())) throw err(404);
            if (st.failures >= MAX) throw err(423);
            st.failures++;
            return { evaluated: toB64(oprf.blindEvaluate(st.key, fromB64(blinded))), attemptsLeft: MAX - st.failures, ...(envelopeStore ? { envelope: envelopeStore.get()! } : {}) };
        },
        async verify(token, next) { st.tokens.push(token); const h = toB64(new Uint8Array(await crypto.subtle.digest("SHA-256", fromB64(token)))); if (h !== st.verifyHash) throw err(422); if (next !== undefined) { if (st.version !== 1) throw err(409); st.verifyHash = next; st.version = 2; } st.failures = 0; },
        async disable(_proof?: string) { st.key = null; st.verifyHash = null; envelopeStore?.set(null); },
    };
    return { actor, st };
}

async function setup() {
    const server = fakeServer();
    const a = device(server.api);
    await (await prepareV4Account(a.dev, { ...a.opts, mode: "create" })).commit(false);
    const apiActor = fakeActor({ get: () => server.state.pinRecovery, set: (v) => { server.state.pinRecovery = v; } });
    const guardActor = fakeActor();
    const actors = { server: apiActor.actor, guard: guardActor.actor } as PinRecoveryActors;
    return { server, a, actors, apiActor, guardActor };
}

describe("récupération par PIN", () => {
    test("activation puis connexion d'un appareil neuf avec le PIN ; les acteurs ne voient jamais le PIN", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        expect((await pinRecoveryStatus(actors)).enabled).toBe(true);

        const b = device(server.api, "1111");
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
        expect(server.state.devices.size).toBe(2);
        await unlockV4(b.dev, sealedOf(server.state), served(server.state), b.ctx);

        const seen = JSON.stringify([...apiActor.st.seen, ...guardActor.st.seen, server.state.calls]);
        expect(seen).not.toContain("4821");
        // la réussite a remis les compteurs à zéro
        expect(apiActor.st.failures).toBe(0);
        expect(guardActor.st.failures).toBe(0);
    });

    test("épingle périmée sans chaîne signée : refusée (AK venue du service, pas d'un secret de l'utilisateur)", async () => {
        const { server, a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const b = device(server.api, "1111");
        const stale = trustStore();
        stale.pinned = { publicKey: '{"e":"AQAB","kty":"RSA","n":"ancienne"}', publicSignKey: '{"crv":"P-256","kty":"EC","x":"a","y":"b"}' };
        b.dev.trust = stale;
        expect(await errName(recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts))).toBe("IdentityMismatchError");
        expect(await getLocalDevice(b.dev.store, U)).toBeUndefined();
        expect(server.state.devices.size).toBe(1);
    });

    test("mauvais PIN : essais restants, puis blocage chez les acteurs ; rien n'est inscrit", async () => {
        const { server, a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const b = device(server.api, "1111");
        const first = await recoverWithPin(b.dev, actors, "0000", sealedOf(server.state), served(server.state), b.opts).catch(e => e);
        expect(first).toBeInstanceOf(PinRecoveryFailure);
        expect((first as PinRecoveryFailure).reason).toBe("wrong-pin");
        expect((first as PinRecoveryFailure).attemptsLeft).toBe(9);
        for (let i = 0; i < 9; i++) await recoverWithPin(b.dev, actors, "0000", sealedOf(server.state), served(server.state), b.opts).catch(() => {});
        const locked = await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts).catch(e => e);
        expect((locked as PinRecoveryFailure).reason).toBe("locked");
        expect(await getLocalDevice(b.dev.store, U)).toBeUndefined();
        expect(server.state.devices.size).toBe(1);
    });

    test("un seul acteur ne suffit pas : sans la sortie de l'autre, l'enveloppe ne s'ouvre pas", async () => {
        const { server, a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        // le keyguard a été réactivé ailleurs (clé neuve) : sa sortie change, l'enveloppe ne s'ouvre plus
        const rogue = fakeActor();
        const b = device(server.api, "1111");
        const e = await recoverWithPin(b.dev, { server: actors.server, guard: rogue.actor } as PinRecoveryActors, "4821", sealedOf(server.state), served(server.state), b.opts).catch(x => x);
        expect((e as PinRecoveryFailure).reason).toBe("disabled");
        await rogue.actor.commit((await rogue.actor.begin(toB64(oprf.blind(new Uint8Array([1])).blinded))).setupId, "x");
        const e2 = await recoverWithPin(b.dev, { server: actors.server, guard: rogue.actor } as PinRecoveryActors, "4821", sealedOf(server.state), served(server.state), b.opts).catch(x => x);
        expect((e2 as PinRecoveryFailure).reason).toBe("wrong-pin");
    });

    test("retrait d'appareil : avec le PIN la récupération suit la nouvelle AK ; sans, elle est désactivée", async () => {
        const { server, a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const b = device(server.api, "1111");
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
        const bId = (await getLocalDevice(b.dev.store, U))!.deviceId;

        // mauvais PIN : la rotation n'a pas lieu
        expect(await errName(rotateIdentity(a.dev, [bId], async () => sealedOf(server.state), a.ctx, keepPinRecovery(actors, U, "0000")))).toBe("PinRecoveryFailure");
        expect(server.state.devices.size).toBe(2);

        const kept = await rotateIdentity(a.dev, [bId], async () => sealedOf(server.state), a.ctx, keepPinRecovery(actors, U, "4821"));
        expect(kept.pinRecoveryDisabled).toBe(false);
        const c = device(server.api, "2222");
        await recoverWithPin(c.dev, actors, "4821", sealedOf(server.state), served(server.state), c.opts);

        const cId = (await getLocalDevice(c.dev.store, U))!.deviceId;
        const dropped = await rotateIdentity(a.dev, [cId], async () => sealedOf(server.state), a.ctx);
        expect(dropped.pinRecoveryDisabled).toBe(true);
        expect((await pinRecoveryStatus(actors)).enabled).toBe(false);
    });

    test("désactivation ; keyguard injoignable : signalé comme tel", async () => {
        const { a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        await disablePinRecovery(a.dev, actors, a.ctx);
        expect((await pinRecoveryStatus(actors)).enabled).toBe(false);
        const down = { ...actors, guard: { ...actors.guard, status: async () => { throw new Error("réseau"); } } } as PinRecoveryActors;
        expect((await pinRecoveryStatus(down)).guardReachable).toBe(false);
    });

    test("PIN mal formé refusé avant tout appel", async () => {
        const { a, actors, apiActor } = await setup();
        expect(await errName(enablePinRecovery(a.dev, actors, "12", a.ctx))).toBe("E2eeV4Error");
        expect(apiActor.st.seen.length).toBe(0);
    });
});

describe("preuve d'identité (V4A1)", () => {
    test("l'activation et la désactivation chez synco_api portent une preuve valide de l'identité", async () => {
        const { server, a, actors } = await setup();
        const proofs: Array<{ action: "pin-commit" | "pin-delete"; body: Record<string, unknown> }> = [];
        const commit = actors.server.commit;
        actors.server.commit = async (setupId, verifyHash, envelope, proof) => { proofs.push({ action: "pin-commit", body: { setupId, verifyHash, verifyVersion: 2, envelope, proof } }); return commit(setupId, verifyHash, envelope, proof); };
        const disable = actors.server.disable;
        actors.server.disable = async (proof) => { proofs.push({ action: "pin-delete", body: { proof } }); return disable(proof); };
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        await disablePinRecovery(a.dev, actors, a.ctx);
        const key = await crypto.subtle.importKey("jwk", JSON.parse(server.state.user!.publicSignKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        for (const p of proofs) {
            const msg = new TextEncoder().encode(await actionProofMessage(U, p.action, server.state.user!.encryptedPrivateKey, p.body));
            expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Uint8Array.from(atob(p.body.proof as string), c => c.charCodeAt(0)), msg)).toBe(true);
        }
        expect(proofs.map(p => p.action)).toEqual(["pin-commit", "pin-delete"]);
    });
});


/** Remet les acteurs dans l'état d'un compte activé avant la séparation : une seule empreinte, commune. */
async function legacyToken(pin: string, a: ReturnType<typeof fakeActor>, b: ReturnType<typeof fakeActor>) {
    const x = new TextEncoder().encode(`synco-e4-pinrec|${U}|${pin}`);
    const out = [a, b].map(({ st }) => { const { blind, blinded } = oprf.blind(x); return oprf.finalize(x, blind, oprf.blindEvaluate(st.key!, blinded)); });
    const ikm = await crypto.subtle.importKey("raw", new Uint8Array([...out[0]!, ...out[1]!]), "HKDF", false, ["deriveBits"]);
    const enc = new TextEncoder();
    const token = new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode(`synco-e4-pinrec|${U}`), info: enc.encode("synco-e4-pinrec-verify") }, ikm, 256));
    const hash = toB64(new Uint8Array(await crypto.subtle.digest("SHA-256", token)));
    for (const { st } of [a, b]) { st.verifyHash = hash; st.version = 1; }
    return toB64(token);
}

describe("jeton de réussite propre à chaque acteur", () => {
    const recover = async (server: Awaited<ReturnType<typeof setup>>["server"], actors: PinRecoveryActors, local: string) => {
        const b = device(server.api, local);
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
    };

    test("le jeton reçu par synco_api est refusé par le keyguard, et inversement", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        expect(apiActor.st.verifyHash).not.toBe(guardActor.st.verifyHash);
        await recover(server, actors, "1111");
        const [toApi, toGuard] = [apiActor.st.tokens, guardActor.st.tokens].map(t => [...t]);
        expect(toApi!.length).toBe(1);
        expect(toGuard!.length).toBe(1);
        expect(((await guardActor.actor.verify(toApi![0]!).catch(e => e)) as { status: number }).status).toBe(422);
        expect(((await apiActor.actor.verify(toGuard![0]!).catch(e => e)) as { status: number }).status).toBe(422);
    });

    test("compte existant : la récupération marche, puis l'ancien jeton commun ne vaut plus rien", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const old = await legacyToken("4821", apiActor, guardActor);
        const keys = [apiActor.st.key, guardActor.st.key, server.state.pinRecovery];
        expect((await pinRecoveryStatus(actors)).upgradeSuggested).toBe(true);

        await recover(server, actors, "1111");
        expect([apiActor.st.version, guardActor.st.version]).toEqual([2, 2]);
        expect([apiActor.st.failures, guardActor.st.failures]).toEqual([0, 0]);
        expect((await pinRecoveryStatus(actors)).upgradeSuggested).toBe(false);
        for (const { actor } of [apiActor, guardActor]) expect(((await actor.verify(old).catch(e => e)) as { status: number }).status).toBe(422);
        // ni les clés ni l'enveloppe n'ont bougé : une coupure en route ne peut rien casser
        expect([apiActor.st.key, guardActor.st.key, server.state.pinRecovery]).toEqual(keys);
        await recover(server, actors, "2222");
    });

    test("l'ancien jeton n'est jamais donné à synco_api tant que le keyguard l'accepte encore", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const old = await legacyToken("4821", apiActor, guardActor);
        const verify = guardActor.actor.verify;
        guardActor.actor.verify = async () => { throw new Error("réseau"); };
        await recover(server, actors, "1111");                      // la récupération elle-même réussit
        expect(apiActor.st.tokens).not.toContain(old);
        expect(apiActor.st.version).toBe(1);
        guardActor.actor.verify = verify;
        await recover(server, actors, "2222");                      // conversion à la saisie suivante
        expect([apiActor.st.version, guardActor.st.version]).toEqual([2, 2]);
    });

    test("synco_api qui prétend ne pas connaître son jeton n'obtient rien d'utilisable au keyguard", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const given: string[] = [];
        apiActor.actor.verify = async (token) => { given.push(token); throw Object.assign(new Error("422"), { status: 422 }); };
        await recover(server, actors, "1111");
        expect(given.length).toBeGreaterThan(0);
        for (const t of given) expect(((await guardActor.actor.verify(t).catch(e => e)) as { status: number }).status).toBe(422);
    });
});

describe("empreinte du keyguard remplacée par un tiers", () => {
    test("la récupération marche, et l'app propose de réactiver ; la réactivation remet tout d'aplomb", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const old = await legacyToken("4821", apiActor, guardActor);
        // détenteur de l'ancien jeton : il pose sa propre empreinte avant l'app
        await guardActor.actor.verify(old, toB64(new Uint8Array(32)));
        const b = device(server.api, "1111");
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
        expect(apiActor.st.tokens).not.toContain(old);
        apiActor.st.version = 2;                                    // synco_api complice : elle dit que tout est à jour
        expect(await pinRecoveryStatus(actors)).toMatchObject({ enabled: true, upgradeSuggested: true });
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        expect((await pinRecoveryStatus(actors)).upgradeSuggested).toBe(false);
    });

    test("keyguard qui croit l'empreinte déjà remplacée : réactivation proposée", async () => {
        const { server, a, actors, apiActor, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        await legacyToken("4821", apiActor, guardActor);
        apiActor.st.version = guardActor.st.version = 2;
        const b = device(server.api, "1111");
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
        expect((await pinRecoveryStatus(actors)).upgradeSuggested).toBe(true);
    });

    test("panne du keyguard : ce n'est pas un refus, rien n'est signalé", async () => {
        const { server, a, actors, guardActor } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        guardActor.actor.verify = async () => { throw new Error("réseau"); };
        const b = device(server.api, "1111");
        await recoverWithPin(b.dev, actors, "4821", sealedOf(server.state), served(server.state), b.opts);
        expect((await pinRecoveryStatus(actors)).upgradeSuggested).toBe(false);
    });
});

describe("accès au keyguard en attente", () => {
    test("état connu par synco_api seul : proposé, sans être annoncé injoignable", async () => {
        const { a, actors } = await setup();
        await enablePinRecovery(a.dev, actors, "4821", a.ctx);
        const waiting = { ...actors, guard: { ...actors.guard, status: async () => { throw new KeyguardLoginNeeded(); } } } as PinRecoveryActors;
        expect(await pinRecoveryStatus(waiting)).toMatchObject({ enabled: true, guardReachable: true, guardPending: true });
    });
});
