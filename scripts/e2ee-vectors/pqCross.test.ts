/**
 * E2EE v5 (P0) : vecteurs croisés.
 * - pq-v5.json (produit ici par generate-pq.ts, rejoué par synco_ai_runtime et synco_api) : le code TS
 *   ouvre, vérifie et canonise comme attendu, cas négatifs compris.
 * - pq-from-rust.json (produit par synco-e2ee, examples/emit_pq_vectors.rs) : le code TS ouvre les
 *   scellés et vérifie les signatures de la crate.
 * La production à l'identique (mêmes octets pour le même aléa) est vérifiée côté Rust (pq_cross.rs).
 */
import { describe, expect, test } from 'bun:test';
import fromTs from './pq-v5.json';
import fromRust from './pq-from-rust.json';
import { canonicalEncryptionKey, kemPublicKeyFromSeed, openSealedWithSeed } from '@/assets/utils/pqKem';
import { canonicalPqSignKey, pqSignPublicKeyFromSeed, pqVerify } from '@/assets/utils/pqSig';

const h = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

async function outcome(p: Promise<unknown> | (() => unknown)): Promise<string> {
    try {
        await (typeof p === 'function' ? p() : p);
        return 'ok';
    } catch {
        return 'error';
    }
}

describe('pq-v5.json (TS, rejoué par Rust et l’API)', () => {
    const k = fromTs.keys;

    test('clés publiques depuis les graines', () => {
        expect(kemPublicKeyFromSeed(h(k.kemSeedHex))).toBe(k.kemPublicKey);
        expect(pqSignPublicKeyFromSeed('ML-DSA-87', h(k.mlDsa87SeedHex))).toBe(k.mlDsa87PublicKey);
        expect(pqSignPublicKeyFromSeed('ML-DSA-44', h(k.mlDsa44SeedHex))).toBe(k.mlDsa44PublicKey);
    });

    for (const c of fromTs.seals) {
        test(`scellé : ${c.name}`, async () => {
            const seed = h(c.seed === 'kem' ? k.kemSeedHex : k.kemOtherSeedHex);
            const p = openSealedWithSeed(c.sealed, seed, c.openCtx as any, c.openVersion);
            if (c.expect === 'ok') expect(hex(await p)).toBe(c.rawHex);
            else expect(await outcome(p)).toBe('error');
        });
    }

    for (const c of fromTs.signatures) {
        test(`signature : ${c.name}`, () => {
            const pk = c.alg === 'ML-DSA-87' ? k.mlDsa87PublicKey : k.mlDsa44PublicKey;
            const run = () => pqVerify(pk, h(c.signatureHex), h(c.verifyMessageHex), c.verifyDomain, c.expected as any);
            if (c.expect === 'key_invalid') expect(run).toThrow();
            else expect(run()).toBe(c.expect === 'true');
        });
    }

    for (const c of fromTs.canonicalKeys) {
        test(`forme canonique : ${c.name}`, () => {
            const run = () => (c.kind === 'encryption' ? canonicalEncryptionKey(c.input) : canonicalPqSignKey(c.input));
            if (c.expect === 'ok') expect(run()).toBe(c.canonical!);
            else expect(run).toThrow();
        });
    }
});

describe('pq-from-rust.json (Rust → TS)', () => {
    const k = fromRust.keys;

    test('clé publique ML-KEM recalculée à l’identique', () => {
        expect(kemPublicKeyFromSeed(h(k.kemSeedHex))).toBe(k.kemPublicKey);
        expect(canonicalPqSignKey(k.mlDsa87PublicKey)).toBe(k.mlDsa87PublicKey);
        expect(canonicalPqSignKey(k.mlDsa44PublicKey)).toBe(k.mlDsa44PublicKey);
    });

    for (const c of fromRust.seals) {
        test(`scellé : ${c.name}`, async () => {
            expect(hex(await openSealedWithSeed(c.sealed, h(k.kemSeedHex), c.ctx as any, c.version))).toBe(c.rawHex);
            expect(await outcome(openSealedWithSeed(c.sealed, h(k.kemSeedHex), c.ctx as any, c.version + 1))).toBe('error');
        });
    }

    for (const c of fromRust.signatures) {
        test(`signature : ${c.name}`, () => {
            expect(pqVerify(c.publicKey, h(c.signatureHex), h(c.messageHex), c.domain, c.alg as any)).toBe(true);
            expect(pqVerify(c.publicKey, h(c.signatureHex), h(c.messageHex), 'synco-e5-autre', c.alg as any)).toBe(false);
        });
    }
});
