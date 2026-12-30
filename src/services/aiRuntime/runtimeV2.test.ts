/**
 * E2EE v5 (P3) : runtime v2 (spéc D37 à D43) côté service — appairage (certificat v2, admin v5), défi v2,
 * délégation `srd2` + mandat v3 (compte v5 et compte v4), refus « runtime à mettre à jour » (D43).
 */
import { beforeEach, describe, expect, test } from 'bun:test';
import { formatPairingCode, formatRuntimeFingerprint, runtimeCertBytes, sha256, toHex, verifyRuntimeCertificate, type RuntimeCertificate } from '@/assets/utils/runtimeCert';
import { openDelegationWrapV2WithSeed, ownerEncKeyFp, verifyMandateVersioned, type DelegationContext } from '@/assets/utils/runtimeDelegation';
import { declarationSignedBytes, parseTd, signTextDeclaration, type TextDeclaration } from '@/assets/utils/agentMessage';
import { verifyIdentitySignature } from '@/assets/utils/identitySig';
import { AiRuntimeError } from './errors';
import { clearDelegationKeys, createDelegation, readVerifiedMandate } from './delegation';
import { previewPairing, pairRuntime } from './pairing';
import { verifyRuntimeForDelegation } from './runtimeTrust';
import { ADMIN, ORG, USER, makeHarness, makePerson, makePersonV5, makeRuntime, makeRuntimeV2 } from './testHarness';

const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof AiRuntimeError ? e.code : `autre:${String(e)}`));
const pairingOf = (fprHex: string) => formatPairingCode(Buffer.from(fprHex, 'hex'));
const deposit = (h: { requests: { method: string; path: string; body: unknown }[] }) =>
    h.requests.find(r => r.method === 'POST' && r.path === `/api/orgs/${ORG}/ai/runtime/delegations`)?.body as Record<string, unknown> | undefined;

beforeEach(() => clearDelegationKeys());

describe('appairage d’un runtime v2 (D38, D39)', () => {
    test('admin v5 : défi v2, certificat v2 signé ML-DSA-87 au domaine synco-e5-rt-cert', async () => {
        const rt = await makeRuntimeV2(null);
        const admin = await makePersonV5(ADMIN);
        const h = await makeHarness({ rt, admin, user: admin });
        h.registry.runtime = null;
        const r = await pairRuntime(h.deps, ORG, rt.url, await pairingOf(rt.fprHex));
        expect(r.fingerprint).toBe(formatRuntimeFingerprint(rt.fprHex));
        expect(rt.challenges).toBe(1);
        const cert = (h.requests.find(q => q.method === 'POST' && q.path === `/api/orgs/${ORG}/ai/runtime`)!.body as { certificate: Record<string, unknown> }).certificate;
        expect(cert.v).toBe(2);
        const parsed: RuntimeCertificate = {
            orgId: ORG, runtimeId: rt.runtimeId, url: rt.url, keys: rt.keys, adminId: ADMIN, issuedAt: cert.issuedAt as number, serial: cert.serial as number,
        };
        expect(runtimeCertBytes(parsed).startsWith('synco-rt-cert-v2|')).toBe(true);
        expect(await verifyRuntimeCertificate(admin.signPub, parsed, String(cert.signature))).toBe(true);
    });

    test('admin v4 : certificat v2 signé ECDSA', async () => {
        const rt = await makeRuntimeV2(null);
        const admin = await makePerson(ADMIN);
        const h = await makeHarness({ rt, admin, user: admin });
        h.registry.runtime = null;
        await pairRuntime(h.deps, ORG, rt.url, await pairingOf(rt.fprHex));
        const cert = (h.requests.find(q => q.method === 'POST' && q.path === `/api/orgs/${ORG}/ai/runtime`)!.body as { certificate: Record<string, unknown> }).certificate;
        expect(cert.v).toBe(2);
        expect(Buffer.from(String(cert.signature), 'base64').length).toBe(64);
    });

    test('admin v5 face à un runtime v1 : runtime_update_required avant tout défi, rien déposé', async () => {
        const rt = await makeRuntime(null);
        const admin = await makePersonV5(ADMIN);
        const h = await makeHarness({ rt, admin, user: admin });
        h.registry.runtime = null;
        expect(await code(previewPairing(h.deps, ORG, rt.url, await pairingOf(rt.fprHex)))).toBe('runtime_update_required');
        expect(rt.challenges).toBe(0);
        expect(h.requests.some(q => q.method === 'POST')).toBe(false);
    });

    test('imposteur sans la kex : défi v2 refusé (challenge_failed)', async () => {
        const rt = await makeRuntimeV2(null);
        rt.impostor = { kex: rt.kex, csk: rt.csk };
        const admin = await makePersonV5(ADMIN);
        const h = await makeHarness({ rt, admin, user: admin });
        h.registry.runtime = null;
        expect(await code(previewPairing(h.deps, ORG, rt.url, await pairingOf(rt.fprHex)))).toBe('challenge_failed');
    });
});

