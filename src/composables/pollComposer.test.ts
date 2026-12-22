import { describe, expect, test } from 'bun:test';
import { buildPollDraft, defaultCustomEnd, defaultPollState, parsePollState, pollEndsAt, pollStateDirty, type PollComposerState } from './pollComposer';

const NOW = new Date('2026-12-22T10:20:00').getTime();
const state = (o: Partial<PollComposerState> = {}): PollComposerState => ({ ...defaultPollState(NOW), options: ['Lundi', 'Mardi'], ...o });

describe('pollEndsAt', () => {
    test('aucune fin, raccourcis', () => {
        expect(pollEndsAt(state(), NOW)).toBeNull();
        expect(pollEndsAt(state({ ending: '24h' }), NOW)!.getTime()).toBe(NOW + 24 * 3600_000);
        expect(pollEndsAt(state({ ending: '1w' }), NOW)!.getTime()).toBe(NOW + 7 * 24 * 3600_000);
    });
    test('personnalisée, complète ou non', () => {
        expect(pollEndsAt(state({ ending: 'custom', customDate: '2026-12-24', customTime: '18:00' }), NOW)!.getTime())
            .toBe(new Date('2026-12-24T18:00').getTime());
        expect(pollEndsAt(state({ ending: 'custom', customDate: '', customTime: '18:00' }), NOW)).toBeUndefined();
    });
});

test('defaultCustomEnd : demain, heure pleine suivante', () => {
    expect(defaultCustomEnd(NOW)).toEqual({ customDate: '2026-12-23', customTime: '11:00' });
});

describe('buildPollDraft', () => {
    test('brouillon valide, question et options nettoyées', () => {
        const r = buildPollDraft('  Quand ?  ', state({ options: [' Lundi ', '', 'Mardi'], multipleChoice: true }), NOW);
        expect('draft' in r && r.draft).toEqual({ question: 'Quand ?', options: ['Lundi', 'Mardi'], anonymous: false, multipleChoice: true, allowOther: false, endsAt: null });
    });
    test('problèmes', () => {
        expect('error' in buildPollDraft('', state(), NOW)).toBe(true);
        expect('error' in buildPollDraft('Quand ?', state({ options: ['Lundi', ''] }), NOW)).toBe(true);
        expect('error' in buildPollDraft('Quand ?', state({ ending: 'custom', customDate: '2026-12-21', customTime: '09:00' }), NOW)).toBe(true);
        expect('error' in buildPollDraft('x'.repeat(501), state(), NOW)).toBe(true);
    });
});

test('pollStateDirty', () => {
    expect(pollStateDirty(defaultPollState())).toBe(false);
    expect(pollStateDirty({ ...defaultPollState(), options: ['a', ''] })).toBe(true);
    expect(pollStateDirty({ ...defaultPollState(), anonymous: true })).toBe(true);
});

describe('parsePollState', () => {
    test('aller-retour JSON', () => {
        const s = state({ anonymous: true, ending: '3d', allowOther: true });
        expect(parsePollState(JSON.stringify(s))).toEqual(s);
    });
    test('valeurs corrompues tolérées', () => {
        expect(parsePollState('pas du json')).toBeNull();
        expect(parsePollState('{"options":"x"}')).toBeNull();
        const p = parsePollState('{"options":["a",3],"ending":"jamais","anonymous":"oui"}')!;
        expect(p.options).toEqual(['a', '']);
        expect(p.ending).toBe('none');
        expect(p.anonymous).toBe(false);
    });
});
