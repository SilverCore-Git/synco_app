import { describe, expect, test } from 'bun:test';
import { createShiftHold, isTypingTarget } from './shiftHold';

function setup() {
    const log: string[] = [];
    let pending: (() => void) | null = null;
    const hold = createShiftHold({
        onShow: () => log.push('show'),
        onHide: () => log.push('hide'),
        setTimer: (fn) => { pending = fn; return 1; },
        clearTimer: () => { pending = null; },
    });
    const elapse = () => { const fn = pending; pending = null; fn?.(); };
    return { hold, log, elapse, armed: () => pending !== null };
}
const key = (k: string, o: Partial<{ repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
    ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...o });
const page = { tagName: 'DIV', closest: () => null };

describe('createShiftHold', () => {
    test('maintenir Maj montre la barre, la relâcher la range', () => {
        const { hold, log, elapse } = setup();
        hold.keydown(key('Shift'), page);
        expect(log).toEqual([]);
        elapse();
        expect(log).toEqual(['show']);
        expect(hold.visible).toBe(true);
        hold.keydown(key('Shift', { repeat: true }), page);
        hold.keyup(key('Shift'));
        expect(log).toEqual(['show', 'hide']);
    });

    test('appui bref : rien', () => {
        const { hold, log, armed } = setup();
        hold.keydown(key('Shift'), page);
        hold.keyup(key('Shift'));
        expect(armed()).toBe(false);
        expect(log).toEqual([]);
    });

    test('une majuscule annule jusqu’au prochain appui', () => {
        const { hold, log, elapse, armed } = setup();
        hold.keydown(key('Shift'), page);
        hold.keydown(key('A'), page);
        expect(armed()).toBe(false);
        hold.keydown(key('Shift', { repeat: true }), page);
        expect(armed()).toBe(false);
        hold.keyup(key('Shift'));
        hold.keydown(key('Shift'), page);
        elapse();
        expect(log).toEqual(['show']);
    });

    test('une touche tapée sans Maj ne bloque pas le prochain appui', () => {
        const { hold, log, elapse } = setup();
        hold.keydown(key('a'), page);
        hold.keydown(key('Shift'), page);
        elapse();
        expect(log).toEqual(['show']);
    });

    test('une autre touche pendant que la barre est montrée la range', () => {
        const { hold, log, elapse } = setup();
        hold.keydown(key('Shift'), page);
        elapse();
        hold.keydown(key('ArrowLeft'), page);
        expect(log).toEqual(['show', 'hide']);
    });

    test('Ctrl/Cmd/Alt+Maj : ignoré', () => {
        for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
            const { hold, armed } = setup();
            hold.keydown(key('Shift', { [mod]: true }), page);
            expect(armed()).toBe(false);
        }
    });

    test('dans un champ ou un éditeur : ignoré', () => {
        const { hold, armed } = setup();
        hold.keydown(key('Shift'), { tagName: 'INPUT', type: 'text' });
        expect(armed()).toBe(false);
    });

    test('clic hors de la barre : Maj+clic, on s’efface ; clic dans la barre : on reste', () => {
        const { hold, log, elapse } = setup();
        hold.keydown(key('Shift'), page);
        elapse();
        hold.pointerdown(true);
        expect(hold.visible).toBe(true);
        hold.pointerdown(false);
        expect(log).toEqual(['show', 'hide']);
    });

    test('Maj+clic avant le délai : la barre ne vient pas', () => {
        const { hold, armed } = setup();
        hold.keydown(key('Shift'), page);
        hold.pointerdown(false);
        expect(armed()).toBe(false);
        hold.keydown(key('Shift', { repeat: true }), page);
        expect(armed()).toBe(false);
    });

    test('action lancée : rangée jusqu’au prochain appui', () => {
        const { hold, log, elapse, armed } = setup();
        hold.keydown(key('Shift'), page);
        elapse();
        hold.dismiss();
        expect(log).toEqual(['show', 'hide']);
        hold.keydown(key('Shift'), page);
        expect(armed()).toBe(false);
        hold.keyup(key('Shift'));
        hold.keydown(key('Shift'), page);
        expect(armed()).toBe(true);
    });

    test('fenêtre quittée Maj enfoncée : le prochain appui fonctionne', () => {
        const { hold, log, elapse } = setup();
        hold.keydown(key('Shift'), page);
        hold.keydown(key('A'), page);
        hold.reset();
        hold.keydown(key('Shift'), page);
        elapse();
        expect(log).toEqual(['show']);
    });
});

describe('isTypingTarget', () => {
    test('champs de saisie et éditeurs', () => {
        expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
        expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true);
        expect(isTypingTarget({ tagName: 'INPUT', type: 'search' })).toBe(true);
        expect(isTypingTarget({ isContentEditable: true })).toBe(true);
        expect(isTypingTarget({ tagName: 'DIV', closest: (s: string) => (s.includes('.excalidraw') ? {} : null) })).toBe(true);
    });
    test('le reste de la page', () => {
        expect(isTypingTarget(null)).toBe(false);
        expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
        expect(isTypingTarget({ tagName: 'BUTTON', closest: () => null })).toBe(false);
        expect(isTypingTarget(page)).toBe(false);
    });
});
