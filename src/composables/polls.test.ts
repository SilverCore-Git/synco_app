import { describe, expect, test } from 'bun:test';
import { draftProblem, encryptLabels, findSameLabel, isPollMessage, isPollOpen, nextSelection, optionPercent, type PollDraft } from './polls';
import type { DMMessage, Message } from '@/types/types';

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
