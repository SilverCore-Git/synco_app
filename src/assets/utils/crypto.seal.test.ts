import { describe, expect, test } from "bun:test";
import { KemKeyHolder } from "./kemKeyCore";
import * as kemKey from "./kemKey";
import { importAccountKey, generateAccountKeyBytes } from "./e2eeV4";
import {
    decryptBufferFromPeer, decryptFromPeer, decryptThreadKeyWithRsa, encryptBufferForPeer, encryptForPeer,
    encryptThreadKeyForMember, generateThreadKey, openForMe, privateKey, sealForRecipient,
} from "./crypto";
import { dmSealContext } from "./pqKem";

/**
 * E2EE v5 (P1, spéc §7) : choix de l'algorithme selon la clé du destinataire à l'envoi, selon le préfixe à la
 * réception ; un scellé pq1 est lié à (ctx, version) (D5, D30).
 */

function inProcessWorker() {
    const holder = new KemKeyHolder();
    const w: any = {
        onmessage: null, onerror: null,
        postMessage({ id, req }: any) {
            Promise.resolve().then(() => holder.handle(req)).then(
                value => w.onmessage?.({ data: { id, ok: true, value } }),
                e => w.onmessage?.({ data: { id, ok: false, error: e.message } }),
            );
        },
        terminate() {},
    };
    return w;
}

async function kemIdentity(): Promise<string> {
    kemKey.setKemKeyWorkerFactory(inProcessWorker);
    const ak = await importAccountKey(generateAccountKeyBytes());
    return (await kemKey.generate(ak, "u1", "kem")).publicKey;
}

async function rsaPair() {
    const pair = await crypto.subtle.generateKey(
        { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"],
    );
    return { privateKey: pair.privateKey, publicKey: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.publicKey)) };
}

const raw = (k: CryptoKey) => crypto.subtle.exportKey("raw", k).then(b => Array.from(new Uint8Array(b)));

describe("scellés v5 dans crypto.ts", () => {
    test("destinataire ML-KEM : pq1 lié au contexte et à la version ; RSA : comme avant", async () => {
        const kem = await kemIdentity();
        const rsa = await rsaPair();
        const key = await generateThreadKey();
        const seal = { ctx: "thread:t1", version: 3 } as const;

        const forKem = await encryptThreadKeyForMember(key, kem, seal);
        expect(forKem.startsWith("pq1:")).toBe(true);
        expect(await raw(await decryptThreadKeyWithRsa(forKem, null, seal))).toEqual(await raw(key));
        await expect(decryptThreadKeyWithRsa(forKem, null, { ctx: "thread:t2", version: 3 })).rejects.toThrow();
        await expect(decryptThreadKeyWithRsa(forKem, null, { ctx: "thread:t1", version: 4 })).rejects.toThrow();

        const forRsa = await encryptThreadKeyForMember(key, rsa.publicKey, seal);
        expect(forRsa.startsWith("pq1:")).toBe(false);
        expect(await raw(await decryptThreadKeyWithRsa(forRsa, rsa.privateKey, { ctx: "thread:autre", version: 9 }))).toEqual(await raw(key));
        await kemKey.wipe();
    });

    test("clé de MP : même contexte pour les deux participants", async () => {
        expect(dmSealContext("b", "a")).toBe("dm:a:b");
        expect(dmSealContext("a", "b")).toBe("dm:a:b");
        const kem = await kemIdentity();
        const sealed = await sealForRecipient(kem, new Uint8Array(32).fill(7).buffer, { ctx: dmSealContext("u2", "u1"), version: 1 });
        expect(new Uint8Array(await openForMe(sealed, { ctx: dmSealContext("u1", "u2"), version: 1 }))).toEqual(new Uint8Array(32).fill(7));
        await kemKey.wipe();
    });

    test("MP d2/d3 et PrivatMeet : texte et fichier vers une clé ML-KEM", async () => {
        const kem = await kemIdentity();
        const seal = { ctx: "msg:u2:u1", version: 0 } as const;
        const aad = new TextEncoder().encode("aad");
        const r = await encryptForPeer("bonjour", kem, seal, kem, aad);
        expect(r.encryptedAesKey.startsWith("pq1:")).toBe(true);
        expect(r.selfEncryptedAesKey?.startsWith("pq1:")).toBe(true);
        expect(await decryptFromPeer(r.ciphertext, r.encryptedAesKey, r.iv, null, seal, aad)).toBe("bonjour");
        await expect(decryptFromPeer(r.ciphertext, r.encryptedAesKey, r.iv, null, { ctx: "msg:u3:u1", version: 0 }, aad)).rejects.toThrow();

        const peer = { ctx: "peer:a-meet:b-meet", version: 0 } as const;
        const data = new TextEncoder().encode("fichier").buffer;
        const f = await encryptBufferForPeer(data, kem, peer);
        expect(f.alg).toBe("pq1");
        const back = await decryptBufferFromPeer(f.ciphertext, f.encryptedAesKey, f.iv, null, peer, f.alg);
        expect(new TextDecoder().decode(back)).toBe("fichier");
        await kemKey.wipe();
    });

    test("ancien scellé RSA sans clé privée chargée : refus clair", async () => {
        const rsa = await rsaPair();
        const sealed = await sealForRecipient(rsa.publicKey, new Uint8Array(32).buffer, { ctx: "thread:t1", version: 1 });
        // État global partagé entre fichiers d'un même passage (crypto.archive.test laisse une clé chargée).
        privateKey.value = null;
        await expect(openForMe(sealed, { ctx: "thread:t1", version: 1 }, null)).rejects.toThrow("verrouillé");
    });
});
