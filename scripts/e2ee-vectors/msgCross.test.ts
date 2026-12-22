/**
 * E2EE v5 (P1) : msg-v5.json (generate-msg-v5.ts) rejoué par msgV5.ts. Chaque message suit le chemin
 * d'un lecteur : analyse du champ, déchiffrement avec l'AAD, puis vérification de la signature.
 */
import { describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import v from './msg-v5.json';
import { fromB64 } from '@/assets/utils/pqKem';
import { pqSignPublicKeyFromSeed } from '@/assets/utils/pqSig';
import {
    d4Aad, d4Signed, isD4Nonce, isM4Iv, m4Aad, m4Signed, messageKeyId, mkc1Bytes, parseD4, parseM4, verifyMessageSignature, verifyMkc1,
} from '@/assets/utils/msgV5';

const h = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const txt = (b: Uint8Array) => new TextDecoder().decode(b);

describe('msg-v5.json', () => {
    test('clés et mkid', async () => {
        expect(pqSignPublicKeyFromSeed('ML-DSA-87', h(v.keys.identitySeedHex))).toBe(v.keys.identityPublicKey);
        expect(pqSignPublicKeyFromSeed('ML-DSA-44', h(v.keys.messageKeySeedHex))).toBe(v.keys.messageKeyPublicKey);
        expect(await messageKeyId(v.keys.messageKeyPublicKey)).toBe(v.keys.mkid);
    });

    for (const c of v.certificates) {
        test(`certificat : ${c.name}`, async () => {
            if (c.signedText) expect(txt(mkc1Bytes(c.cert))).toBe(c.signedText);
            const pk = c.verifyWith === 'identity' ? v.keys.identityPublicKey : v.keys.otherIdentityPublicKey;
            expect(await verifyMkc1(c.cert, pk)).toBe(c.expect);
        });
    }

    for (const c of v.messages) {
        test(`message : ${c.name}`, async () => {
            let outcome: string;
            try {
                const p = c.kind === 'm4' ? { ...parseM4(c.field), k: 0 } : parseD4(c.field);
                expect(c.kind === 'm4' ? isM4Iv(c.field) : isD4Nonce(c.field)).toBe(true);
                const aad = c.kind === 'm4'
                    ? m4Aad(c.threadId!, c.senderId, p.clientMsgId, p.mkid, p.rev)
                    : d4Aad(c.senderId, c.recipientId!, p.clientMsgId, p.k, p.mkid, p.rev);
                if (!c.forged) expect(txt(aad)).toBe(c.aadText);
                const key = await crypto.subtle.importKey('raw', h(c.keyHex) as BufferSource, 'AES-GCM', false, ['decrypt']);
                let plain: string;
                try {
                    plain = txt(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(p.iv) as BufferSource, additionalData: aad as BufferSource }, key, fromB64(c.ciphertext) as BufferSource)));
                } catch {
                    throw Object.assign(new Error(), { outcome: 'decrypt_fail' });
                }
                const signed = c.kind === 'm4'
                    ? m4Signed(c.threadId!, c.senderId, p.clientMsgId, p.mkid, p.iv, c.ciphertext, p.rev)
                    : d4Signed(c.senderId, c.recipientId!, p.clientMsgId, p.k, p.mkid, p.iv, c.ciphertext, p.rev);
                if (!c.forged) expect(txt(signed)).toBe(c.signedText);
                expect(p.mkid).toBe(v.keys.mkid);
                outcome = verifyMessageSignature(v.keys.messageKeyPublicKey, p.signature, signed) ? 'verified' : 'bad_signature';
                if (outcome === 'verified') expect(plain).toBe(c.plaintext);
            } catch (e: any) {
                outcome = e?.outcome ?? 'bad_format';
            }
            expect(outcome).toBe(c.expect);
        });
    }
});

test('msg-v5.json reproductible', async () => {
    const dir = `${process.env.HOME}/.cache/synco-msg-v5-${process.pid}`;
    try {
        const proc = Bun.spawn(['bun', join(import.meta.dir, 'generate-msg-v5.ts'), dir], { cwd: join(import.meta.dir, '../..'), stderr: 'ignore' });
        expect(await proc.exited).toBe(0);
        const again = await Bun.file(`${dir}/msg-v5.json`).text();
        expect(again).toBe(await Bun.file(`${import.meta.dir}/msg-v5.json`).text());
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
