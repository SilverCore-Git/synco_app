import { describe, expect, test } from "bun:test";
import { CallKeyAgreement, isCallKeyMessage, type CallKeyResult } from "./callKeyAgreement";
import { flip, runPair, sdpOf, type Msg } from "./kx2Testkit";

const A = sdpOf("AA:01"), B = sdpOf("BB:02");
const agreement = (side: "a" | "b", send: (m: any) => void, callId = "bob-123") => new CallKeyAgreement(side === "a"
    ? { role: "caller", callId, localId: "alice", remoteId: "bob", sdp: () => ({ local: A, remote: B }), send }
    : { role: "callee", callId, localId: "bob", remoteId: "alice", sdp: () => ({ local: B, remote: A }), send });

const talk = async (from: CryptoKey, to: CryptoKey) => {
    const iv = new Uint8Array(12);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, from, new Uint8Array([7]));
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, to, ct))[0];
};

/** L'app d'avant P5 : REQUEST à l'ouverture, RESPONSE à celle de l'autre, types inconnus ignorés. */
class OldApp {
    private pair = crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as Promise<CryptoKeyPair>;
    constructor(private callId: string, private send: (m: any) => void) {}
    private async jwk() { return JSON.stringify(await crypto.subtle.exportKey("jwk", (await this.pair).publicKey)); }
    async start() { this.send({ type: "KEY_EXCHANGE_REQUEST", publicKeyJWK: await this.jwk() }); }
    async handle(m: Msg): Promise<CallKeyResult | null> {
        if (m.type !== "KEY_EXCHANGE_REQUEST" && m.type !== "KEY_EXCHANGE_RESPONSE") return null;
        const enc = new TextEncoder();
        const peer = await crypto.subtle.importKey("jwk", JSON.parse(m.publicKeyJWK), { name: "ECDH", namedCurve: "P-256" }, true, []);
        const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, (await this.pair).privateKey, 256);
        const hkdf = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
        const salt = await crypto.subtle.digest("SHA-256", enc.encode(this.callId));
        const key = await crypto.subtle.deriveKey(
            { name: "HKDF", hash: "SHA-256", info: enc.encode("SilverTeams-Call-E2EE-Key"), salt }, hkdf,
            { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
        if (m.type === "KEY_EXCHANGE_REQUEST") this.send({ type: "KEY_EXCHANGE_RESPONSE", publicKeyJWK: await this.jwk() });
        return { key, sas: "", legacy: true };
    }
}

describe("clé d'appel entre deux apps à jour", () => {
    for (const order of [["a", "b"], ["b", "a"]] as ("a" | "b")[][]) {
        test(`même clé et même code, canal ouvert dans l'ordre ${order.join(" puis ")}`, async () => {
            const { a, b, errors, seen } = await runPair(agreement, { order });
            expect(errors).toEqual([]);
            expect(seen.map(m => m.type)).toEqual(["KX2_OFFER", "KX2_ANSWER", "KX2_FINISH"]);
            expect(seen.every(m => isCallKeyMessage(m.type))).toBe(true);
            expect([a!.legacy, b!.legacy]).toEqual([false, false]);
            expect(a!.sas).toBe(b!.sas);
            expect(await talk(a!.key, b!.key)).toBe(7);
        });
    }

    test("messages en double : ignorés, sans changer la clé", async () => {
        const { a, b, errors } = await runPair(agreement, { tamper: m => [m, m] });
        expect(errors).toEqual([]);
        expect(await talk(a!.key, b!.key)).toBe(7);
    });

    test("mauvais callId ou chiffré modifié : aucune clé", async () => {
        const wrong = await runPair((s, send) => agreement(s, send, s === "a" ? "bob-123" : "bob-999"));
        expect([wrong.a, wrong.b]).toEqual([null, null]);
        expect(wrong.errors).toHaveLength(1);
        const altered = await runPair(agreement, { tamper: m => [m.ciphertext ? { ...m, ciphertext: flip(m.ciphertext) } : m] });
        expect([altered.a, altered.b]).toEqual([null, null]);
    });

    test("arrêt en cours d'échange : plus rien n'est traité", async () => {
        const sent: Msg[] = [];
        const caller = agreement("a", m => sent.push(m));
        await caller.start();
        caller.dispose();
        expect(await caller.handle({ type: "KX2_ANSWER" })).toBeNull();
        expect(sent).toHaveLength(1);
    });
});

describe("app ancienne en face (D55)", () => {
    for (const old of ["a", "b"] as const) {
        test(`app ancienne ${old === "a" ? "appelante" : "appelée"} : clé commune, repli signalé, pas de code`, async () => {
            const { a, b, errors } = await runPair((s, send) => s === old ? new OldApp("bob-123", send) : agreement(s, send));
            expect(errors).toEqual([]);
            expect(await talk(a!.key, b!.key)).toBe(7);
            const upToDate = old === "a" ? b! : a!;
            expect(upToDate).toMatchObject({ legacy: true, sas: "" });
        });
    }

    test("une app à jour n'envoie jamais d'elle-même un message ancien", async () => {
        const { seen } = await runPair(agreement, { tamper: () => [] });
        expect(seen.map(m => m.type)).toEqual(["KX2_OFFER"]);
    });
});

describe("repli forcé par un intermédiaire", () => {
    const request = async () => {
        const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
        return { type: "KEY_EXCHANGE_REQUEST", publicKeyJWK: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.publicKey)) };
    };

    test("avant l'échange : possible, mais signalé et sans code des deux côtés", async () => {
        const legacy = await request();
        const { a, b, sides } = await runPair(agreement, { tamper: () => [] });
        expect([a, b]).toEqual([null, null]);
        for (const side of [sides.a, sides.b]) expect(await side.handle(legacy)).toMatchObject({ legacy: true, sas: "" });
    });

    test("après une réponse ou une offre kx2 : refusé, la clé ne change pas", async () => {
        const legacy = await request();
        const { a, b, sides } = await runPair(agreement, { tamper: m => [m, legacy] });
        expect([a!.legacy, b!.legacy]).toEqual([false, false]);
        expect(await talk(a!.key, b!.key)).toBe(7);
        for (const side of [sides.a, sides.b]) expect(await side.handle(legacy)).toBeNull();
    });

    test("après un repli : les messages kx2 sont ignorés", async () => {
        const offer = (await runPair(agreement, { tamper: () => [] })).seen[0]!;
        const callee = agreement("b", () => {});
        await callee.handle(await request());
        expect(await callee.handle(offer)).toBeNull();
    });
});
