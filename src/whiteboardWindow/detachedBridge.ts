/**
 * Fenêtre principale : ouvre une fenêtre de tableau blanc détachée (une par org) et la sert. Toute la logique (liste,
 * chiffrement, enregistrement) reste ici, dans un contrôleur local ; la fenêtre détachée n'est qu'un écran.
 *
 * Tauri : nouvelle fenêtre native `whiteboard-<org>` (whiteboard.html). Navigateur : window.open sur whiteboard.html,
 * même origine ; si le navigateur bloque la fenêtre, `openDetached` rend `false` et l'appelant garde la fenêtre
 * flottante dans l'app.
 */
import { watch } from 'vue';
import type { SceneLoad } from '@/services/whiteboard/boardController';
import isDesktopApp, { isMacDesktop } from '@/assets/isDesktopApp';
import { createLocalBoardController, type LocalBoardController } from '@/services/whiteboard/boardController';
import { windowLabelFor, type ToMain, type ToPopup, type WbPort } from './protocol';
import { mainPortBrowser, mainPortTauri } from './ports';

interface Bridge {
    orgId: string;
    ctrl: LocalBoardController;
    port: WbPort<ToMain, ToPopup>;
    focus(): void;
    stop(): Promise<void>;
    started: boolean;
    pendingBoardId: string | null;
}

const bridges = new Map<string, Bridge>();
let currentTheme: 'light' | 'dark' = 'dark';

/** Thème de l'app, propagé aux fenêtres ouvertes. */
export function setDetachedTheme(theme: 'light' | 'dark'): void {
    currentTheme = theme;
    for (const b of bridges.values()) b.port.send({ t: 'theme', theme });
}

export const hasDetachedWindow = (orgId: string) => bridges.has(orgId);

function serve(orgId: string, port: WbPort<ToMain, ToPopup>, focus: () => void, closeWindow: () => void, boardId: string | null): Bridge {
    const ctrl = createLocalBoardController(orgId);
    const stops: Array<() => void> = [];
    // postMessage clone ses données : jamais d'objet réactif de Vue (un Proxy ne se clone pas, DataCloneError).
    const snapshot = () => JSON.parse(JSON.stringify(ctrl.state)) as typeof ctrl.state;
    const plainScene = (s: SceneLoad): SceneLoad => ({ boardId: s.boardId, json: s.json, token: s.token });

    const bridge: Bridge = {
        orgId, ctrl, port, focus, started: false, pendingBoardId: boardId,
        async stop() {
            if (bridges.get(orgId) !== bridge) return;
            bridges.delete(orgId);
            for (const s of stops) s();
            await ctrl.dispose();
            closeWindow();
        },
    };

    stops.push(watch(() => ctrl.state, () => port.send({ t: 'state', state: snapshot() }), { deep: true }));
    stops.push(watch(ctrl.scene, (scene) => { if (scene) port.send({ t: 'scene', scene: plainScene(scene) }); }));
    stops.push(ctrl.onMerge((id, json) => port.send({ t: 'merge', boardId: id, json })));
    stops.push(port.listen((msg) => {
        switch (msg.t) {
            case 'ready':
                port.send({ t: 'theme', theme: currentTheme });
                if (!bridge.started) {
                    bridge.started = true;
                    void ctrl.init(bridge.pendingBoardId);
                } else {
                    // Fenêtre rechargée : elle repart de l'état courant.
                    port.send({ t: 'state', state: snapshot() });
                    if (ctrl.scene.value) port.send({ t: 'scene', scene: plainScene(ctrl.scene.value) });
                }
                break;
            case 'change': ctrl.sceneChanged(msg.boardId, msg.json); break;
            case 'closing':
                if (msg.boardId && msg.json) ctrl.sceneChanged(msg.boardId, msg.json);
                void bridge.stop();
                break;
            case 'cmd':
                if (msg.cmd === 'new') void ctrl.newBoard();
                else if (msg.cmd === 'open') void ctrl.open(msg.boardId);
                else if (msg.cmd === 'rename') void ctrl.rename(msg.boardId, msg.title);
                else if (msg.cmd === 'remove') void ctrl.remove(msg.boardId);
                else void ctrl.refresh();
                break;
        }
    }));
    bridges.set(orgId, bridge);
    return bridge;
}

const popupUrl = (orgId: string) => `${location.origin}/whiteboard.html?org=${encodeURIComponent(orgId)}`;

async function openTauri(orgId: string, boardId: string | null): Promise<boolean> {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const label = windowLabelFor(orgId);
    const port = await mainPortTauri(label);
    const win = new WebviewWindow(label, {
        url: `/whiteboard.html?org=${encodeURIComponent(orgId)}`,
        title: 'Tableau blanc',
        width: 1200,
        height: 800,
        minWidth: 480,
        minHeight: 360,
        decorations: false,
        // Comme la fenêtre principale : fond transparent, le cadre arrondi est dessiné en CSS (html.desktop-frame).
        // macOS garde une fenêtre opaque, arrondie par le système.
        transparent: !isMacDesktop(),
        focus: true,
    });
    const created = await new Promise<boolean>((resolve) => {
        void win.once('tauri://created', () => resolve(true));
        void win.once('tauri://error', (e) => { console.error('[whiteboard] fenêtre', e); resolve(false); });
    });
    if (!created) {
        port.close();
        return false;
    }
    const bridge = serve(orgId, port, () => { void win.unminimize().then(() => win.setFocus()).catch(() => undefined); }, () => port.close(), boardId);
    // Fermeture par le système (Alt+F4…) sans message « closing » : ce qui est déjà reçu est enregistré.
    void win.once('tauri://destroyed', () => { void bridge.stop(); });
    return true;
}

function openBrowser(orgId: string, boardId: string | null): boolean {
    const w = Math.min(1280, screen.availWidth - 80);
    const h = Math.min(860, screen.availHeight - 80);
    const popup = window.open(popupUrl(orgId), `synco-whiteboard-${orgId}`, `popup,width=${w},height=${h}`);
    if (!popup) return false;
    const port = mainPortBrowser(popup);
    const poll = window.setInterval(() => {
        if (popup.closed) {
            window.clearInterval(poll);
            void bridge.stop();
        }
    }, 1000);
    const bridge = serve(orgId, port, () => popup.focus(), () => window.clearInterval(poll), boardId);
    return true;
}

/**
 * Ouvre (ou ramène au premier plan) la fenêtre détachée de l'org, sur `boardId` si donné. Rend `false` si aucune
 * fenêtre n'a pu s'ouvrir.
 */
export async function openDetached(orgId: string, boardId: string | null = null): Promise<boolean> {
    const existing = bridges.get(orgId);
    if (existing) {
        existing.focus();
        if (boardId) {
            if (existing.started) void existing.ctrl.open(boardId);
            else existing.pendingBoardId = boardId;
        }
        return true;
    }
    try {
        return isDesktopApp() ? await openTauri(orgId, boardId) : openBrowser(orgId, boardId);
    } catch (e) {
        console.error('[whiteboard] ouverture détachée', e);
        return false;
    }
}

/** Ferme la fenêtre détachée de l'org, s'il y en a une (module Tableau blanc éteint). Rend vrai si elle existait. */
export function closeDetached(orgId: string): boolean {
    const b = bridges.get(orgId);
    if (!b) return false;
    void b.stop();
    return true;
}

/** Fermeture de la fenêtre principale : les fenêtres détachées passent en lecture seule (plus rien n'enregistre). */
export function endAllDetached(): void {
    for (const b of bridges.values()) b.port.send({ t: 'ended' });
}

