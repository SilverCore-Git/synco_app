/**
 * E2EE v5 (P3) : runtime v2 (spéc D37 à D44), vecteurs produits par synco-e2ee
 * (examples/emit_runtime_v2_vectors.rs), copie à l'identique de
 * synco_ai_runtime/crates/synco-e2ee/tests/vectors/runtime-v2-from-rust.json.
 * Le code TS refait les octets signés, vérifie les signatures de la crate (admin v4 et v5, utilisateur v4
 * et v5, csk ML-DSA-87) et ouvre ce qu'un runtime ouvre (défi, srd2) avec les graines.
 */
import { describe, expect, test } from 'bun:test';
import v from './runtime-v2-from-rust.json';
import {
    CHALLENGE_DOMAIN_V2,
    RT_MESSAGE_DOMAIN,
    challengeMacV2,
    challengeTranscriptV2,
    cskVerify,
    formatPairingCode,
    fromB64,
    fromB64u,
    runtimeCertBytes,
    runtimeFingerprint,
    runtimeFingerprintInput,
    runtimeKeyGeneration,
    verifyRuntimeCertificate,
    type ChallengeRequestV2,
    type RuntimeCertificate,
} from '@/assets/utils/runtimeCert';
import {
    delegationWrapContextV2,
    delegationWrapHash,
    mandateBytesV3,
    openDelegationWrapV2WithSeed,
    ownerEncKeyFp,
    verifyMandateVersionedOfflineFromWrapHash,
    verifyRt1Envelope,
    type DelegationContext,
} from '@/assets/utils/runtimeDelegation';
import { kemDecapsulateWithSeed, kemPublicKeyFromSeed } from '@/assets/utils/pqKem';
import { pqSignPublicKeyFromSeed } from '@/assets/utils/pqSig';

const h = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

const keys = { sig: v.runtime.keys.sig, kex: JSON.stringify(v.runtime.keys.kex), csk: JSON.stringify(v.runtime.keys.csk) };
const cert: RuntimeCertificate = {
    orgId: v.certificate.orgId, runtimeId: v.runtime.runtimeId, url: v.certificate.url, keys,
    adminId: v.certificate.adminId, issuedAt: v.certificate.issuedAt, serial: v.certificate.serial,
};
const ctx = v.delegation.context as DelegationContext;

describe('runtime-v2-from-rust.json : clés, empreinte, certificat (D37, D38)', () => {
    test('clés publiques depuis les graines, génération 2', () => {
        expect(kemPublicKeyFromSeed(h(v.runtime.kexSeedHex))).toBe(keys.kex);
        expect(pqSignPublicKeyFromSeed('ML-DSA-87', h(v.runtime.cskSeedHex))).toBe(keys.csk);
        expect(runtimeKeyGeneration(keys)).toBe(2);
    });

    test('empreinte v2 et code d’appairage', async () => {
        expect(runtimeFingerprintInput(v.runtime.runtimeId, keys)).toBe(v.runtime.fprInput);
        const fpr = await runtimeFingerprint(v.runtime.runtimeId, keys);
        expect(hex(fpr)).toBe(v.runtime.fprHex);
        expect(await formatPairingCode(fpr)).toBe(v.runtime.code);
    });

    test('octets du certificat v2, signatures admin v5 (ML-DSA-87) et v4 (ECDSA)', async () => {
        expect(runtimeCertBytes(cert)).toBe(v.certificate.certBytes);
        expect(await verifyRuntimeCertificate(v.certificate.adminV5.publicSignKey, cert, v.certificate.adminV5.signature)).toBe(true);
        expect(await verifyRuntimeCertificate(v.certificate.adminV4.publicSignKey, cert, v.certificate.adminV4.signature)).toBe(true);
        expect(await verifyRuntimeCertificate(v.certificate.adminV5.publicSignKey, cert, v.certificate.adminV4.signature)).toBe(false);
        expect(await verifyRuntimeCertificate(v.certificate.adminV5.publicSignKey, { ...cert, serial: cert.serial + 1 }, v.certificate.adminV5.signature)).toBe(false);
    });
});

