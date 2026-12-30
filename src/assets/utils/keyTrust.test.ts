import { describe, expect, mock, test } from "bun:test";

// IndexedDB n'existe pas sous bun : magasin idb-keyval en mémoire.
const store = new Map<string, unknown>();
mock.module("idb-keyval", () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

let served: unknown[] = [];
mock.module("./sfetch", () => ({ default: async () => new Response(JSON.stringify(served)) }));

const { user, openedOrg } = await import("@/assets/var");
const {
    canonicalRsaJwk, computeKeyFingerprint, requireTrustedKey, checkKeyTrust, keyTrustAlerts, UntrustedKeyError,
    canonicalEcJwk, requireTrustedSignKey, lookupCreatorSignKey, isVerifiedKey, pinDirectorySignKeys, readPinnedSignKey, trustKey, verifyWithSignKeys,
    checkIdentity, dismissKeyTrustAlert, trustVerifiedIdentity,
} = await import("./keyTrust");

const keyA = JSON.stringify({ kty: "RSA", n: "aaaa", e: "AQAB", alg: "RSA-OAEP-256", ext: true });
const keyAReordered = JSON.stringify({ e: "AQAB", n: "aaaa", kty: "RSA", key_ops: ["encrypt"] });
const keyB = JSON.stringify({ kty: "RSA", n: "bbbb", e: "AQAB" });

describe("keyTrust (audit FC1)", () => {
    test("JWK canonique : une resérialisation n'est pas un changement", () => {
        expect(canonicalRsaJwk(keyA)).toBe(canonicalRsaJwk(keyAReordered));
        expect(() => canonicalRsaJwk('{"kty":"EC"}')).toThrow();
    });

    test("empreinte complète (256 bits)", async () => {
        const fp = await computeKeyFingerprint(keyA);
        expect(fp.replace(/ /g, "")).toHaveLength(64);
    });

    test("isVerifiedKey (demandes de clé en attente) : jamais de confiance au premier contact", async () => {
        (user as any).value = { id: "me" };
        // inconnu : refusé, et rien n'est épinglé (la clé fournie par l'API n'est pas adoptée)
        expect(await isVerifiedKey("carol", keyA)).toBe(false);
        expect(await checkKeyTrust("carol", keyA)).toBe("new");
        expect(keyTrustAlerts.value.map(a => a.userId)).not.toContain("carol");
        // validée par l'utilisateur : acceptée, même resérialisée
        await trustKey("carol", keyA);
        expect(await isVerifiedKey("carol", keyAReordered)).toBe(true);
        // changée sans chaîne signée (réinitialisation) : refusée et présentée pour validation
        expect(await isVerifiedKey("carol", keyB)).toBe(false);
        expect(keyTrustAlerts.value.map(a => a.userId)).toContain("carol");
        expect(await isVerifiedKey("carol", null)).toBe(false);
    });

    test("première rencontre épinglée, clé changée refusée et signalée", async () => {
        (user as any).value = { id: "me" };
        expect(await checkKeyTrust("bob", keyA)).toBe("new");
        expect(await checkKeyTrust("bob", keyA)).toBe("new"); // check ne mémorise rien
        await requireTrustedKey("bob", keyA);
        expect(await requireTrustedKey("bob", keyAReordered)).toBe(keyAReordered);
        await expect(requireTrustedKey("bob", keyB)).rejects.toBeInstanceOf(UntrustedKeyError);
        expect(keyTrustAlerts.value.map(a => a.userId)).toContain("bob");
    });

    test("magasin cloisonné par compte local", async () => {
        (user as any).value = { id: "other-account" };
        expect(await checkKeyTrust("bob", keyB)).toBe("new");
    });
});

describe("clé de signature d'identité — TOFU séparé (audit FC4 §2)", () => {
    const ecA = JSON.stringify({ kty: "EC", crv: "P-256", x: "aaaa", y: "bbbb" });
    const ecAReordered = JSON.stringify({ y: "bbbb", crv: "P-256", x: "aaaa", kty: "EC" });
    const ecB = JSON.stringify({ kty: "EC", crv: "P-256", x: "cccc", y: "dddd" });

    test("JWK EC canonique : réordonnée n'est pas un changement, RSA refusée", () => {
        expect(canonicalEcJwk(ecA)).toBe(canonicalEcJwk(ecAReordered));
        expect(() => canonicalEcJwk(keyA)).toThrow();
    });

    test("première rencontre épinglée, clé de signature changée refusée — namespace distinct de la clé de chiffrement", async () => {
        (user as any).value = { id: "sign-test-account" };
        expect(await requireTrustedSignKey("carol", ecA)).toBe(canonicalEcJwk(ecA));
        expect(await requireTrustedSignKey("carol", ecAReordered)).toBe(canonicalEcJwk(ecA));
        await expect(requireTrustedSignKey("carol", ecB)).rejects.toBeInstanceOf(UntrustedKeyError);

        // La clé de CHIFFREMENT de carol reste indépendante : aucune
        // interférence entre les deux magasins.
        expect(await checkKeyTrust("carol", keyA)).toBe("new");
    });

    test("lookupCreatorSignKey : soi-même, un membre de l'org ouverte, ou rien", () => {
        (user as any).value = { id: "me", publicSignKey: ecA };
        expect(lookupCreatorSignKey("me")).toBe(ecA);

        (openedOrg as any).value = { members: [{ userId: "dave", user: { publicSignKey: ecB } }] };
        expect(lookupCreatorSignKey("dave")).toBe(ecB);
        expect(lookupCreatorSignKey("ghost")).toBeNull();
    });
});

describe("clés v5 (ML-KEM-1024, ML-DSA-87)", async () => {
    const { generateKemSeed, kemPublicKeyFromSeed, kemPublicKeyBytes } = await import("./pqKem");
    const { pqSignPublicKeyFromSeed } = await import("./pqSig");
    const kem = kemPublicKeyFromSeed(generateKemSeed());
    const kemB = kemPublicKeyFromSeed(generateKemSeed());
    const dsa = pqSignPublicKeyFromSeed("ML-DSA-87", crypto.getRandomValues(new Uint8Array(32)));

    test("empreinte ML-KEM : SHA-256 de la forme canonique AKP, comme le runtime", async () => {
        const { canonicalEncryptionKey } = await import("./pqKem");
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalEncryptionKey(kem))));
        const hex = Array.from(hash).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
        expect((await computeKeyFingerprint(kem)).replace(/ /g, "")).toBe(hex);
        expect(kemPublicKeyBytes(kem)).toHaveLength(1568);
    });

    test("épinglage ML-KEM et ML-DSA-87 ; clé ML-DSA-44 refusée comme identité", async () => {
        (user as any).value = { id: "v5-account" };
        const reordered = JSON.stringify({ pub: JSON.parse(kem).pub, kty: "AKP", alg: "ML-KEM-1024" });
        await requireTrustedKey("erin", kem);
        expect(await checkKeyTrust("erin", reordered)).toBe("match");
        await expect(requireTrustedKey("erin", kemB)).rejects.toBeInstanceOf(UntrustedKeyError);
        expect(await requireTrustedSignKey("erin", dsa)).toBe(dsa);
        const dsa44 = pqSignPublicKeyFromSeed("ML-DSA-44", crypto.getRandomValues(new Uint8Array(32)));
        await expect(requireTrustedSignKey("frank", dsa44)).rejects.toThrow();
    });
});

