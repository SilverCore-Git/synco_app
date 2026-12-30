import { describe, expect, test } from 'bun:test';
import { NoRotationError, RotationClaimedError, RotationLostError, pickBackgroundRotations, rotateKey, runRotationQueue, type RotationDeps, type RotationProgress } from './keyRotation';
import { openKeyChainLink } from './keyChain';

/**
 * Service de renouvellement (14 §4.3–§4.5) contre une API simulée : pagination de 500, copies ≤ 500 par requête, progression en
 * une ligne (jamais par membre), maillon qui rouvre l'ancienne clé, enveloppe signée sur la version n.
 */

const aes = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

function fakeApi(opts: { members: number; claim?: { status: number; body?: unknown }; commitStatus?: number; copiesStatus?: number }) {
    const members = Array.from({ length: opts.members }, (_, i) => ({ userId: `u${String(i).padStart(5, '0')}`, publicKey: `pk${i}` }));
    const log: Array<{ path: string; body?: any }> = [];
    const deps: RotationDeps = {
        api: {
            async request(method, path, body) {
                log.push({ path: `${method} ${path}`, body });
                if (path.endsWith('/claim')) return opts.claim ?? { status: 200, body: { rotationId: 'r1', epoch: 1, fromVersion: 1, toVersion: 2, claimExpiresAt: 'x', recipientCount: members.length } };
                if (path.includes('/recipients')) {
                    const cursor = new URL(`http://x${path}`).searchParams.get('cursor');
                    const start = cursor ? members.findIndex((m) => m.userId > cursor) : 0;
                    const page = members.slice(start, start + 500);
                    return { status: 200, body: { recipients: page, next: page.length === 500 ? page[499]!.userId : null } };
                }
                if (path.endsWith('/copies')) return { status: opts.copiesStatus ?? 201, body: { staged: body.copies.length } };
                if (path.endsWith('/commit')) return { status: opts.commitStatus ?? 200, body: { version: 2 } };
                return { status: 404, body: null };
            },
        },
        crypto: {
            generate: async () => aes(),
            sealFor: async (_k, _key, userId) => `sealed-${userId}`,
            signEnvelope: async (_key, ctx, version) => ({ commitment: `c-${ctx}-${version}`, signature: 's' }),
            exportRaw: (key) => crypto.subtle.exportKey('raw', key),
        },
        recipients: { isShown: async () => true, isFirstSeen: async () => false, noteGrants: async () => {} },
    };
    return { deps, log, members };
}

