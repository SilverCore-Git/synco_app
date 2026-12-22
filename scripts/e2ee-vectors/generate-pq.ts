/**
 * Vecteurs croisés E2EE v5 (P0) : scellé `pq1`, clés AKP et signatures ML-DSA, produits par le code
 * TS réel (pqKem.ts, pqSig.ts) avec un aléa figé (fixedRandom.ts), rejoués par synco_ai_runtime
 * (crates/synco-e2ee/tests/pq_cross.rs) et synco_api (vérification ML-DSA).
 *
 *   bun scripts/e2ee-vectors/generate-pq.ts <dossier de sortie>   → <dossier>/pq-v5.json
 *
 * Le même fichier est commité ici (scripts/e2ee-vectors/pq-v5.json) : pqCross.test.ts vérifie que la
 * génération est reproductible à l'octet près. Les cas négatifs sont dérivés à la main d'un cas
 * valide (octet modifié, contexte ou version changés) et marqués `forged`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertQueuesDrained, installFixedRandom, queueRandom } from './fixedRandom';

installFixedRandom();

const { sealTo, kemPublicKeyFromSeed, fromB64, toB64, canonicalEncryptionKey } = await import('@/assets/utils/pqKem');
const { pqSignPublicKeyFromSeed, pqSignWithSeed, pqVerify, canonicalPqSignKey } = await import('@/assets/utils/pqSig');

const outDir = process.argv[2];
if (!outDir) {
    console.error('usage : bun scripts/e2ee-vectors/generate-pq.ts <dossier de sortie>');
    process.exit(1);
}

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const fill = (n: number, v: number) => new Uint8Array(n).fill(v);
const seq = (n: number, start: number) => Uint8Array.from({ length: n }, (_, i) => (start + i) & 0xff);

// Graines de test (jamais utilisées ailleurs).
const kemSeed = seq(64, 0x10);
const kemSeedOther = seq(64, 0x60);
const dsa87Seed = fill(32, 0x87);
const dsa44Seed = fill(32, 0x44);

const kemPublicKey = kemPublicKeyFromSeed(kemSeed);
const dsa87PublicKey = pqSignPublicKeyFromSeed('ML-DSA-87', dsa87Seed);
const dsa44PublicKey = pqSignPublicKeyFromSeed('ML-DSA-44', dsa44Seed);

const flipByte = (sealed: string, at: number) => {
    const b = fromB64(sealed.slice(4));
    b[at] ^= 0x01;
    return 'pq1:' + toB64(b);
};
/** Même octets, dernier caractère significatif modifié dans ses bits de remplissage. */
const nonCanonical = (sealed: string) => {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const z = sealed.length - 2;
    return sealed.slice(0, z) + A[A.indexOf(sealed[z]!) ^ 1] + sealed.slice(z + 1);
};

type SealCase = { name: string; rawHex: string; ctx: string; version: number; mHex: string; ivHex: string; sealed: string; openCtx: string; openVersion: number; seed: 'kem' | 'kemOther'; expect: string; forged?: true };
const seals: SealCase[] = [];

async function sealCase(name: string, raw: Uint8Array, ctx: any, version: number, m: Uint8Array, iv: Uint8Array) {
    queueRandom(m, iv);
    const sealed = await sealTo(kemPublicKey, raw, ctx, version);
    assertQueuesDrained(name);
    const base = { rawHex: hex(raw), ctx, version, mHex: hex(m), ivHex: hex(iv), sealed };
    seals.push({ name, ...base, openCtx: ctx, openVersion: version, seed: 'kem', expect: 'ok' });
    return base;
}

const main = await sealCase('clé de salon (32 octets)', fill(32, 0xa1), 'thread:0b5e6a1c-7d2f-4c39-9e1a-3f2b8c4d5e6f', 3, fill(32, 0x01), fill(12, 0x02));
await sealCase('clé d’espace, version 1', fill(32, 0xb2), 'space:ckspace0001', 1, fill(32, 0x03), fill(12, 0x04));
await sealCase('mémoire IA, version 0', fill(32, 0xc3), 'aimem:user-1', 0, fill(32, 0x05), fill(12, 0x06));
await sealCase('clair de 1 octet', fill(1, 0xd4), 'dm:conv-1', 7, fill(32, 0x07), fill(12, 0x08));
await sealCase('clair de 100 octets', seq(100, 0), 'wb:board-1', 2, fill(32, 0x09), fill(12, 0x0a));

