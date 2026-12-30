import { describe, expect, test } from 'bun:test';
import { signRt1Envelope } from '@/assets/utils/runtimeDelegation';
import { createRt1EnvelopeVerifier } from './rt1VerifierInstall';
import type { CheckedDelegation } from './rt1MessageVerifier';

/** Clé de salon créée par le runtime : son enveloppe n'est admise que sous une délégation vérifiée d'un membre du salon. */
const ec = () => crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const csk = await ec();
const other = await ec();
const rawKey = crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer;
const ctx = 'thread:t1' as const;
const checked = async (patch: Partial<CheckedDelegation> = {}): Promise<CheckedDelegation> => ({
    delegationId: 'd1', userId: 'alice', orgId: 'o1', runtimeId: 'r1',
    mandate: { version: 2, mode: 'auto', ownerRsaSpkiHex: null },
    csk: JSON.stringify(await crypto.subtle.exportKey('jwk', csk.publicKey)), ...patch,
});
const input = async (signer = csk.privateKey) => ({ delegationId: 'd1', ctx, version: 1, rawKey, memberIds: ['alice', 'moi'], ...await signRt1Envelope(signer, rawKey, ctx, 1, 'd1') });
const verifier = (d: CheckedDelegation | null, org: string | null = 'o1', production = true) => createRt1EnvelopeVerifier(async () => d, () => org, production);

describe('enveloppe rt1 d’une clé de salon', () => {
    test('légitime : délégation automatique d’un membre', async () => {
        expect(await verifier(await checked())(await input())).toBe(true);
    });

    test('délégation invalide, d’un non-membre, sans org ouverte, en mode plan ou mandat v1 : refusée', async () => {
        expect(await verifier(null)(await input())).toBe(false);
        expect(await verifier(await checked({ userId: 'mallory' }))(await input())).toBe(false);
        expect(await verifier(await checked(), null)(await input())).toBe(false);
        expect(await verifier(await checked({ mandate: { version: 2, mode: 'plan', ownerRsaSpkiHex: null } }))(await input())).toBe(false);
        expect(await verifier(await checked({ mandate: { version: 1, mode: 'auto', ownerRsaSpkiHex: null } }))(await input())).toBe(false);
    });

    test('signature d’une autre clé, ou autre clé de salon : refusée', async () => {
        await expect(verifier(await checked())(await input(other.privateKey))).rejects.toThrow();
        await expect(verifier(await checked())({ ...await input(), rawKey: new ArrayBuffer(32) })).rejects.toThrow();
    });
});