describe("migration d'un contact, vue par les autres", async () => {
    const { signIdentityTransition } = await import("./e2eeV4");
    const { generateKemSeed, kemPublicKeyFromSeed } = await import("./pqKem");
    const { pqSignPublicKeyFromSeed } = await import("./pqSig");
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const oldSign = canonicalEcJwk(await crypto.subtle.exportKey("jwk", pair.publicKey));
    const newPub = kemPublicKeyFromSeed(generateKemSeed());
    const newSign = pqSignPublicKeyFromSeed("ML-DSA-87", crypto.getRandomValues(new Uint8Array(32)));
    const transition = (userId: string) => signIdentityTransition(pair.privateKey, userId, 0, oldSign, newPub, newSign);

    test("contact vu avec ses deux clés dès l'ouverture de l'org : la migration passe sans alerte", async () => {
        (user as any).value = { id: "lecteur-1" };
        (openedOrg as any).value = { members: [{ userId: "gina", user: { publicKey: keyA, signIdentity: { publicSignKey: oldSign } } }] };
        await pinDirectorySignKeys([{ user: { id: "gina", publicKey: keyA, signIdentity: { publicSignKey: oldSign } } }]);
        await requireTrustedKey("gina", keyA);
        served = [await transition("gina")];
        expect(await requireTrustedKey("gina", newPub)).toBe(newPub);
        expect(keyTrustAlerts.value.map(a => a.userId)).not.toContain("gina");
        // Jamais remplacée par l'annuaire.
        await pinDirectorySignKeys([{ user: { id: "gina", publicKey: newPub, publicSignKey: oldSign } }]);
        expect(await readPinnedSignKey("gina")).toBe(newSign);
        (openedOrg as any).value = null;
    });

    test("ancien contact, clé de signature apprise plus tard de l'annuaire : la migration demande une vérification", async () => {
        (user as any).value = { id: "lecteur-1b" };
        await trustKey("gaia", keyA);
        await pinDirectorySignKeys([{ user: { id: "gaia", publicKey: keyA, signIdentity: { publicSignKey: oldSign } } }]);
        served = [await transition("gaia")];
        await expect(requireTrustedKey("gaia", newPub)).rejects.toBeInstanceOf(UntrustedKeyError);
        expect(keyTrustAlerts.value.find(a => a.userId === "gaia")?.reason).toBe("unproven");
        // Vérifiée à la main : les deux clés neuves sont épinglées ensemble, le renouvellement suivant passera seul.
        await trustVerifiedIdentity("gaia", newPub, newSign);
        expect(await checkIdentity("gaia", newPub, newSign)).toEqual({ state: "match", verified: true });
        dismissKeyTrustAlert("gaia");
    });

    describe("membre vu à l'ouverture de l'org, à qui cet appareil n'a encore rien envoyé", () => {
        const seen = async (id: string) => {
            (user as any).value = { id: "lecteur-1c" };
            const member = { id, publicKey: keyA, signIdentity: { publicSignKey: oldSign } };
            (openedOrg as any).value = { members: [{ userId: id, user: member }] };
            await pinDirectorySignKeys([{ user: member }]);
            (openedOrg as any).value = null;
        };

        test("sa clé notée est acceptée, et reste à annoncer comme un nouvel accès", async () => {
            await seen("lena");
            expect(await checkKeyTrust("lena", keyA)).toBe("new");
            expect(await isVerifiedKey("lena", keyA)).toBe(false);
            expect(await requireTrustedKey("lena", keyA)).toBe(keyA);
        });

        test("clé remplacée sans renouvellement signé : refusée et signalée, pas prise pour un premier contact", async () => {
            await seen("marc");
            served = [];
            await expect(requireTrustedKey("marc", newPub)).rejects.toBeInstanceOf(UntrustedKeyError);
            expect(keyTrustAlerts.value.find(a => a.userId === "marc")?.reason).toBe("changed");
            expect((await checkIdentity("marc", newPub, newSign)).state).toBe("changed");
            dismissKeyTrustAlert("marc");
        });

        test("clé remplacée par un renouvellement signé : acceptée sans alerte", async () => {
            await seen("nora");
            served = [await transition("nora")];
            // Suivre la chaîne pour une signature ne vaut pas un envoi : la personne reste à annoncer.
            await requireTrustedSignKey("nora", newSign);
            expect(await checkKeyTrust("nora", newPub)).toBe("new");
            expect(await isVerifiedKey("nora", newPub)).toBe(false);
            expect(await requireTrustedKey("nora", newPub)).toBe(newPub);
            expect(await checkKeyTrust("nora", newPub)).toBe("match");
            expect(keyTrustAlerts.value.map(a => a.userId)).not.toContain("nora");
        });
    });

    test("alerte née d'une chaîne pas encore lisible : retirée dès que la même clé est prouvée, pas pour une autre", async () => {
        const seen = async (id: string) => {
            (user as any).value = { id: "lecteur-1d" };
            const member = { id, publicKey: keyA, signIdentity: { publicSignKey: oldSign } };
            (openedOrg as any).value = { members: [{ userId: id, user: member }] };
            await pinDirectorySignKeys([{ user: member }]);
            (openedOrg as any).value = null;
        };
        await seen("olga");
        await requireTrustedKey("olga", keyA);
        served = [];
        await expect(requireTrustedKey("olga", keyB)).rejects.toBeInstanceOf(UntrustedKeyError);
        served = [await transition("olga")];
        await requireTrustedKey("olga", newPub);
        expect(keyTrustAlerts.value.map(a => a.userId)).toContain("olga"); // l'alerte portait sur keyB
        dismissKeyTrustAlert("olga");

        await seen("paul");
        await requireTrustedKey("paul", keyA);
        served = [];
        await expect(requireTrustedKey("paul", newPub)).rejects.toBeInstanceOf(UntrustedKeyError);
        expect(keyTrustAlerts.value.map(a => a.userId)).toContain("paul");
        served = [await transition("paul")];
        await requireTrustedKey("paul", newPub);
        expect(keyTrustAlerts.value.map(a => a.userId)).not.toContain("paul");
    });

    test("rien n'est épinglé pour un membre dont la clé de chiffrement a changé", async () => {
        (user as any).value = { id: "lecteur-2" };
        await trustKey("hugo", keyA);
        await pinDirectorySignKeys([{ user: { id: "hugo", publicKey: newPub, publicSignKey: newSign } }]);
        expect(await readPinnedSignKey("hugo")).toBeUndefined();
    });

    test("annuaire d'avant la migration : la nouvelle clé est prouvée par la chaîne, sans être épinglée", async () => {
        (user as any).value = { id: "lecteur-3" };
        await trustKey("ines", keyA);
        served = [await transition("ines")];
        expect(await verifyWithSignKeys("ines", oldSign, async k => k === newSign)).toBe("trusted");
        expect(await readPinnedSignKey("ines")).toBe(oldSign);
        expect(await requireTrustedKey("ines", keyA)).toBe(keyA);
        // Une clé qu'aucun maillon signé n'annonce reste refusée.
        const autre = pqSignPublicKeyFromSeed("ML-DSA-87", crypto.getRandomValues(new Uint8Array(32)));
        expect(await verifyWithSignKeys("ines", oldSign, async k => k === autre)).toBe("none");
        served = [await transition("jade")]; // chaîne d'un autre compte
        expect(await verifyWithSignKeys("kim", oldSign, async k => k === newSign)).toBe("none");
    });
});
