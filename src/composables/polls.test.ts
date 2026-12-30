import { describe, expect, test } from 'bun:test';
import { dmPollKey, draftProblem, encryptLabels, findSameLabel, isPollMessage, isPollOpen, nextSelection, optionPercent, type PollDraft } from './polls';
import { formatD4, formatD5 } from '@/assets/utils/msgV5';
import { privateKey } from '@/assets/utils/crypto';
import { user } from '@/assets/var';
import type { DMMessage, Message, User } from '@/types/types';

describe('nextSelection', () => {
    test('choix unique : remplace, un second clic retire', () => {
        expect(nextSelection([], 'a', false)).toEqual(['a']);
        expect(nextSelection(['a'], 'b', false)).toEqual(['b']);
        expect(nextSelection(['a'], 'a', false)).toEqual([]);
    });
    test('vote multiple : ajoute ou retire', () => {
        expect(nextSelection(['a'], 'b', true)).toEqual(['a', 'b']);
        expect(nextSelection(['a', 'b'], 'a', true)).toEqual(['b']);
    });
});

test('optionPercent : sur les votants distincts, 0 sans vote', () => {
    expect(optionPercent(0, 0)).toBe(0);
    expect(optionPercent(1, 3)).toBe(33);
    expect(optionPercent(3, 3)).toBe(100);
});

test('isPollOpen', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(isPollOpen({ closedAt: null, endsAt: null }, now)).toBe(true);
    expect(isPollOpen({ closedAt: '2026-12-22T11:00:00Z', endsAt: null }, now)).toBe(false);
    expect(isPollOpen({ closedAt: null, endsAt: '2026-12-22T12:00:00Z' }, now)).toBe(false);
    expect(isPollOpen({ closedAt: null, endsAt: '2026-12-22T12:01:00Z' }, now)).toBe(true);
});

test('isPollMessage : salon (isPoll) et MP (type poll)', () => {
    expect(isPollMessage({ isPoll: true } as Message)).toBe(true);
    expect(isPollMessage({ isPoll: false } as Message)).toBe(false);
    expect(isPollMessage({ type: 'poll' } as DMMessage)).toBe(true);
    expect(isPollMessage({ type: 'text' } as DMMessage)).toBe(false);
});

test('findSameLabel : casse et espaces ignorés', () => {
    const labels = new Map([['a', 'Mardi soir'], ['b', 'Jeudi']]);
    expect(findSameLabel(labels, '  mardi   SOIR ')).toBe('a');
    expect(findSameLabel(labels, 'Vendredi')).toBeUndefined();
});

describe('draftProblem', () => {
    const base: PollDraft = { question: 'Quand ?', options: ['Lundi', 'Mardi'], anonymous: false, multipleChoice: false, allowOther: false, endsAt: null };
    const now = Date.parse('2026-12-22T12:00:00Z');
    test('brouillon valide', () => expect(draftProblem(base, now)).toBeNull());
    test('question vide', () => expect(draftProblem({ ...base, question: '  ' }, now)).not.toBeNull());
    test('moins de deux options remplies', () => expect(draftProblem({ ...base, options: ['Lundi', ' '] }, now)).not.toBeNull());
    test('doublon', () => expect(draftProblem({ ...base, options: ['Lundi', 'lundi'] }, now)).not.toBeNull());
    test('fin passée', () => expect(draftProblem({ ...base, endsAt: new Date(now - 1000) }, now)).not.toBeNull());
});

test('encryptLabels : chiffré déchiffrable avec la même clé, IV distincts', async () => {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const [a, b] = await encryptLabels(['Oui', 'Oui'], key);
    expect(a!.iv).not.toBe(b!.iv);
    const clear = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: Uint8Array.from(atob(a!.iv), c => c.charCodeAt(0)) },
        key,
        Uint8Array.from(atob(a!.label), c => c.charCodeAt(0)),
    );
    expect(new TextDecoder().decode(clear)).toBe('Oui');
});

describe('dmPollKey', () => {
    const raw = async (k: CryptoKey) => Buffer.from(await crypto.subtle.exportKey('raw', k)).toString('hex');
    const zeros = (n: number) => Buffer.alloc(n).toString('base64');
    const v5 = { iv: zeros(12), clientMsgId: 'cid-1', k: 3, mkid: 'A'.repeat(22), signature: zeros(2420), rev: 0 };

    test('MP v5 (d4, d5) : clé de conversation à la version citée, sans clé privée RSA', async () => {
        const asked: number[] = [];
        const conv = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        for (const nonce of [formatD4(v5), formatD5({ ...v5, author: 'ai' })]) {
            const key = await dmPollKey({ senderId: 'alice', recipientId: 'bob', nonce }, async (k) => { asked.push(k); return conv; });
            expect(await raw(key)).toBe(await raw(conv));
        }
        expect(asked).toEqual([3, 3]);
    });

    test('MP antérieur : clé AES du message, ma copie si je suis l\'auteur', async () => {
        const rsa = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, false, ['encrypt', 'decrypt']);
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        const wrapped = Buffer.from(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa.publicKey, bytes)).toString('base64');
        const [savedUser, savedKey] = [user.value, privateKey.value];
        user.value = { id: 'alice' } as User;
        privateKey.value = rsa.privateKey;
        try {
            const never = async () => { throw new Error('clé de conversation demandée'); };
            const key = await dmPollKey({ senderId: 'alice', recipientId: 'bob', nonce: 'd2.AAEC.cid.sig', selfEncryptedAesKey: wrapped }, never);
            const iv = new Uint8Array(12);
            const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new Uint8Array([7]));
            const same = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);
            expect([...new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, same, ct))]).toEqual([7]);
            await expect(dmPollKey({ senderId: 'alice', recipientId: 'bob', nonce: 'd2.AAEC.cid.sig' }, never)).rejects.toBeDefined();
        } finally {
            user.value = savedUser;
            privateKey.value = savedKey;
        }
    });
});
