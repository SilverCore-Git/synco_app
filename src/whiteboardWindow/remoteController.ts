/**
 * Contrôleur de la fenêtre détachée : même interface que le contrôleur local, mais tout passe par la fenêtre
 * principale (protocol.ts). L'état et les scènes arrivent de là-bas ; les scènes modifiées et les commandes y partent.
 */
import { reactive, ref } from 'vue';
import type { BoardController, ControllerState, SceneLoad } from '@/services/whiteboard/boardController';
import type { ToMain, ToPopup, WbPort } from './protocol';

export interface RemoteBoardController extends BoardController {
    theme: { value: 'light' | 'dark' };
    ended: { value: boolean };
    /** Dernière scène signalée, renvoyée à la fermeture. */
    closing(): void;
    dispose(): void;
}

export function createRemoteBoardController(port: WbPort<ToPopup, ToMain>, initialTheme: 'light' | 'dark'): RemoteBoardController {
    const state = reactive<ControllerState>({ boards: [], currentId: null, title: '', status: 'loading', error: null });
    const scene = ref<SceneLoad | null>(null);
    const theme = ref<'light' | 'dark'>(initialTheme);
    const ended = ref(false);
    const mergeListeners = new Set<(boardId: string, json: string) => void>();
    let pull: (() => { boardId: string; json: string } | null) | null = null;

    const off = port.listen((msg) => {
        switch (msg.t) {
            case 'state': Object.assign(state, msg.state); break;
            case 'scene': scene.value = msg.scene; break;
            case 'merge': for (const l of mergeListeners) l(msg.boardId, msg.json); break;
            case 'theme': theme.value = msg.theme; break;
            case 'ended':
                ended.value = true;
                state.status = 'error';
                state.error = 'La fenêtre principale de Synco a été fermée : ce tableau n’est plus enregistré. Rouvrez-le depuis Synco.';
                break;
        }
    });

    const ctrl: RemoteBoardController = {
        state,
        scene,
        theme,
        ended,
        onMerge(listener) {
            mergeListeners.add(listener);
            return () => mergeListeners.delete(listener);
        },
        sceneChanged(boardId, json) {
            if (!ended.value) port.send({ t: 'change', boardId, json });
        },
        setPull(fn) { pull = fn; },
        async flush() {
            const p = pull?.();
            if (p) ctrl.sceneChanged(p.boardId, p.json);
        },
        async newBoard() { await ctrl.flush(); port.send({ t: 'cmd', cmd: 'new' }); },
        async open(boardId) { await ctrl.flush(); port.send({ t: 'cmd', cmd: 'open', boardId }); },
        async rename(boardId, title) { port.send({ t: 'cmd', cmd: 'rename', boardId, title }); },
        async remove(boardId) { port.send({ t: 'cmd', cmd: 'remove', boardId }); },
        async refresh() { port.send({ t: 'cmd', cmd: 'refresh' }); },
        closing() {
            if (ended.value) return;
            const p = pull?.();
            port.send(p ? { t: 'closing', boardId: p.boardId, json: p.json } : { t: 'closing' });
        },
        dispose() { off(); mergeListeners.clear(); },
    };
    port.send({ t: 'ready' });
    return ctrl;
}
