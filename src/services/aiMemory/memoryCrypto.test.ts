/**
 * Vecteurs figés par la spécification (L17-spec) : scripts/e2ee-vectors/memory-envelope.json, copie conforme de
 * synco_ai_runtime/docs/plan/vectors/memory-envelope.json. Rejoués avec le code réel (WebCrypto, bun).
 */
import { describe, expect, test } from 'bun:test';
import v from '../../../scripts/e2ee-vectors/memory-envelope.json';
import { keyCommitment, type KeyContext } from '@/assets/utils/keyPinning';
import { signKeyEnvelope } from '@/assets/utils/keyEnvelope';
import { openDelegationEntry, sealDelegationEntry } from '@/assets/utils/runtimeDelegation';
import {
    assertMemoryCommitment, canonicalMemoryPlain, decryptMemoryEntry, encryptMemoryEntry, importMemoryKey, memoryAad, memoryContext,
    MemoryCryptoError, parseMemoryPlain, sealMemoryKey, verifyMemoryEnvelope,
} from './memoryCrypto';

const hex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g)!.map(x => parseInt(x, 16)));
const reasonOf = async (p: Promise<unknown>): Promise<string> => {
    try { await p; return 'ok'; } catch (e) { return e instanceof MemoryCryptoError ? e.reason : `autre:${String(e)}`; }
};

describe('mémoire : enveloppe de MK (vecteurs)', () => {
    test('le contexte et les octets signés suivent le format figé', async () => {
        const k = v.memoryKey;
        expect(memoryContext(v.keys.orgId, v.keys.userId)).toBe(k.ctx);
        expect(await keyCommitment(hex(k.keyHex).buffer as ArrayBuffer, k.ctx as KeyContext, k.mkVersion)).toBe(k.commitment);
    });

    for (const c of v.envelopeCases) {
        test(c.name, async () => {
            const got = await reasonOf(verifyMemoryEnvelope(hex(c.keyHex), { ctx: c.ctx as KeyContext, version: c.version, commitment: c.commitment, signature: c.signature }, c.signKey));
            expect(got).toBe(c.expect);
        });
    }

    test('une enveloppe produite par sealMemoryKey s\'ouvre pour SA org et SON utilisateur, pas pour une autre', async () => {
        const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
        const ec = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const raw = crypto.getRandomValues(new Uint8Array(32));
        const env = await sealMemoryKey({ raw, orgId: 'orgA', userId: 'userA', mkVersion: 3, ownRsaPublicKey: await crypto.subtle.exportKey('jwk', rsa.publicKey), signKey: ec.privateKey });
        expect(env.mkVersion).toBe(3);
        const opened = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, rsa.privateKey, Uint8Array.from(atob(env.encryptedKey), c => c.charCodeAt(0))));
        expect(opened).toEqual(raw);
        const pub = await crypto.subtle.exportKey('jwk', ec.publicKey);
        const full = { ctx: memoryContext('orgA', 'userA'), version: 3, commitment: env.commitment, signature: env.signature };
        expect(await reasonOf(verifyMemoryEnvelope(raw, full, pub))).toBe('ok');
        expect(await reasonOf(verifyMemoryEnvelope(raw, { ...full, ctx: memoryContext('orgB', 'userA') }, pub))).toBe('commitment-mismatch');
        expect(await reasonOf(verifyMemoryEnvelope(raw, { ...full, ctx: memoryContext('orgA', 'userB') }, pub))).toBe('commitment-mismatch');
        expect(await reasonOf(verifyMemoryEnvelope(raw, { ...full, version: 4 }, pub))).toBe('commitment-mismatch');
        expect(await reasonOf(assertMemoryCommitment(crypto.getRandomValues(new Uint8Array(32)), full))).toBe('commitment-mismatch');
        // Une signature de la même clé sur un autre contexte ne passe pas pour celui-ci.
        const other = await signKeyEnvelope(raw.buffer.slice(0) as ArrayBuffer, memoryContext('orgB', 'userA'), 3, ec.privateKey);
        expect(await reasonOf(verifyMemoryEnvelope(raw, { ...full, signature: other.signature }, pub))).toBe('bad-signature');
    });
});

