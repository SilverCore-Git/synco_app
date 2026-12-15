/**
 * Échanges entre la fenêtre principale (detachedBridge.ts) et une fenêtre de tableau blanc détachée
 * (whiteboard.html : fenêtre Tauri, ou fenêtre du navigateur ouverte par window.open).
 *
 * La fenêtre détachée n'a ni session ni clé : elle affiche Excalidraw et la liste. La fenêtre principale
 * déchiffre, chiffre et enregistre (seule à détenir la clé privée, après le PIN). Le texte des tableaux passe
 * donc en clair entre les deux fenêtres de la même origine, jamais par le réseau.
 *
 *   détachée → principale : ready | change{boardId,json} | cmd{…} | closing{boardId?,json?}
 *   principale → détachée : state{state} | scene{scene} | merge{boardId,json} | theme{theme} | ended
 */
import type { ControllerState, SceneLoad } from '@/services/whiteboard/boardController';

export const WB_WINDOW_PREFIX = 'whiteboard-';
export const MAIN_LABEL = 'main';
/** Évènements Tauri ciblés (emitTo). */
export const EV_TO_POPUP = 'whiteboard:to-popup';
export const EV_TO_MAIN = 'whiteboard:to-main';
/** Marque des messages postMessage du navigateur. */
export const WB_CHANNEL = 'synco-whiteboard-v1';

export type WbCommand =
    | { cmd: 'new' }
    | { cmd: 'open'; boardId: string }
    | { cmd: 'rename'; boardId: string; title: string }
    | { cmd: 'remove'; boardId: string }
    | { cmd: 'refresh' };

export type ToMain =
    | { t: 'ready' }
    | { t: 'change'; boardId: string; json: string }
    | ({ t: 'cmd' } & WbCommand)
    | { t: 'closing'; boardId?: string; json?: string };

export type ToPopup =
    | { t: 'state'; state: ControllerState }
    | { t: 'scene'; scene: SceneLoad }
    | { t: 'merge'; boardId: string; json: string }
    | { t: 'theme'; theme: 'light' | 'dark' }
    | { t: 'ended' };

/** Un port : envoyer, écouter (rend de quoi arrêter d'écouter). */
export interface WbPort<In, Out> {
    send(msg: Out): void;
    listen(cb: (msg: In) => void): () => void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string';

/** Lecture défensive d'un message reçu de la fenêtre détachée. */
export function readToMain(v: unknown): ToMain | null {
    if (!isObj(v)) return null;
    switch (v.t) {
        case 'ready': return { t: 'ready' };
        case 'change': return str(v.boardId) && str(v.json) ? { t: 'change', boardId: v.boardId, json: v.json } : null;
        case 'closing': return { t: 'closing', ...(str(v.boardId) && str(v.json) ? { boardId: v.boardId, json: v.json } : {}) };
        case 'cmd':
            switch (v.cmd) {
                case 'new': return { t: 'cmd', cmd: 'new' };
                case 'refresh': return { t: 'cmd', cmd: 'refresh' };
                case 'open': return str(v.boardId) ? { t: 'cmd', cmd: 'open', boardId: v.boardId } : null;
                case 'remove': return str(v.boardId) ? { t: 'cmd', cmd: 'remove', boardId: v.boardId } : null;
                case 'rename': return str(v.boardId) && str(v.title) ? { t: 'cmd', cmd: 'rename', boardId: v.boardId, title: v.title } : null;
                default: return null;
            }
        default: return null;
    }
}

/** Libellé de fenêtre Tauri d'une org : caractères permis par Tauri seulement. */
export const windowLabelFor = (orgId: string) => `${WB_WINDOW_PREFIX}${orgId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
