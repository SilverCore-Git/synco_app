import { describe, expect, test } from 'bun:test';
import { whiteboardShortcutAction } from './shortcut';

const ev = (o: Partial<Parameters<typeof whiteboardShortcutAction>[0]> = {}) => ({
    key: 'B', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, defaultPrevented: false, ...o,
});
const inside = (selector: string | null) => ({ closest: (s: string) => (selector && s.includes(selector) ? {} : null) });

describe('whiteboardShortcutAction', () => {
    test('Ctrl+Maj+B et Cmd+Maj+B ouvrent', () => {
        expect(whiteboardShortcutAction(ev(), null)).toBe('open');
        expect(whiteboardShortcutAction(ev({ key: 'b' }), null)).toBe('open');
        expect(whiteboardShortcutAction(ev({ ctrlKey: false, metaKey: true }), null)).toBe('open');
    });

    test('sans Maj, avec Alt, Ctrl+Cmd, ou une autre touche : ignoré', () => {
        expect(whiteboardShortcutAction(ev({ shiftKey: false }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ altKey: true }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ metaKey: true }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ key: 'j' }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ ctrlKey: false }), null)).toBe('ignore');
    });

    test('déjà géré, composition, répétition, éditeur ou zone marquée : ignoré', () => {
        expect(whiteboardShortcutAction(ev({ defaultPrevented: true }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ isComposing: true }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev({ repeat: true }), null)).toBe('ignore');
        expect(whiteboardShortcutAction(ev(), { isContentEditable: true })).toBe('ignore');
        expect(whiteboardShortcutAction(ev(), inside('.ProseMirror'))).toBe('ignore');
        expect(whiteboardShortcutAction(ev(), inside('[data-no-agent-shortcut]'))).toBe('ignore');
        expect(whiteboardShortcutAction(ev(), inside(null))).toBe('open');
    });
});