const neg = (name: string, sealed: string, over: Partial<SealCase> = {}) =>
    seals.push({ name, ...main, sealed, openCtx: main.ctx, openVersion: main.version, seed: 'kem', expect: 'pq_seal_unusable', forged: true, ...over });
neg('autre contexte', main.sealed, { openCtx: 'thread:autre' });
neg('autre version', main.sealed, { openVersion: 4 });
neg('autre type de contexte, même identifiant', main.sealed, { openCtx: main.ctx.replace('thread:', 'space:') });
neg('autre graine', main.sealed, { seed: 'kemOther' });
neg('chiffré ML-KEM altéré (premier octet)', flipByte(main.sealed, 0));
neg('chiffré ML-KEM altéré (dernier octet)', flipByte(main.sealed, 1567));
neg('IV altéré', flipByte(main.sealed, 1570));
neg('chiffré GCM altéré', flipByte(main.sealed, 1600));
neg('étiquette GCM altérée', flipByte(main.sealed, 1627));
neg('tronqué', main.sealed.slice(0, 2000));
neg('préfixe absent', main.sealed.slice(4));
neg('préfixe pq2', 'pq2:' + main.sealed.slice(4));
neg('base64 non canonique', nonCanonical(main.sealed));

type SigCase = { name: string; alg: 'ML-DSA-87' | 'ML-DSA-44'; messageHex: string; domain: string; rndHex: string; signatureHex: string; verifyDomain: string; verifyMessageHex: string; expected?: 'ML-DSA-87' | 'ML-DSA-44'; expect: 'true' | 'false' | 'key_invalid'; forged?: true };
const sigs: SigCase[] = [];
const msgA = new TextEncoder().encode('synco-e4-identity-transition|user-1|2|old|new|sign');
const msgB = seq(300, 7);

function sigCase(name: string, alg: 'ML-DSA-87' | 'ML-DSA-44', message: Uint8Array, domain: string, rnd: Uint8Array) {
    queueRandom(rnd);
    const sig = pqSignWithSeed(alg, alg === 'ML-DSA-87' ? dsa87Seed : dsa44Seed, message, domain);
    assertQueuesDrained(name);
    const pk = alg === 'ML-DSA-87' ? dsa87PublicKey : dsa44PublicKey;
    if (!pqVerify(pk, sig, message, domain, alg)) throw new Error(`${name} : signature invalide`);
    const c: SigCase = { name, alg, messageHex: hex(message), domain, rndHex: hex(rnd), signatureHex: hex(sig), verifyDomain: domain, verifyMessageHex: hex(message), expected: alg, expect: 'true' };
    sigs.push(c);
    return c;
}
const s87 = sigCase('ML-DSA-87, transition d’identité', 'ML-DSA-87', msgA, 'synco-e5-identity-transition', fill(32, 0x21));
sigCase('ML-DSA-87, message de 300 octets', 'ML-DSA-87', msgB, 'synco-e5-device-cert', fill(32, 0x22));
const s44 = sigCase('ML-DSA-44, message de salon', 'ML-DSA-44', msgA, 'synco-e5-message', fill(32, 0x23));
sigCase('ML-DSA-44, message vide', 'ML-DSA-44', new Uint8Array(0), 'synco-e5-message', fill(32, 0x24));

const flipHex = (h: string, at: number) => {
    const b = Buffer.from(h, 'hex');
    b[at]! ^= 1;
    return b.toString('hex');
};
sigs.push({ ...s87, name: 'ML-DSA-87, autre domaine', verifyDomain: 'synco-e5-device-cert', expect: 'false', forged: true });
sigs.push({ ...s87, name: 'ML-DSA-87, message modifié', verifyMessageHex: hex(msgA.slice(1)), expect: 'false', forged: true });
sigs.push({ ...s87, name: 'ML-DSA-87, signature altérée', signatureHex: flipHex(s87.signatureHex, 100), expect: 'false', forged: true });
sigs.push({ ...s87, name: 'ML-DSA-87, signature tronquée', signatureHex: s87.signatureHex.slice(2), expect: 'false', forged: true });
sigs.push({ ...s44, name: 'ML-DSA-44, niveau 87 exigé', expected: 'ML-DSA-87', expect: 'key_invalid', forged: true });
sigs.push({ ...s44, name: 'ML-DSA-44, autre domaine', verifyDomain: 'synco-e5-identity-transition', expect: 'false', forged: true });

