import { describe, expect, mock, test } from "bun:test";
import vectors from "../../../tests/vectors/identity-predecessors.json";

/**
 * Anciennes clés d'identité : elles ne valent preuve que si la clé ACTUELLE (de confiance sur cet appareil) les reconnaît.
 * Une transition n'est signée que par l'ancienne clé : seule, elle peut être fabriquée par n'importe qui.
 */
const store = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));
let served: unknown[] = [];
mock.module("./sfetch", () => ({ default: async () => ({ ok: true, json: async () => served }) }));

const { user } = await import("@/assets/var");
const { forgetCachedTransitions, readFormerSignKeys, verifyWithSignKeys } = await import("./keyTrust");
const {
    knownPredecessorKeys, provenPredecessorKeys, publishedPredecessors, signIdentityTransition, signPredecessorList,
} = await import("./e2eeV4");
type Transition = Awaited<ReturnType<typeof signIdentityTransition>>;

interface Key { priv: CryptoKey; pub: string }
const ec = async (): Promise<Key> => {
    const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const j = await crypto.subtle.exportKey("jwk", k.publicKey);
    return { priv: k.privateKey, pub: JSON.stringify({ crv: "P-256", kty: "EC", x: j.x, y: j.y }) };
};
const rsa = JSON.stringify({ e: "AQAB", kty: "RSA", n: "abcd" });
const link = (u: string, seq: number, from: Key, to: Key) => signIdentityTransition(from.priv, u, seq, from.pub, rsa, to.pub);
const acknowledge = async (t: Transition, u: string, by: Key, olds: Key[]): Promise<Transition> => {
    const l = await signPredecessorList(by.priv, u, by.pub, olds.map(o => o.pub));
    return { ...t, predecessors: l.keys, predecessorsSignature: l.signature };
};
/** « Signature » d'essai : le vérificateur dit simplement si la clé essayée est celle du signataire. */
const signedBy = (k: Key) => async (jwk: string) => jwk === k.pub;
let n = 0;
const fresh = () => { (user as any).value = { id: `me-${n++}` }; return `bob-${n}`; };

describe("anciennes clés reconnues par la clé actuelle", () => {
    test("transition fabriquée vers la clé actuelle : jamais prouvée, seulement « sans signature »", async () => {
        const bob = fresh();
        const [now, forged] = [await ec(), await ec()];
        served = [await link(bob, 0, forged, now)];
        expect(await verifyWithSignKeys(bob, now.pub, signedBy(forged))).toBe("history");
        // Liste signée par la clé fabriquée elle-même : sans valeur.
        served = [await acknowledge(served[0] as Transition, bob, { priv: forged.priv, pub: now.pub }, [forged])];
        expect(await verifyWithSignKeys(fresh(), now.pub, signedBy(forged))).not.toBe("trusted");
        expect(await provenPredecessorKeys(bob, [now.pub], served as Transition[])).toEqual([]);
    });

    test("ancienne clé reconnue : prouvée sur un appareil neuf, et retenue", async () => {
        const bob = fresh();
        const [a, b, c] = [await ec(), await ec(), await ec()];
        served = [await link(bob, 0, a, b), await acknowledge(await link(bob, 1, b, c), bob, c, [a, b])];
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(a))).toBe("trusted");
        expect((await readFormerSignKeys(bob)).sort()).toEqual([a.pub, b.pub].sort());
        served = [];
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(b))).toBe("trusted");
    });

    test("preuve en deux temps : C reconnaît B, qui avait reconnu A", async () => {
        const bob = fresh();
        const [a, b, c] = [await ec(), await ec(), await ec()];
        served = [await acknowledge(await link(bob, 0, a, b), bob, b, [a]), await acknowledge(await link(bob, 1, b, c), bob, c, [b])];
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(a))).toBe("trusted");
    });

    test("liste partielle : l'ancienne clé restante est lisible, sans preuve, et le devient quand elle est reconnue", async () => {
        const bob = fresh();
        const [a, b, c] = [await ec(), await ec(), await ec()];
        const [t0, t1] = [await link(bob, 0, a, b), await link(bob, 1, b, c)];
        served = [t0, await acknowledge(t1, bob, c, [b])];
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(b))).toBe("trusted");
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(a))).toBe("history");
        served = [t0, await acknowledge(t1, bob, c, [a, b])];
        forgetCachedTransitions(bob);
        expect(await verifyWithSignKeys(bob, c.pub, signedBy(a))).toBe("trusted");
    });

    test("liste d'un autre compte : refusée", async () => {
        const [a, b] = [await ec(), await ec()];
        const t = await acknowledge(await link("bob", 0, a, b), "carol", b, [a]);
        expect(await provenPredecessorKeys("bob", [b.pub], [t])).toEqual([]);
    });
});

describe("ce qu'un appareil accepte de reconnaître", () => {
    test("jamais une clé seulement servie ; celles qu'il a connues ou traversées, dans l'ordre", async () => {
        const [a, b, c, forged] = [await ec(), await ec(), await ec(), await ec()];
        const chain = [await link("me", 0, a, b), await link("me", 1, b, c), await link("me", 2, forged, c)];
        expect(await knownPredecessorKeys("me", c.pub, [], chain)).toEqual([]);
        expect(await knownPredecessorKeys("me", c.pub, [b.pub], chain)).toEqual([b.pub]);
        expect(await knownPredecessorKeys("me", c.pub, [a.pub], chain)).toEqual([a.pub, b.pub]);
        // B avait déjà reconnu A : l'appareil qui a connu B peut le reprendre.
        const acked = [await acknowledge(chain[0]!, "me", b, [a]), chain[1]!, chain[2]!];
        expect(await knownPredecessorKeys("me", c.pub, [b.pub], acked)).toEqual([a.pub, b.pub]);
    });
});

describe("vecteurs partagés avec synco_api", () => {
    for (const v of vectors.accepted) test(v.name, async () => {
        const chain = v.transitions as unknown as Transition[];
        expect(await publishedPredecessors(v.userId, v.publicSignKey, chain)).toEqual(v.keys);
    });
    for (const v of vectors.refused) test(`refus : ${v.name}`, async () => {
        const chain = v.transitions as unknown as Transition[];
        expect(await publishedPredecessors(v.userId, v.publicSignKey, chain)).toEqual([]);
    });
});
