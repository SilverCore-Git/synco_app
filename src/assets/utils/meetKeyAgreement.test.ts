import { describe, expect, test } from "bun:test";
import { MeetKeyAgreement, type MeetKeyResult } from "./meetKeyAgreement";
import { pack, unpack } from "peerjs-js-binarypack";
import { flip, runPair, sdpOf, type Msg } from "./kx2Testkit";
import { fromB64, toB64 } from "./pqKem";

const A = sdpOf("AA:01"), B = sdpOf("BB:02");
const secret = () => new Uint8Array(32).fill(9);
const agreement = (side: "a" | "b", send: (m: any) => void, psk = secret()) => new MeetKeyAgreement(side === "a"
    ? { role: "initiator", localId: "1-meet", remoteId: "2-meet", secret: psk, sdp: () => ({ local: A, remote: B }), send }
    : { role: "responder", localId: "2-meet", remoteId: "1-meet", secret: psk, sdp: () => ({ local: B, remote: A }), send });
type Pq = Extract<MeetKeyResult, { legacy: false }>;
const text = (b: Uint8Array) => new TextDecoder().decode(b);

const RSA = { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const macOf = async (psk: Uint8Array, jwk: string) => {
    const k = await crypto.subtle.importKey("raw", psk as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return toB64(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`synco-meet-handshake-v1|${jwk}`))));
};
const oldHandshake = async (psk = secret()) => {
    const pair = await crypto.subtle.generateKey(RSA, true, ["encrypt", "decrypt"]) as CryptoKeyPair;
    const publicKeyJWK = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.publicKey));
    return { pair, message: { type: "E2EE_HANDSHAKE", publicKeyJWK, mac: await macOf(psk, publicKeyJWK) } };
};

describe("session PrivatMeet entre deux apps à jour", () => {
    for (const order of [["a", "b"], ["b", "a"]] as ("a" | "b")[][]) {
        test(`même code et canal dans les deux sens, ordre ${order.join(" puis ")}`, async () => {
            const { a, b, errors, seen } = await runPair(agreement, { order });
            expect(errors).toEqual([]);
            expect(seen.map(m => m.type)).toEqual(["KX2_OFFER", "KX2_ANSWER", "KX2_FINISH"]);
            expect((a as Pq).sas).toBe((b as Pq).sas);
            expect((a as Pq).sas).toMatch(/^\d{3}( \d{3}){3}$/);
        });
    }

    test("messages en double : ignorés", async () => {
        const { a, b, errors } = await runPair(agreement, { tamper: m => [m, m] });
        expect(errors).toEqual([]);
        expect((a as Pq).sas).toBe((b as Pq).sas);
    });

    test("secret d'invitation différent, ou chiffré modifié : échec", async () => {
        const other = await runPair((s, send) => agreement(s, send, s === "a" ? secret() : new Uint8Array(32)));
        expect([other.a, other.b, other.errors.length]).toEqual([null, null, 1]);
        const altered = await runPair(agreement, { tamper: m => [m.ciphertext ? { ...m, ciphertext: flip(m.ciphertext) } : m] });
        expect([altered.a, altered.b, altered.errors.length]).toEqual([null, null, 1]);
    });
});

test("la sérialisation binaire de PeerJS rend l'échange et le canal à l'identique", async () => {
    const wire = (m: any) => unpack<any>(pack(m) as ArrayBuffer);
    const enveloppes: Msg[] = [];
    const { a, b, errors } = await runPair((s, send) => agreement(s, m => (m.type === "MEET2" ? enveloppes.push(wire(m)) : send(wire(m)))));
    expect(errors).toEqual([]);
    const chunk = new Uint8Array(64 * 1024 + 40).fill(3);
    await (a as Pq).channel.send("file-chunk", chunk);
    await (a as Pq).channel.send("text", "é");
    expect((await (b as Pq).channel.open(enveloppes[0]!)).data).toEqual(chunk);
    expect(text((await (b as Pq).channel.open(enveloppes[1]!)).data)).toBe("é");
});

describe("canal MEET2", () => {
    const channels = async () => {
        const wire: Msg[] = [];
        const { a, b } = await runPair((s, send) => agreement(s, m => (m.type === "MEET2" ? wire.push(m) : send(m))));
        return { a: (a as Pq).channel, b: (b as Pq).channel, wire };
    };

    test("envois simultanés reçus dans l'ordre, dans les deux sens", async () => {
        const { a, b, wire } = await channels();
        await Promise.all([a.send("text", "un"), a.send("file-chunk", new Uint8Array([1, 2])), a.send("text", "")]);
        const got = await Promise.all(wire.splice(0).map(m => b.open(m)));
        expect(got.map(g => g.k)).toEqual(["text", "file-chunk", "text"]);
        expect(text(got[0]!.data)).toBe("un");
        expect(got[1]!.data).toEqual(new Uint8Array([1, 2]));
        await b.send("text", "réponse");
        expect(text((await a.open(wire[0]!)).data)).toBe("réponse");
    });

    test("rejoué, déplacé, renvoyé à l'expéditeur, type changé : refus, puis la suite passe", async () => {
        const { a, b, wire } = await channels();
        await a.send("text", "un");
        await a.send("text", "deux");
        const [one, two] = wire as [Msg, Msg];
        await expect(b.open(two)).rejects.toThrow();
        await expect(a.open(one)).rejects.toThrow();
        await expect(b.open({ ...one, k: "file-meta" })).rejects.toThrow();
        await expect(b.open({ ...one, k: "autre" })).rejects.toThrow("inconnu");
        expect(text((await b.open(one)).data)).toBe("un");
        await expect(b.open(one)).rejects.toThrow();
        expect(text((await b.open(two)).data)).toBe("deux");
    });
});

describe("app ancienne en face (D55)", () => {
    for (const side of ["a", "b"] as const) {
        test(`repli RSA, app à jour ${side === "a" ? "initiatrice" : "répondeuse"}`, async () => {
            const sent: Msg[] = [];
            const { message } = await oldHandshake();
            const me = agreement(side, m => sent.push(m));
            await me.start();
            const r = await me.handle(message);
            expect(r).toMatchObject({ legacy: true, peerPublicKeyJWK: message.publicKeyJWK });
            expect(r).not.toHaveProperty("sas");
            const reply = sent.at(-1)!;
            expect(reply.type).toBe("E2EE_HANDSHAKE");
            expect(reply.mac).toBe(await macOf(secret(), reply.publicKeyJWK));
            // L'app ancienne scelle vers cette clé, la nouvelle ouvre.
            const pub = await crypto.subtle.importKey("jwk", JSON.parse(reply.publicKeyJWK), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
            const ct = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new Uint8Array([4]));
            expect(new Uint8Array(await crypto.subtle.decrypt({ name: "RSA-OAEP" }, (r as any).privateKey, ct))[0]).toBe(4);
        }, 60_000);
    }

    test("handshake ancien sans le secret de l'invitation : refusé, rien n'est envoyé", async () => {
        const sent: Msg[] = [];
        const { message } = await oldHandshake(new Uint8Array(32));
        await expect(agreement("b", m => sent.push(m)).handle(message)).rejects.toThrow("non authentifié");
        expect(sent).toEqual([]);
        expect(fromB64(message.mac)).toHaveLength(32);
    });

    test("repli refusé une fois l'échange kx2 commencé", async () => {
        const { message } = await oldHandshake();
        const { a, b, sides } = await runPair(agreement, { tamper: m => [m, message] });
        expect([a!.legacy, b!.legacy]).toEqual([false, false]);
        for (const s of [sides.a, sides.b]) expect(await s.handle(message)).toBeNull();
    });
});
