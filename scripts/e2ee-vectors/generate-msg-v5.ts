/**
 * Vecteurs croisés E2EE v5 (P1) : certificat de clé de messages `mkc1`, messages `m4` (salon) et
 * `d4` (message privé), produits par msgV5.ts avec un aléa figé (fixedRandom.ts), rejoués par
 * synco_api et synco_ai_runtime.
 *
 *   bun scripts/e2ee-vectors/generate-msg-v5.ts <dossier de sortie>   → <dossier>/msg-v5.json
 *
 * Le fichier commité ici (scripts/e2ee-vectors/msg-v5.json) est vérifié reproductible par
 * msgCross.test.ts. Les cas négatifs sont dérivés d'un cas valide et marqués `forged`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertQueuesDrained, installFixedRandom, queueRandom } from './fixedRandom';

installFixedRandom();

const { toB64 } = await import('@/assets/utils/pqKem');
const { pqSignPublicKeyFromSeed, pqSignWithSeed } = await import('@/assets/utils/pqSig');
const m = await import('@/assets/utils/msgV5');

const outDir = process.argv[2];
if (!outDir) {
    console.error('usage : bun scripts/e2ee-vectors/generate-msg-v5.ts <dossier de sortie>');
    process.exit(1);
}

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const fill = (n: number, v: number) => new Uint8Array(n).fill(v);
const txt = (b: Uint8Array) => new TextDecoder().decode(b);

const identitySeed = fill(32, 0x57);
const otherIdentitySeed = fill(32, 0x58);
const msgKeySeed = fill(32, 0x4a);
const identityPublicKey = pqSignPublicKeyFromSeed('ML-DSA-87', identitySeed);
const otherIdentityPublicKey = pqSignPublicKeyFromSeed('ML-DSA-87', otherIdentitySeed);
const msgPublicKey = pqSignPublicKeyFromSeed('ML-DSA-44', msgKeySeed);
const mkid = await m.messageKeyId(msgPublicKey);

// ── Certificats ──
type Cert = { userId: string; deviceId: string; mkid: string; publicKey: string; issuedAt: number; certificate: string };
type CertCase = { name: string; cert: Cert; signedText: string; verifyWith: 'identity' | 'other'; expect: boolean; forged?: true };
const certs: CertCase[] = [];

function makeCert(name: string, body: Omit<Cert, 'certificate'>, rnd: Uint8Array): Cert {
    queueRandom(rnd);
    const certificate = toB64(pqSignWithSeed('ML-DSA-87', identitySeed, m.mkc1Bytes(body), m.MKC1_DOMAIN));
    assertQueuesDrained(name);
    const cert = { ...body, certificate };
    certs.push({ name, cert, signedText: txt(m.mkc1Bytes(body)), verifyWith: 'identity', expect: true });
    return cert;
}
const cert = makeCert('certificat valide', { userId: 'user-1', deviceId: 'device-1', mkid, publicKey: msgPublicKey, issuedAt: 1_766_400_000_000 }, fill(32, 0x31));
const forgedCert = (name: string, c: Cert, verifyWith: CertCase['verifyWith'] = 'identity') =>
    certs.push({ name, cert: c, signedText: (() => { try { return txt(m.mkc1Bytes(c)); } catch { return ''; } })(), verifyWith, expect: false, forged: true });
forgedCert('autre identité', cert, 'other');
forgedCert('autre appareil', { ...cert, deviceId: 'device-2' });
forgedCert('autre utilisateur', { ...cert, userId: 'user-2' });
forgedCert('date modifiée', { ...cert, issuedAt: cert.issuedAt + 1 });
forgedCert('mkid ne correspondant pas à la clé', { ...cert, mkid: 'AAAAAAAAAAAAAAAAAAAAAA' });
forgedCert('signature altérée', { ...cert, certificate: toB64((() => { const b = Buffer.from(cert.certificate, 'base64'); b[10]! ^= 1; return new Uint8Array(b); })()) });

// ── Messages ──
const threadKey = fill(32, 0x7c);
const dmKey = fill(32, 0x7d);
const importAes = (raw: Uint8Array) => crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt']);

type MsgCase = {
    name: string; kind: 'm4' | 'd4'; keyHex: string; plaintext: string;
    threadId?: string; senderId: string; recipientId?: string;
    field: string; ciphertext: string; aadText: string; signedText: string;
    expect: 'verified' | 'bad_signature' | 'bad_format' | 'decrypt_fail'; forged?: true;
};
const msgs: MsgCase[] = [];

async function m4Case(name: string, threadId: string, senderId: string, cid: string, rev: number, plaintext: string, iv: Uint8Array, rnd: Uint8Array) {
    const ivB64 = toB64(iv);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: m.m4Aad(threadId, senderId, cid, mkid, rev) as BufferSource }, await importAes(threadKey), new TextEncoder().encode(plaintext)));
    const ciphertext = toB64(ct);
    const signed = m.m4Signed(threadId, senderId, cid, mkid, ivB64, ciphertext, rev);
    queueRandom(rnd);
    const signature = toB64(pqSignWithSeed('ML-DSA-44', msgKeySeed, signed, m.MESSAGE_DOMAIN));
    assertQueuesDrained(name);
    const c: MsgCase = {
        name, kind: 'm4', keyHex: hex(threadKey), plaintext, threadId, senderId,
        field: m.formatM4({ iv: ivB64, clientMsgId: cid, mkid, signature, rev }), ciphertext,
        aadText: txt(m.m4Aad(threadId, senderId, cid, mkid, rev)), signedText: txt(signed), expect: 'verified',
    };
    msgs.push(c);
    return c;
}

async function d4Case(name: string, senderId: string, recipientId: string, cid: string, k: number, rev: number, plaintext: string, iv: Uint8Array, rnd: Uint8Array) {
    const ivB64 = toB64(iv);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: m.d4Aad(senderId, recipientId, cid, k, mkid, rev) as BufferSource }, await importAes(dmKey), new TextEncoder().encode(plaintext)));
    const ciphertext = toB64(ct);
    const signed = m.d4Signed(senderId, recipientId, cid, k, mkid, ivB64, ciphertext, rev);
    queueRandom(rnd);
    const signature = toB64(pqSignWithSeed('ML-DSA-44', msgKeySeed, signed, m.MESSAGE_DOMAIN));
    assertQueuesDrained(name);
    const c: MsgCase = {
        name, kind: 'd4', keyHex: hex(dmKey), plaintext, senderId, recipientId,
        field: m.formatD4({ iv: ivB64, clientMsgId: cid, k, mkid, signature, rev }), ciphertext,
        aadText: txt(m.d4Aad(senderId, recipientId, cid, k, mkid, rev)), signedText: txt(signed), expect: 'verified',
    };
    msgs.push(c);
    return c;
}

const thread = await m4Case('salon, message neuf', '0b5e6a1c-7d2f-4c39-9e1a-3f2b8c4d5e6f', 'user-1', '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 0, 'Bonjour à tous 👋', fill(12, 0x11), fill(32, 0x41));
await m4Case('salon, édition (rev 2)', '0b5e6a1c-7d2f-4c39-9e1a-3f2b8c4d5e6f', 'user-1', '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', 2, 'Bonjour à toutes et à tous', fill(12, 0x12), fill(32, 0x42));
const dm = await d4Case('message privé, clé de conversation v1', 'user-1', 'user-2', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', 1, 0, 'Salut', fill(12, 0x13), fill(32, 0x43));
await d4Case('message privé, clé v4, rev 1', 'user-1', 'user-2', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5e', 4, 1, '', fill(12, 0x14), fill(32, 0x44));

const forgedMsg = (name: string, base: MsgCase, over: Partial<MsgCase>) => msgs.push({ ...base, name, forged: true, ...over });
// Réattribution : un autre expéditeur ; l'AAD ne correspond plus, le déchiffrement échoue.
forgedMsg('salon, expéditeur réattribué', thread, { senderId: 'user-3', expect: 'decrypt_fail' });
forgedMsg('salon, déplacé dans un autre salon', thread, { threadId: '11111111-2222-4333-8444-555555555555', expect: 'decrypt_fail' });
// Révision changée dans le champ : l'AAD ne correspond plus.
forgedMsg('salon, révision changée', thread, { field: thread.field.replace(/\.0$/, '.1'), expect: 'decrypt_fail' });
forgedMsg('salon, signature d’un autre message', thread, { field: thread.field.replace(thread.field.split('.')[4]!, dm.field.split('.')[5]!), expect: 'bad_signature' });
forgedMsg('salon, révision non canonique', thread, { field: thread.field.replace(/\.0$/, '.00'), expect: 'bad_format' });
forgedMsg('salon, champ en trop', thread, { field: thread.field + '.0', expect: 'bad_format' });
forgedMsg('message privé, destinataire changé', dm, { recipientId: 'user-3', expect: 'decrypt_fail' });
forgedMsg('message privé, version de clé changée', dm, { field: dm.field.replace('.1.', '.2.'), expect: 'decrypt_fail' });

const out = {
    description: "E2EE v5 (P1) : certificats mkc1 et messages m4/d4 produits par synco_app (msgV5.ts) avec un aléa figé. Rejoué par synco_api et synco_ai_runtime. Ne pas modifier à la main : bun scripts/e2ee-vectors/generate-msg-v5.ts.",
    domains: { certificate: m.MKC1_DOMAIN, message: m.MESSAGE_DOMAIN },
    keys: {
        identitySeedHex: hex(identitySeed),
        identityPublicKey,
        otherIdentityPublicKey,
        messageKeySeedHex: hex(msgKeySeed),
        messageKeyPublicKey: msgPublicKey,
        mkid,
    },
    certificates: certs,
    messages: msgs,
};

const dir = resolve(outDir);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'msg-v5.json'), JSON.stringify(out, null, 2) + '\n');
console.error(`msg-v5.json : ${certs.length} certificats, ${msgs.length} messages → ${dir}`);