describe('délégation vers un runtime v2 (D40, D41, D43)', () => {
    for (const kind of ['v5', 'v4'] as const) {
        test(`compte ${kind} : srd2 ouvrable par la seule kex, mandat v3 vérifiable, ownerEncKeyFp de sa clé`, async () => {
            const rt = await makeRuntimeV2();
            const user = kind === 'v5' ? await makePersonV5(USER) : await makePerson(USER);
            const h = await makeHarness({ rt, admin: await makePersonV5(ADMIN), user });
            await verifyRuntimeForDelegation(h.deps, ORG, { confirmFirstSeen: true });
            await createDelegation(h.deps, ORG, { mode: 'auto' });
            const b = deposit(h)!;
            expect(Object.keys(b).sort()).toEqual(['delegationId', 'entries', 'exp', 'iat', 'mandateSignature', 'mandateVersion', 'mode', 'ownerEncKeyFp', 'runtimeId', 'scope', 'wrap']);
            expect(b.mandateVersion).toBe(3);
            expect(String(b.wrap).startsWith('srd2.')).toBe(true);
            expect(b.ownerEncKeyFp).toBe(await ownerEncKeyFp(user.rsaPub));
            const ctx: DelegationContext = { userId: USER, orgId: ORG, runtimeId: rt.runtimeId, delegationId: String(b.delegationId), scope: 'org', iat: Number(b.iat), exp: Number(b.exp) };
            const dk = await openDelegationWrapV2WithSeed(ctx, rt.seeds!.kex, rt.keys.kex, String(b.wrap));
            expect(dk.length).toBe(32);
            const served = { mandateVersion: 3, mode: 'auto', ownerEncKeyFp: String(b.ownerEncKeyFp) };
            expect(await verifyMandateVersioned(user.signPub, ctx, rt.fprHex, String(b.wrap), String(b.mandateSignature), served))
                .toEqual({ version: 3, mode: 'auto', ownerEncKeyFp: String(b.ownerEncKeyFp) });
            const verified = await verifyRuntimeForDelegation(h.deps, ORG, { challenge: false });
            expect(verified.generation).toBe(2);
            expect(await readVerifiedMandate(h.deps, ORG, String(b.delegationId), verified)).toEqual({ version: 3, mode: 'auto', ownerEncKeyFp: String(b.ownerEncKeyFp) });
        });
    }

    test('compte v4 : ownerEncKeyFp = empreinte SPKI de sa clé RSA (même valeur que ownerRsaSpkiHex)', async () => {
        const user = await makePerson(USER);
        const spki = new Uint8Array(await crypto.subtle.exportKey('spki', user.rsa.publicKey));
        expect(await ownerEncKeyFp(user.rsaPub)).toBe(toHex(await sha256(spki)));
    });

    test('compte v5 face à un runtime v1 : runtime_update_required, rien déposé', async () => {
        const h = await makeHarness({ user: await makePersonV5(USER) });
        await verifyRuntimeForDelegation(h.deps, ORG, { confirmFirstSeen: true });
        expect(await code(createDelegation(h.deps, ORG, { mode: 'plan' }))).toBe('runtime_update_required');
        expect(deposit(h)).toBeUndefined();
    });

    test('compte v4 face à un runtime v1 : srd1 et mandat v2 inchangés', async () => {
        const h = await makeHarness();
        await verifyRuntimeForDelegation(h.deps, ORG, { confirmFirstSeen: true });
        await createDelegation(h.deps, ORG, { mode: 'plan' });
        const b = deposit(h)!;
        expect(b.mandateVersion).toBe(2);
        expect(String(b.wrap).startsWith('srd1.')).toBe(true);
        expect(b.ownerEncKeyFp).toBeUndefined();
    });
});

describe('déclaration du texte signée par un compte v5 (D29, P3)', () => {
    test('td1 ML-DSA-87 au domaine synco-e5-text-decl : lu par parseTd, vérifié par la clé v5', async () => {
        const user = await makePersonV5(USER);
        const d: TextDeclaration = {
            v: 1, orgId: ORG, userId: USER, planId: 'cm3planexample00000000001', n: 1, kind: 'message.send',
            target: { threadId: 'cm3threadorg000000000001' }, textCommit: 'ab'.repeat(32),
        };
        const td = await signTextDeclaration(user.signer!, d);
        const parsed = parseTd(td)!;
        expect(parsed.signature.length).toBe(4627);
        const b64 = Buffer.from(parsed.signature).toString('base64');
        const bytes = new TextEncoder().encode(declarationSignedBytes(d));
        expect(await verifyIdentitySignature(user.signPub, b64, bytes, 'textDecl')).toBe(true);
        expect(await verifyIdentitySignature(user.signPub, b64, bytes, 'rtMandate')).toBe(false);
        expect(td.length).toBeLessThanOrEqual(8192);
    });
});