describe('mémoire : souvenirs gcm1 (vecteurs)', () => {
    const iv = hex(v.entryFormat.ivHex);

    test('AAD et clair canonique', () => {
        expect(memoryAad(v.keys.orgId, v.keys.userId, v.entry.entryId)).toBe(v.entryFormat.aad.replace('<orgId>', v.keys.orgId).replace('<userId>', v.keys.userId).replace('<entryId>', v.entry.entryId));
        expect(canonicalMemoryPlain(v.entry.plain as never)).toBe(v.entry.plainCanonical);
    });

    test('chiffrer avec l\'IV du vecteur redonne exactement la valeur figée', async () => {
        const mk = await importMemoryKey(hex(v.memoryKey.keyHex));
        const { content, length } = await encryptMemoryEntry(mk, { orgId: v.keys.orgId, userId: v.keys.userId, entryId: v.entry.entryId }, v.entry.plain as never, iv);
        expect(content).toBe(v.entry.value);
        expect(length).toBe(new TextEncoder().encode(v.entry.plainCanonical).length);
    });

    for (const c of v.entryCases) {
        test(c.name, async () => {
            const mk = await importMemoryKey(hex(c.keyHex));
            const got = await reasonOf(decryptMemoryEntry(mk, { orgId: c.orgId ?? v.keys.orgId, userId: c.userId ?? v.keys.userId, entryId: c.entryId ?? v.entry.entryId }, c.value));
            // `fieldName` autre que « memory » : la fonction n'écrit que `memory`, un autre champ ne s'ouvre donc pas non plus.
            if (c.fieldName && c.fieldName !== 'memory') {
                const raw = Uint8Array.from(atob(c.value.slice(5)), x => x.charCodeAt(0));
                const aad = new TextEncoder().encode(`${memoryContext(c.orgId, c.userId)}:${c.entryId}:${c.fieldName}`);
                await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: aad }, mk, raw.slice(12))).rejects.toBeDefined();
                return;
            }
            expect(got).toBe(c.expect);
            if (c.expect === 'ok') {
                const plain = await decryptMemoryEntry(mk, { orgId: c.orgId, userId: c.userId, entryId: c.entryId }, c.value);
                expect(canonicalMemoryPlain(plain)).toBe(c.plaintext);
            }
        });
    }

    test('un clair hors forme ou hors borne est refusé à la lecture', () => {
        expect(() => parseMemoryPlain('{"v":2,"text":"x"}')).toThrow();
        expect(() => parseMemoryPlain('{"v":1,"text":""}')).toThrow();
        expect(() => parseMemoryPlain(`{"v":1,"text":"${'a'.repeat(501)}"}`)).toThrow();
        expect(() => parseMemoryPlain('{"v":1,"text":"x","category":"autre"}')).toThrow();
        expect(() => parseMemoryPlain('{"v":1,"text":"x","source":{}}')).toThrow();
        expect(parseMemoryPlain('{"v":1,"text":"x","extra":1}')).toEqual({ text: 'x' });
    });
});

describe('mémoire : entrée de délégation (vecteur)', () => {
    test('l\'entrée memory figée s\'ouvre sous DK ; les cas refusés le sont', async () => {
        const e = { ...v.delegationEntry, context: { ...v.delegationEntry.context, scope: 'org', iat: 1_700_000_000, exp: 1_700_086_400 } };
        const dk = hex(e.dkHex);
        const key = await openDelegationEntry(dk, e.context as never, { kind: 'memory', ref: v.keys.userId, version: 1, ciphertext: e.ciphertext });
        expect(key).toEqual(hex(v.memoryKey.keyHex));
        for (const c of v.delegationCases) {
            const got = await openDelegationEntry(dk, e.context as never, { kind: c.kind, ref: c.ref, version: c.version, ciphertext: c.ciphertext }).then(() => 'ok', (err: { code?: string }) => err.code ?? 'autre');
            expect(got).toBe(c.expect);
        }
        // Scellé par l'appareil avec la même AAD : mêmes métadonnées, redéchiffrable.
        const sealed = await sealDelegationEntry(dk, e.context as never, { kind: 'memory', ref: v.keys.userId, version: 1 }, key);
        expect(await openDelegationEntry(dk, e.context as never, { kind: 'memory', ref: v.keys.userId, version: 1, ciphertext: sealed })).toEqual(key);
    });
});