describe('runtime-v2-from-rust.json : défi v2 (D39)', () => {
    const req = v.challenge.requestJson as ChallengeRequestV2;

    test('transcript, secret décapsulé par la kex, mac, signature csk', async () => {
        const transcript = await challengeTranscriptV2(req, v.runtime.runtimeId, v.runtime.fprHex);
        expect(transcript).toBe(v.challenge.transcript);
        const shared = kemDecapsulateWithSeed(fromB64u(req.clientCt), h(v.runtime.kexSeedHex));
        expect(hex(shared)).toBe(v.challenge.sharedHex);
        expect(await challengeMacV2(shared, transcript)).toBe(v.challenge.mac);
        expect(await cskVerify(keys.csk, transcript, fromB64u(v.challenge.sig), CHALLENGE_DOMAIN_V2)).toBe(true);
        expect(await cskVerify(keys.csk, transcript, fromB64u(v.challenge.sig), RT_MESSAGE_DOMAIN)).toBe(false);
    });
});

describe('runtime-v2-from-rust.json : srd2, mandat v3 (D40, D41)', () => {
    test('contexte srd2 et ouverture par la graine kex', async () => {
        expect(delegationWrapContextV2(ctx, keys.kex)).toBe(v.delegation.wrapContext);
        expect(hex(await openDelegationWrapV2WithSeed(ctx, h(v.runtime.kexSeedHex), keys.kex, v.delegation.wrap))).toBe(v.delegation.dkHex);
        expect(await delegationWrapHash(v.delegation.wrap)).toBe(v.delegation.wrapHash);
        await expect(openDelegationWrapV2WithSeed({ ...ctx, exp: ctx.exp + 1 }, h(v.runtime.kexSeedHex), keys.kex, v.delegation.wrap)).rejects.toThrow('delegation_unusable');
    });

    test('ownerEncKeyFp, octets v3, signatures utilisateur v5 et v4', async () => {
        expect(await ownerEncKeyFp(v.mandate.ownerEncKey)).toBe(v.mandate.ownerEncKeyFp);
        const mode = v.mandate.mode as 'auto';
        expect(mandateBytesV3(ctx, v.runtime.fprHex, v.delegation.wrapHash, v.mandate.ownerEncKeyFp, mode)).toBe(v.mandate.mandateBytes);
        const served = { mandateVersion: 3, mode, ownerEncKeyFp: v.mandate.ownerEncKeyFp };
        for (const u of [v.mandate.userV5, v.mandate.userV4]) {
            expect(await verifyMandateVersionedOfflineFromWrapHash(u.publicSignKey, ctx, v.runtime.fprHex, v.delegation.wrapHash, u.signature, served))
                .toEqual({ version: 3, mode: 'auto', ownerEncKeyFp: v.mandate.ownerEncKeyFp });
        }
        await expect(verifyMandateVersionedOfflineFromWrapHash(v.mandate.userV5.publicSignKey, ctx, v.runtime.fprHex, v.delegation.wrapHash, v.mandate.userV5.signature, { ...served, mode: 'plan' }))
            .rejects.toThrow('delegation_unusable');
        // Un compte v5 ne signe jamais un mandat v1 / v2 (D43) : refusé même avec des octets cohérents.
        await expect(verifyMandateVersionedOfflineFromWrapHash(v.mandate.userV5.publicSignKey, ctx, v.runtime.fprHex, v.delegation.wrapHash, v.mandate.userV5.signature, { mandateVersion: 2, mode, ownerRsaSpkiHex: v.mandate.ownerEncKeyFp }))
            .rejects.toThrow('delegation_unusable');
    });
});

describe('runtime-v2-from-rust.json : rt1 et m3 signés par la csk ML-DSA-87 (D42, D44)', () => {
    test('enveloppe rt1 vérifiée, autre version refusée', async () => {
        const raw = h(v.rt1.keyHex).buffer as ArrayBuffer;
        const envelope = { ctx: v.rt1.ctx as `thread:${string}`, version: v.rt1.version, commitment: v.rt1.commitment, signature: v.rt1.signature };
        await verifyRt1Envelope(keys.csk, raw, envelope, v.rt1.delegationId);
        await expect(verifyRt1Envelope(keys.csk, raw, envelope, 'autre-delegation')).rejects.toThrow('key_bad_signature');
    });

    test('signature du message m3 au domaine synco-e5-rt-message', async () => {
        expect(v.message.domain).toBe(RT_MESSAGE_DOMAIN);
        const sig = fromB64(v.message.signature);
        expect(await cskVerify(keys.csk, v.message.signedBytes, sig, RT_MESSAGE_DOMAIN)).toBe(true);
        expect(await cskVerify(keys.csk, v.message.signedBytes, sig, 'synco-e5-rt-entry')).toBe(false);
        expect(await cskVerify(keys.csk, `${v.message.signedBytes}x`, sig, RT_MESSAGE_DOMAIN)).toBe(false);
    });
});