// Formes canoniques : entrée quelconque → forme canonique, ou refus.
const pubOf = (jwk: string) => JSON.parse(jwk).pub as string;
type KeyCase = { name: string; kind: 'encryption' | 'sign'; input: string; canonical?: string; expect: 'ok' | 'key_invalid' };
const keyCases: KeyCase[] = [
    { name: 'ML-KEM-1024 réordonnée, kid ignoré', kind: 'encryption', input: JSON.stringify({ pub: pubOf(kemPublicKey), kid: 'k1', kty: 'AKP', alg: 'ML-KEM-1024' }), expect: 'ok' },
    { name: 'RSA réordonnée', kind: 'encryption', input: '{"n":"sXchDaQebHnPiGvy","e":"AQAB","kty":"RSA","alg":"RSA-OAEP-256"}', expect: 'ok' },
    { name: 'ML-DSA-87 réordonnée', kind: 'sign', input: JSON.stringify({ kty: 'AKP', pub: pubOf(dsa87PublicKey), alg: 'ML-DSA-87' }), expect: 'ok' },
    { name: 'ML-DSA-44 canonique', kind: 'sign', input: dsa44PublicKey, expect: 'ok' },
    { name: 'ML-KEM-768 refusée', kind: 'encryption', input: JSON.stringify({ alg: 'ML-KEM-768', kty: 'AKP', pub: pubOf(kemPublicKey) }), expect: 'key_invalid' },
    { name: 'ML-KEM avec priv refusée', kind: 'encryption', input: JSON.stringify({ alg: 'ML-KEM-1024', kty: 'AKP', pub: pubOf(kemPublicKey), priv: 'AAAA' }), expect: 'key_invalid' },
    { name: 'ML-KEM tronquée refusée', kind: 'encryption', input: JSON.stringify({ alg: 'ML-KEM-1024', kty: 'AKP', pub: pubOf(kemPublicKey).slice(0, -4) }), expect: 'key_invalid' },
    { name: 'ML-KEM base64url avec remplissage refusée', kind: 'encryption', input: JSON.stringify({ alg: 'ML-KEM-1024', kty: 'AKP', pub: pubOf(kemPublicKey) + '=' }), expect: 'key_invalid' },
    { name: 'ML-DSA-65 refusée', kind: 'sign', input: JSON.stringify({ alg: 'ML-DSA-65', kty: 'AKP', pub: pubOf(dsa87PublicKey) }), expect: 'key_invalid' },
    { name: 'ML-DSA-87 annoncée, longueur 44', kind: 'sign', input: JSON.stringify({ alg: 'ML-DSA-87', kty: 'AKP', pub: pubOf(dsa44PublicKey) }), expect: 'key_invalid' },
    { name: 'clé EC en signature (pas ML-DSA)', kind: 'sign', input: '{"crv":"P-256","kty":"EC","x":"a","y":"b"}', expect: 'key_invalid' },
];
for (const c of keyCases) {
    try {
        c.canonical = c.kind === 'encryption' ? canonicalEncryptionKey(c.input) : canonicalPqSignKey(c.input);
        if (c.expect !== 'ok') throw new Error(`${c.name} : acceptée à tort`);
    } catch (e) {
        if (c.expect === 'ok') throw e;
    }
}

const out = {
    description: "E2EE v5 (P0) : scellé pq1, clés AKP et signatures ML-DSA produits par synco_app (pqKem.ts, pqSig.ts) avec un aléa figé. Rejoué par synco_ai_runtime (tests/pq_cross.rs) et synco_api. Ne pas modifier à la main : bun scripts/e2ee-vectors/generate-pq.ts.",
    keys: {
        kemSeedHex: hex(kemSeed),
        kemOtherSeedHex: hex(kemSeedOther),
        kemPublicKey,
        mlDsa87SeedHex: hex(dsa87Seed),
        mlDsa87PublicKey: dsa87PublicKey,
        mlDsa44SeedHex: hex(dsa44Seed),
        mlDsa44PublicKey: dsa44PublicKey,
    },
    seals,
    signatures: sigs,
    canonicalKeys: keyCases,
};

const dir = resolve(outDir);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'pq-v5.json'), JSON.stringify(out, null, 2) + '\n');
console.error(`pq-v5.json : ${seals.length} scellés, ${sigs.length} signatures, ${keyCases.length} clés → ${dir}`);
