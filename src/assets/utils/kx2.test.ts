import { describe, expect, test } from "bun:test";
import { Kx2Initiator, Kx2Responder, type KxParams } from "./kx2";
import { flip, sdpOf } from "./kx2Testkit";
import { generateKemSeed, kemPublicKeyFromSeed, toB64 } from "./pqKem";

const A = sdpOf("AA:01"), B = sdpOf("BB:02");
const base: Omit<KxParams, "sdp"> = { kind: "call", sid: "call-1", initiatorId: "alice", responderId: "bob" };
const pair = (i: Partial<KxParams> = {}, r: Partial<KxParams> = {}) => ({
    I: new Kx2Initiator({ ...base, sdp: () => ({ local: A, remote: B }), ...i }),
    R: new Kx2Responder({ ...base, sdp: () => ({ local: B, remote: A }), ...r }),
});
const run = async ({ I, R }: ReturnType<typeof pair>) => {
    const answer = await R.answer(await I.offer());
    const { message, result } = await I.finish(answer);
    return { i: result, r: await R.complete(message) };
};
const talk = async (from: CryptoKey, to: CryptoKey) => {
    const iv = new Uint8Array(12);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, from, new Uint8Array([1, 2, 3]));
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, to, ct));
};

describe("échange kx2 (spéc §15)", () => {
    test("mêmes clés et même code des deux côtés ; les trois clés sont distinctes", async () => {
        const { i, r } = await run(pair());
        expect(i.sas).toBe(r.sas);
        expect(i.sas).toMatch(/^\d{3}( \d{3}){3}$/);
        for (const u of ["media", "i2r", "r2i"] as const) expect(await talk(i.keys[u], r.keys[u])).toEqual(new Uint8Array([1, 2, 3]));
        await expect(talk(i.keys.i2r, r.keys.r2i)).rejects.toThrow();
        expect(i.keys.media.extractable).toBe(false);
    });

    test("deux échanges donnent deux codes et deux clés (paire neuve à chaque fois)", async () => {
        const [x, y] = [await run(pair()), await run(pair())];
        expect(x.i.sas).not.toBe(y.i.sas);
        await expect(talk(x.i.keys.media, y.r.keys.media)).rejects.toThrow();
    });

    test("empreinte DTLS substituée : codes différents ; absente : pas de code, clés gardées", async () => {
        const mitm = await run(pair({ sdp: () => ({ local: A, remote: sdpOf("EE:99") }) }));
        expect(mitm.i.sas).not.toBe(mitm.r.sas);
        const none = await run(pair({ sdp: () => ({}) }));
        expect(none.i.sas).toBe("");
        expect(await talk(none.i.keys.media, none.r.keys.media)).toHaveLength(3);
    });

    test("chaque champ de contexte est lié : session, rôles, type, secret d'invitation", async () => {
        const psk = new Uint8Array(32).fill(1);
        for (const r of [{ sid: "call-2" }, { initiatorId: "eve" }, { responderId: "eve" }, { kind: "meet" as const, psk }, { psk }]) {
            await expect(run(pair({}, r))).rejects.toThrow("confirmation de clé refusée");
        }
    });

    test("clé publique, engagement, chiffré, aléa ou confirmation modifiés : refus", async () => {
        const seed = generateKemSeed();
        for (const change of [{ publicKey: kemPublicKeyFromSeed(seed) }, { commit: toB64(new Uint8Array(32)) }]) {
            const { I, R } = pair();
            const answer = await R.answer({ ...(await I.offer()), ...change });
            await expect(I.finish(answer)).rejects.toThrow("confirmation de clé refusée");
        }
        for (const name of ["ciphertext", "nonce", "mac"] as const) {
            const { I, R } = pair();
            const answer = await R.answer(await I.offer());
            await expect(I.finish({ ...answer, [name]: flip(answer[name]) })).rejects.toThrow("confirmation de clé refusée");
        }
        for (const [name, error] of [["nonce", "engagement non respecté"], ["mac", "confirmation de clé refusée"]] as const) {
            const { I, R } = pair();
            const { message } = await I.finish(await R.answer(await I.offer()));
            await expect(R.complete({ ...message, [name]: flip(message[name]) })).rejects.toThrow(error);
        }
    });

    test("longueurs et formes invalides : refus", async () => {
        const { I, R } = pair();
        const offer = await I.offer();
        const rsa = JSON.stringify({ kty: "RSA", n: "AQAB", e: "AQAB" });
        for (const publicKey of ["", "{}", rsa, " " + offer.publicKey, offer.publicKey.replace(/.{4}"}$/, '"}'), undefined as any]) {
            await expect(R.answer({ ...offer, publicKey })).rejects.toThrow();
        }
        await expect(R.answer({ ...offer, commit: toB64(new Uint8Array(31)) })).rejects.toThrow("longueur");
        const answer = await R.answer(offer);
        await expect(I.finish({ ...answer, ciphertext: toB64(new Uint8Array(1567)) })).rejects.toThrow("longueur");
        await expect(new Kx2Initiator({ ...base, sid: "a|b", sdp: () => ({}) }).offer()).rejects.toThrow("session");
        await expect(new Kx2Initiator({ ...base, kind: "meet", sdp: () => ({}) }).offer()).rejects.toThrow("invitation");
    });

    test("rejeu : chaque message ne sert qu'une fois", async () => {
        const { I, R } = pair();
        const offer = await I.offer();
        await expect(I.offer()).rejects.toThrow("déjà");
        const answer = await R.answer(offer);
        await expect(R.answer(offer)).rejects.toThrow("inattendue");
        const { message } = await I.finish(answer);
        await expect(I.finish(answer)).rejects.toThrow("inattendue");
        await R.complete(message);
        await expect(R.complete(message)).rejects.toThrow("inattendue");
        // Réponse d'un autre échange rejouée.
        const other = pair();
        await other.I.offer();
        await expect(other.I.finish(answer)).rejects.toThrow("confirmation de clé refusée");
    });

    test("intermédiaire qui mène deux échanges : codes différents", async () => {
        const left = await run(pair({}, {}));
        const right = await run(pair({}, {}));
        expect(left.i.sas).not.toBe(right.r.sas);
    });
});
