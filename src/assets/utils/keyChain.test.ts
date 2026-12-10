import { describe, expect, test } from 'bun:test';
import vectors from '../../../scripts/e2ee-vectors/key-rotation.json';
import { ChainInvalidError, isChainShape, openKeyChainLink, sealKeyChainLink, type ChainContext } from './keyChain';
import { keyCommitment, type KeyContext } from './keyPinning';
import { verifyKeyEnvelope } from './keyEnvelope';

/**
 * Vecteurs figés par la spécification (L21) : scripts/e2ee-vectors/key-rotation.json, copie conforme de
 * synco_ai_runtime/docs/plan/vectors/key-rotation.json (chainCases, walk, envelopeCases), rejoués sans modification.
 */

const hex = (s: string): ArrayBuffer => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16))).buffer as ArrayBuffer;
const toHex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');

describe('chainCases', () => {
    for (const c of vectors.chainCases) {
        test(c.name, async () => {
            const run = () => openKeyChainLink(hex(c.keyHex), c.ctx as ChainContext, c.version, c.chain);
            if (c.expect === 'ok') {
                expect(toHex(await run())).toBe(c.plainHex);
            } else {
                await expect(run()).rejects.toBeInstanceOf(ChainInvalidError);
            }
        });
    }

    test('rescelle à l\'octet près les maillons des vecteurs (IV figé)', async () => {
        const ivs = [0x71, 0x72, 0x73];
        for (const [i, c] of vectors.chainCases.slice(0, 3).entries()) {
            const sealed = await sealKeyChainLink(hex(c.keyHex), hex(c.plainHex!), c.ctx as ChainContext, c.version, new Uint8Array(12).fill(ivs[i]!));
            expect(sealed).toBe(c.chain);
        }
    });

    test('forme d\'un maillon : 85 caractères, alphabet URL', () => {
        expect(isChainShape(vectors.chainCases[0]!.chain)).toBe(true);
        expect(isChainShape(vectors.chainCases[0]!.chain.slice(1))).toBe(false);
        expect(isChainShape(null)).toBe(false);
    });
});

describe('walk', () => {
    test('remontée de K3 à K1, clés et engagements des vecteurs', async () => {
        const w = vectors.walk;
        const expectKeys = w.expectKeys as Record<string, string>;
        let version = w.currentVersion;
        let current = hex(w.currentKeyHex);
        while (version > 1) {
            const link = w.links.find((l) => l.version === version)!;
            current = await openKeyChainLink(current, w.ctx as ChainContext, version, link.chain);
            version -= 1;
            expect(toHex(current)).toBe(expectKeys[String(version)]!);
        }
        for (const [v, commitment] of Object.entries(w.commitments)) {
            expect(await keyCommitment(hex(expectKeys[v]!), w.ctx as KeyContext, Number(v))).toBe(commitment);
        }
    });
});

describe('envelopeCases (enveloppe FC4 d\'une version ≥ 2, format inchangé)', () => {
    for (const c of vectors.envelopeCases) {
        test(c.name, async () => {
            const run = () => verifyKeyEnvelope(hex(c.keyHex), { ctx: c.ctx as KeyContext, version: c.version, commitment: c.commitment, signature: c.signature }, c.signKey);
            if (c.expect === 'ok') await run();
            else await expect(run()).rejects.toMatchObject({ reason: c.expect });
        });
    }
});