describe('rotateKey', () => {
    test('1 200 destinataires : trois pages de 500 au plus, une ligne de progression, maillon qui rouvre K1', async () => {
        const { deps, log } = fakeApi({ members: 1200 });
        const current = { key: await aes(), version: 1 };
        const progress: RotationProgress[] = [];
        const r = await rotateKey('thread', 'cm3thread', current, { selfId: 'u00007', onProgress: (p) => progress.push(p) }, deps);
        expect(r.version).toBe(2);
        expect(r.ownEncryptedKey).toBe('sealed-u00007');
        const copies = log.filter((l) => l.path.endsWith('/copies'));
        expect(copies.map((c) => c.body.copies.length)).toEqual([500, 500, 200]);
        expect(copies.every((c) => c.body.epoch === 1)).toBe(true);
        expect(progress.at(-1)).toEqual({ done: 1200, total: 1200 });
        // Progression : un seul objet { done, total } par évènement, jamais de liste de membres.
        expect(progress.every((p) => Object.keys(p).sort().join() === 'done,total')).toBe(true);
        // Le maillon déposé rouvre K1 depuis K2, pour ce salon et la version 2.
        const commit = log.find((l) => l.path.endsWith('/commit'))!.body;
        expect(commit).toMatchObject({ epoch: 1, commitment: 'c-thread:cm3thread-2' });
        const opened = await openKeyChainLink(r.key, 'thread:cm3thread', 2, commit.chain);
        expect(new Uint8Array(opened)).toEqual(new Uint8Array(await crypto.subtle.exportKey('raw', current.key)));
        await expect(openKeyChainLink(r.key, 'thread:autre', 2, commit.chain)).rejects.toBeDefined();
    });

    test('bail tenu par un autre : RotationClaimedError avec retryAfter, rien n\'est déposé', async () => {
        const { deps, log } = fakeApi({ members: 3, claim: { status: 409, body: { error: 'rotation_claimed', retryAfter: 42 } } });
        await expect(rotateKey('space', 's1', { key: await aes(), version: 1 }, { selfId: 'u' }, deps)).rejects.toMatchObject({ retryAfter: 42 });
        expect(log.filter((l) => l.path.includes('/copies'))).toHaveLength(0);
        await expect(rotateKey('space', 's1', { key: await aes(), version: 1 }, { selfId: 'u' }, deps)).rejects.toBeInstanceOf(RotationClaimedError);
    });

    test('aucune rotation exigée : NoRotationError ; version détenue ≠ version du bail : refus sans écriture', async () => {
        const none = fakeApi({ members: 1, claim: { status: 404, body: { error: 'no_rotation' } } });
        await expect(rotateKey('thread', 't', { key: await aes(), version: 1 }, { selfId: 'u' }, none.deps)).rejects.toBeInstanceOf(NoRotationError);
        const ok = fakeApi({ members: 1 });
        await expect(rotateKey('thread', 't', { key: await aes(), version: 3 }, { selfId: 'u' }, ok.deps)).rejects.toMatchObject({ code: 'version_mismatch' });
        expect(ok.log.filter((l) => l.path.includes('/copies'))).toHaveLength(0);
    });

    test('époque perdue au dépôt ou au commit : RotationLostError', async () => {
        const a = fakeApi({ members: 2, copiesStatus: 409 });
        await expect(rotateKey('thread', 't', { key: await aes(), version: 1 }, { selfId: 'u' }, a.deps)).rejects.toBeInstanceOf(RotationLostError);
        const b = fakeApi({ members: 2, commitStatus: 409 });
        await expect(rotateKey('thread', 't', { key: await aes(), version: 1 }, { selfId: 'u' }, b.deps)).rejects.toBeInstanceOf(RotationLostError);
    });

    test('un destinataire dont la clé n\'est pas vérifiable arrête la rotation (rien n\'est commité)', async () => {
        const { deps, log } = fakeApi({ members: 3 });
        deps.crypto.sealFor = async (_k, _key, userId) => { if (userId === 'u00001') throw new Error('clé publique non vérifiée'); return 'x'; };
        await expect(rotateKey('thread', 't', { key: await aes(), version: 1 }, { selfId: 'u' }, deps)).rejects.toThrow('non vérifiée');
        expect(log.filter((l) => l.path.endsWith('/commit'))).toHaveLength(0);
    });
});

describe('runRotationQueue (D1 = C)', () => {
    test('une rotation à la fois, dans l\'ordre ; passées si prises ou faites ; progression par ressource', async () => {
        const order: string[] = [];
        const seen: Array<[number, number]> = [];
        let running = 0;
        const r = await runRotationQueue(
            [{ kind: 'space', ref: 's1' }, { kind: 'thread', ref: 't1' }, { kind: 'thread', ref: 't2' }, { kind: 'thread', ref: 't3' }],
            async (item) => {
                running += 1;
                expect(running).toBe(1);
                order.push(item.ref);
                await Promise.resolve();
                running -= 1;
                if (item.ref === 't1') throw new NoRotationError();
                if (item.ref === 't2') throw new RotationClaimedError(5);
                if (item.ref === 't3') throw new Error('réseau');
            },
            (done, total) => seen.push([done, total]),
        );
        expect(order).toEqual(['s1', 't1', 't2', 't3']);
        expect(r).toEqual({ done: 1, skipped: 2, failed: 1 });
        expect(seen).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
    });
});

describe('rotations d\'arrière-plan (E2EE v5, D14)', () => {
    const pending = [
        { kind: 'thread' as const, ref: 'urgent', fromVersion: 1 },
        ...Array.from({ length: 20 }, (_, i) => ({ kind: 'thread' as const, ref: `t${i}`, fromVersion: 1, background: true as const })),
    ];

    test('quelques-unes seulement, jamais une rotation urgente, sans doublon', () => {
        const mine = pickBackgroundRotations(pending);
        expect(mine.length).toBe(5);
        expect(new Set(mine.map((p) => p.ref)).size).toBe(5);
        expect(mine.some((p) => p.ref === 'urgent')).toBe(false);
    });

    test('deux appareils ne prennent pas les mêmes', () => {
        const first = pickBackgroundRotations(pending, 5, () => 0).map((p) => p.ref);
        const second = pickBackgroundRotations(pending, 5, () => 0.999).map((p) => p.ref);
        expect(first).not.toEqual(second);
    });
});
