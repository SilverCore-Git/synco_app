import { beforeEach, describe, expect, mock, test } from 'bun:test';

/** Lien entre la clé de chiffrement et la clé de signature d'un contact : sans lui, aucun changement silencieux. */
const store = new Map<string, unknown>();
mock.module('idb-keyval', () => ({
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    keys: async () => [...store.keys()],
}));
let transitions: unknown[] = [];
mock.module('@/assets/utils/sfetch', () => ({ default: async () => new Response(JSON.stringify(transitions)) }));

const { user, openedOrg } = await import('@/assets/var');
const c = await import('./crypto');
const kt = await import('./keyTrust');
const { signIdentityTransition } = await import('./e2eeV4');
const { identityCodeWith } = await import('./identityCode');

const jwk = async (k: CryptoKey) => JSON.stringify(await crypto.subtle.exportKey('jwk', k));
const identity = async () => {
    const r = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const s = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    return { pub: await jwk(r.publicKey), sign: await jwk(s.publicKey), r, s };
};
type Id = Awaited<ReturnType<typeof identity>>;
const [me, alice, alice2, evil] = await Promise.all([identity(), identity(), identity(), identity()]) as [Id, Id, Id, Id];

let A = '';
const serve = (pub: string, sign: string | null) => { openedOrg.value = { id: 'o', members: [{ userId: A, user: { id: A, publicKey: pub, publicSignKey: sign } }], spaces: [] } as never; };
const transition = (from: Id, to: { pub: string; sign: string }) => signIdentityTransition(from.s.privateKey, A, 0, from.sign, to.pub, to.sign);
const signedBy = (id: Id) => async (k: string) => kt.canonicalEcJwk(k) === kt.canonicalEcJwk(id.sign);

beforeEach(() => {
    store.clear();
    transitions = [];
    kt.forgetCachedTransitions();
    kt.keyTrustAlerts.value = [];
    kt.keyTrustPanel.value = null;
    kt.hiddenKeyAlerts.value = new Set();
    A = `a-${crypto.randomUUID()}`;
    user.value = { id: 'moi', publicKey: me.pub, publicSignKey: me.sign } as never;
    c.privateKey.value = me.r.privateKey;
    c.privateSignKey.value = me.s.privateKey;
    serve(alice.pub, alice.sign);
});

describe('contact dont les deux clés n’ont pas été vues ensemble', () => {
    test('une transition ne remplace pas sa clé de chiffrement : refus et alerte', async () => {
        serve(alice.pub, null);
        await kt.requireTrustedKey(A, alice.pub);
        await kt.requireTrustedSignKey(A, evil.sign);
        transitions = [await transition(evil, evil)];
        await expect(kt.requireTrustedKey(A, evil.pub)).rejects.toBeInstanceOf(kt.UntrustedKeyError);
        expect(await kt.isVerifiedKey(A, evil.pub)).toBe(false);
        expect(await kt.checkKeyTrust(A, alice.pub)).toBe('match');
        expect(kt.keyTrustAlerts.value).toMatchObject([{ userId: A, reason: 'unproven' }]);
        // Une ligne dans la conversation, jamais une fenêtre qui s'ouvre d'elle-même.
        expect(kt.keyTrustPanel.value).toBeNull();
    });

    test('ni par le détour de la clé de signature (message reçu)', async () => {
        serve(alice.pub, null);
        await kt.requireTrustedKey(A, alice.pub);
        await kt.requireTrustedSignKey(A, alice.sign);
        transitions = [await transition(alice, { pub: evil.pub, sign: alice2.sign })];
        await kt.requireTrustedSignKey(A, alice2.sign);
        expect(await kt.checkKeyTrust(A, alice.pub)).toBe('match');
        expect(await kt.checkKeyTrust(A, evil.pub)).toBe('changed');
    });

    test('une autre clé que celle vue au premier contact ne crée pas de lien', async () => {
        serve(alice.pub, evil.sign);
        await kt.requireTrustedSignKey(A, evil.sign);
        await expect(kt.requireTrustedKey(A, alice2.pub)).rejects.toBeInstanceOf(kt.UntrustedKeyError);
        // Appareil qui l'avait déjà épinglée avant cette règle : toujours pas de lien.
        store.set(`trusted-pubkey:moi:${A}`, kt.canonicalRsaJwk(alice2.pub));
        transitions = [await transition(evil, evil)];
        await expect(kt.requireTrustedKey(A, evil.pub)).rejects.toBeInstanceOf(kt.UntrustedKeyError);
    });

    test('contact épinglé avant cette règle : alerte, puis validation, puis plus d’alerte', async () => {
        store.set(`trusted-pubkey:moi:${A}`, kt.canonicalRsaJwk(alice.pub));
        store.set(`trusted-signkey:moi:${A}`, kt.canonicalEcJwk(alice.sign));
        transitions = [await transition(alice, alice2)];
        serve(alice2.pub, alice2.sign);
        await expect(kt.requireTrustedKey(A, alice2.pub)).rejects.toBeInstanceOf(kt.UntrustedKeyError);
        const alert = kt.keyTrustAlerts.value[0]!;
        await kt.trustVerifiedIdentity(A, alert.publicKey, alert.publicSignKey);
        expect(await kt.requireTrustedKey(A, alice2.pub)).toBe(alice2.pub);
        expect(await kt.checkIdentity(A, alice2.pub, alice2.sign)).toEqual({ state: 'match', verified: true });
    });
});

