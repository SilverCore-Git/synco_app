import { beforeEach, describe, expect, mock, test } from 'bun:test';
import vectors from '../../../scripts/e2ee-vectors/key-rotation.json';

const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
}));

const { user, openedOrg } = await import('@/assets/var');
const { KeyEnvelopeError } = await import('./keyEnvelope');
const { KeyChangedError, pinOrCheckKey } = await import('./keyPinning');
const { ChainInvalidError } = await import('./keyChain');
const { clearAllKeyCaches } = await import('./keyCaches');
const { deriveKeyAtVersion, verifyServedKeyEnvelope } = await import('./keyVersions');

const raw = (hex: string): ArrayBuffer => Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16))).buffer as ArrayBuffer;
const aes = (hex: string) => crypto.subtle.importKey('raw', raw(hex), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const toHex = async (k: CryptoKey) => Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', k))).map((x) => x.toString(16).padStart(2, '0')).join('');

const w = vectors.walk;
const ctx = w.ctx as `thread:${string}`;
const e = vectors.rotationEnvelope;

beforeEach(() => {
    store.clear();
    clearAllKeyCaches();
    user.value = { id: 'moi' } as never;
});

describe('chaîne : remontée par les maillons (walk)', () => {
    const page = async (_from: number) => ({ links: w.links, next: null });

    test('K3 → K2 → K1, épinglées au passage', async () => {
        const current = { key: await aes(w.currentKeyHex), version: 3 };
        const k1 = await deriveKeyAtVersion(ctx, current, 1, page);
        expect(await toHex(k1)).toBe((w.expectKeys as Record<string, string>)['1']);
        // Épinglées : la même clé repasse, une autre est refusée.
        await pinOrCheckKey(await aes((w.expectKeys as Record<string, string>)['2']!), ctx, 2);
        await expect(pinOrCheckKey(await aes('00'.repeat(32)), ctx, 1)).rejects.toBeInstanceOf(KeyChangedError);
    });

    test('une chaîne qui contredit une épingle est refusée (KeyChangedError)', async () => {
        await pinOrCheckKey(await aes('11'.repeat(32)), ctx, 2); // épingle K2 « autre »
        const current = { key: await aes(w.currentKeyHex), version: 3 };
        await expect(deriveKeyAtVersion(ctx, current, 1, page)).rejects.toBeInstanceOf(KeyChangedError);
    });

    test('maillon manquant, invalide, ou autre salon : ChainInvalidError', async () => {
        const current = { key: await aes(w.currentKeyHex), version: 3 };
        await expect(deriveKeyAtVersion(ctx, current, 1, async () => ({ links: w.links.slice(0, 1), next: null }))).rejects.toBeInstanceOf(ChainInvalidError);
        await expect(deriveKeyAtVersion(ctx, current, 1, async () => null)).rejects.toBeInstanceOf(ChainInvalidError);
        await expect(deriveKeyAtVersion('thread:autre-salon', current, 1, page)).rejects.toBeInstanceOf(ChainInvalidError);
        // Version demandée plus récente que la courante : jamais.
        await expect(deriveKeyAtVersion(ctx, current, 4, page)).rejects.toBeInstanceOf(ChainInvalidError);
    });

    test('version courante : la clé elle-même, sans requête', async () => {
        const current = { key: await aes(w.currentKeyHex), version: 3 };
        expect(await deriveKeyAtVersion(ctx, current, 3, async () => { throw new Error('aucune requête'); })).toBe(current.key);
    });
});

describe('enveloppe FC4 d\'une version ≥ 2 (§3.4)', () => {
    const creator = e.creatorId;
    const data = { creatorId: creator, commitment: e.commitment, signature: e.signature };
    const key = () => aes(e.keyHex);

    beforeEach(() => {
        // Annuaire local : le créateur est connu avec sa clé de signature (clé du vecteur).
        openedOrg.value = { id: 'o', members: [{ userId: creator, user: { id: creator, publicSignKey: e.creatorSignKey } }] } as never;
    });

    test('enveloppe valide d\'un membre : acceptée', async () => {
        await verifyServedKeyEnvelope(await key(), e.ctx as never, 2, data, [creator, 'moi']);
    });

    test('sans enveloppe en version ≥ 2 : refusée (pas de TOFU)', async () => {
        await expect(verifyServedKeyEnvelope(await key(), e.ctx as never, 2, {}, [creator])).rejects.toMatchObject({ reason: 'untrusted-creator' });
        await expect(verifyServedKeyEnvelope(await key(), e.ctx as never, 2, { creatorId: creator }, [creator])).rejects.toBeInstanceOf(KeyEnvelopeError);
    });

    test('sans enveloppe en version 1 : tolérée (TOFU de FC4)', async () => {
        await verifyServedKeyEnvelope(await key(), e.ctx as never, 1, {}, []);
    });

    test('créateur hors de la liste des membres, ou rt1: : refusés', async () => {
        await expect(verifyServedKeyEnvelope(await key(), e.ctx as never, 2, data, ['quelquun'])).rejects.toMatchObject({ reason: 'untrusted-creator' });
        await expect(verifyServedKeyEnvelope(await key(), e.ctx as never, 2, { ...data, creatorId: 'rt1:deleg' }, ['rt1:deleg'])).rejects.toMatchObject({ reason: 'untrusted-creator' });
    });

    test('clé K3 servie sous l\'enveloppe de K2, ou signature d\'un autre : refusées', async () => {
        const k3 = await aes('63'.repeat(32));
        await expect(verifyServedKeyEnvelope(k3, e.ctx as never, 2, data, [creator])).rejects.toMatchObject({ reason: 'commitment-mismatch' });
        const other = vectors.envelopeCases[2]!;
        openedOrg.value = { id: 'o', members: [{ userId: creator, user: { id: creator, publicSignKey: other.signKey } }] } as never;
        await expect(verifyServedKeyEnvelope(await key(), e.ctx as never, 2, data, [creator])).rejects.toBeInstanceOf(Error);
    });
});

describe('repli par copie d une ancienne version d espace (revue L21c)', () => {
    test('permis seulement sans maillon de la version n + 1 ; chaîne illisible : refusé', async () => {
        const { legacyCopyFallbackAllowed } = await import('./keyVersions');
        const chain = `skc1.${'A'.repeat(80)}`;
        expect(await legacyCopyFallbackAllowed(async () => ({ links: [{ version: 1, chain }], next: null }), 1)).toBe(true);
        expect(await legacyCopyFallbackAllowed(async () => ({ links: [], next: null }), 2)).toBe(true);
        expect(await legacyCopyFallbackAllowed(async () => ({ links: [{ version: 3, chain }, { version: 2, chain }], next: null }), 2)).toBe(false);
        expect(await legacyCopyFallbackAllowed(async () => null, 2)).toBe(false);
        expect(await legacyCopyFallbackAllowed(async () => { throw new Error('réseau'); }, 2)).toBe(false);
    });
});
