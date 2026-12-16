/**
 * Raccourci Ctrl/Cmd+Maj+B : ouvrir un tableau blanc personnel. Aucun éditeur de l'app ne lie cette touche ; dans le
 * navigateur, elle affiche ou masque la barre des marque-pages, que la page reprend (preventDefault). Mêmes règles que
 * Ctrl+J (agentDock/shortcut.ts) : on ne prend pas une touche déjà gérée, ni dans un éditeur, ni dans un élément
 * marqué `data-no-agent-shortcut`.
 */
import type { ShortcutEventLike } from '@/services/agentDock/shortcut';

interface TargetLike { closest?(selector: string): unknown; isContentEditable?: boolean }

const OWNED_BY_EDITOR = '.cm-editor, .monaco-editor, .ProseMirror, [data-no-agent-shortcut]';

export function whiteboardShortcutAction(e: ShortcutEventLike, target: unknown): 'open' | 'ignore' {
    if (e.key.toLowerCase() !== 'b') return 'ignore';
    if (!(e.ctrlKey || e.metaKey) || (e.ctrlKey && e.metaKey) || e.altKey || !e.shiftKey) return 'ignore';
    if (e.defaultPrevented || e.isComposing || e.repeat) return 'ignore';
    const t = (target && typeof target === 'object' ? target : null) as TargetLike | null;
    if (t?.isContentEditable) return 'ignore';
    if (typeof t?.closest === 'function' && t.closest(OWNED_BY_EDITOR)) return 'ignore';
    return 'open';
}