describe('contact lié', () => {
    test('légitime : renouvellement signé accepté sans alerte, et encore le suivant', async () => {
        await kt.requireTrustedKey(A, alice.pub);
        await kt.requireTrustedSignKey(A, alice.sign);
        transitions = [await transition(alice, alice2)];
        expect(await kt.requireTrustedKey(A, alice2.pub)).toBe(alice2.pub);
        kt.forgetCachedTransitions();
        transitions = [transitions[0], await signIdentityTransition(alice2.s.privateKey, A, 1, alice2.sign, evil.pub, evil.sign)];
        expect(await kt.requireTrustedKey(A, evil.pub)).toBe(evil.pub);
        expect(kt.keyTrustAlerts.value).toHaveLength(0);
    });

    test('légitime : la clé de signature vue d’abord, celle de chiffrement ensuite', async () => {
        await kt.requireTrustedSignKey(A, alice.sign);
        // Vue, pas épinglée : le contrôle strict des envois de fond ne la tient pas pour vérifiée.
        expect(await kt.isVerifiedKey(A, alice.pub)).toBe(false);
        await kt.requireTrustedKey(A, alice.pub);
        transitions = [await transition(alice, alice2)];
        expect(await kt.requireTrustedKey(A, alice2.pub)).toBe(alice2.pub);
    });

    test('un renouvellement accepté n’hérite pas de la vérification à la main', async () => {
        await kt.trustVerifiedIdentity(A, alice.pub, alice.sign);
        transitions = [await transition(alice, alice2)];
        expect(await kt.checkIdentity(A, alice2.pub, alice2.sign)).toEqual({ state: 'match', verified: false });
    });
});

describe('validation à la main', () => {
    test('une ancienne clé de signature jamais prouvée ne vaut plus que pour la lecture', async () => {
        serve(alice.pub, null);
        await kt.requireTrustedKey(A, alice.pub);
        await kt.requireTrustedSignKey(A, evil.sign);
        await kt.trustVerifiedIdentity(A, alice.pub, alice.sign);
        expect(await kt.verifyWithSignKeys(A, alice.sign, signedBy(alice))).toBe('trusted');
        expect(await kt.verifyWithSignKeys(A, alice.sign, signedBy(evil))).toBe('history');
    });

    test('ligne masquée : l’alerte reste, une seule fois, et rien n’est transmis', async () => {
        await kt.requireTrustedKey(A, alice.pub);
        await expect(kt.requireTrustedKey(A, evil.pub)).rejects.toThrow();
        kt.hideKeyAlerts([A]);
        await expect(kt.requireTrustedKey(A, evil.pub)).rejects.toThrow();
        expect(kt.keyTrustAlerts.value).toHaveLength(1);
        expect(kt.hiddenKeyAlerts.value.has(A)).toBe(true);
    });

    describe('message signé par une clé que rien ne relie à la clé connue', () => {
        const known = async () => { await kt.requireTrustedKey(A, alice.pub); await kt.requireTrustedSignKey(A, alice.sign); serve(evil.pub, evil.sign); };

        test('refusé et signalé ; après comparaison du code, accepté', async () => {
            await known();
            await expect(kt.verifyWithSignKeys(A, evil.sign, signedBy(evil))).rejects.toBeInstanceOf(kt.UntrustedKeyError);
            const [alert] = kt.keyTrustAlerts.value;
            expect(alert).toMatchObject({ userId: A, reason: 'changed' });
            const before = kt.identityTrustRevision.value;
            await kt.trustVerifiedIdentity(A, alert!.publicKey, alert!.publicSignKey);
            expect(kt.identityTrustRevision.value).toBe(before + 1);
            expect(await kt.verifyWithSignKeys(A, evil.sign, signedBy(evil))).toBe('trusted');
            expect(await kt.requireTrustedKey(A, evil.pub)).toBe(evil.pub);
        });

        test('un ancien message, signé par la clé connue, ne signale rien', async () => {
            await known();
            expect(await kt.verifyWithSignKeys(A, evil.sign, signedBy(alice))).toBe('trusted');
            expect(kt.keyTrustAlerts.value).toEqual([]);
        });
    });
});

describe('code de sécurité', () => {
    test('identique pour les deux personnes ; une seule clé remplacée le change', async () => {
        const [m, a] = [{ publicKey: me.pub, publicSignKey: me.sign }, { publicKey: alice.pub, publicSignKey: alice.sign }];
        const code = await kt.identityCode(m, a);
        expect(await kt.identityCode(a, m)).toBe(code);
        expect(await kt.identityCode(m, { ...a, publicSignKey: evil.sign })).not.toBe(code);
        expect(await kt.identityCode({ ...m, publicKey: evil.pub }, a)).not.toBe(code);
        expect(await identityCodeWith(a)).toBe(code);
    });

    test('aucun code si le serveur sert une fausse clé à la place de la mienne', async () => {
        const a = { publicKey: alice.pub, publicSignKey: alice.sign };
        user.value = { id: 'moi', publicKey: me.pub, publicSignKey: evil.sign } as never;
        await expect(identityCodeWith(a)).rejects.toThrow();
        user.value = { id: 'moi', publicKey: evil.pub, publicSignKey: me.sign } as never;
        await expect(identityCodeWith(a)).rejects.toThrow();
    });
});
