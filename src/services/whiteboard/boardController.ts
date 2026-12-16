/**
 * Contrôleur d'un tableau blanc personnel : liste, tableau courant, enregistrement continu, fusion en cas de conflit.
 * La même interface sert l'éditeur dans l'app (contrôleur local, ici) et la fenêtre détachée (contrôleur distant,
 * `whiteboardWindow/remoteController.ts`, qui parle au contrôleur local de la fenêtre principale).
 *
 * Enregistrement : l'éditeur signale chaque scène modifiée (`sceneChanged`, JSON Excalidraw) ; le contrôleur enregistre
 * 1,5 s après la dernière, une écriture à la fois, la plus récente gagnant. 409 `board_changed` (le même tableau ouvert
 * dans une autre fenêtre ou sur un autre appareil) : la version enregistrée est relue et passée à l'éditeur, qui la
 * fusionne (`reconcileElements`) puis signale la scène fusionnée. Rien n'est écrasé.
 */
import { reactive, ref, type Ref } from 'vue';
import {
    PersonalBoardError, createPersonalBoard, deletePersonalBoard, lastBoardId, listPersonalBoards, openPersonalBoard,
    rememberLastBoard, renamePersonalBoard, savePersonalBoard, type BoardSummary, type OpenedBoard,
} from './personalBoards';

export type SaveStatus = 'loading' | 'idle' | 'pending' | 'saving' | 'saved' | 'offline' | 'error';

export interface BoardListItem {
    id: string;
    title: string;
    updatedAt: string;
}

export interface ControllerState {
    boards: BoardListItem[];
    currentId: string | null;
    title: string;
    status: SaveStatus;
    /** Message affichable (verrouillé, trop gros, réseau…). */
    error: string | null;
}

/** Scène à (re)monter dans l'éditeur ; `token` change à chaque ouverture. */
export interface SceneLoad {
    boardId: string;
    json: string;
    token: number;
}

export interface BoardController {
    state: ControllerState;
    scene: Ref<SceneLoad | null>;
    /** Version enregistrée ailleurs, à fusionner dans la scène affichée. */
    onMerge(listener: (boardId: string, json: string) => void): () => void;
    sceneChanged(boardId: string, json: string): void;
    /** L'éditeur dans l'app donne de quoi sérialiser sa scène à la demande (fermeture). */
    setPull(pull: (() => { boardId: string; json: string } | null) | null): void;
    flush(): Promise<void>;
    newBoard(): Promise<void>;
    open(boardId: string): Promise<void>;
    rename(boardId: string, title: string): Promise<void>;
    remove(boardId: string): Promise<void>;
    refresh(): Promise<void>;
}

export interface BoardServicePort {
    list: typeof listPersonalBoards;
    create: typeof createPersonalBoard;
    open: typeof openPersonalBoard;
    save: typeof savePersonalBoard;
    rename: typeof renamePersonalBoard;
    remove: typeof deletePersonalBoard;
    lastBoardId: typeof lastBoardId;
    rememberLastBoard: typeof rememberLastBoard;
}

const defaultPort: BoardServicePort = {
    list: listPersonalBoards,
    create: createPersonalBoard,
    open: openPersonalBoard,
    save: savePersonalBoard,
    rename: renamePersonalBoard,
    remove: deletePersonalBoard,
    lastBoardId,
    rememberLastBoard,
};

export const SAVE_DEBOUNCE_MS = 1500;
export const RETRY_OFFLINE_MS = 5000;

const messageOf = (e: unknown): string =>
    e instanceof PersonalBoardError ? e.message : 'Une erreur est survenue avec ce tableau blanc.';

const toItem = (b: BoardSummary): BoardListItem => ({ id: b.id, title: b.title, updatedAt: b.updatedAt });

export interface LocalBoardController extends BoardController {
    /** Ouvre `boardId`, sinon le dernier tableau ouvert sur cet appareil, sinon le plus récent, sinon un nouveau. */
    init(boardId?: string | null): Promise<void>;
    dispose(): Promise<void>;
}

export function createLocalBoardController(
    orgId: string,
    port: BoardServicePort = defaultPort,
    // Fonctions fléchées : appelés comme méthodes, setTimeout/clearTimeout lèveraient « Illegal invocation » dans le navigateur.
    timers: { set: typeof setTimeout; clear: typeof clearTimeout } = {
        set: ((fn: () => void, ms: number) => setTimeout(fn, ms)) as typeof setTimeout,
        clear: ((id: ReturnType<typeof setTimeout>) => clearTimeout(id)) as typeof clearTimeout,
    },
): LocalBoardController {
    const state = reactive<ControllerState>({ boards: [], currentId: null, title: '', status: 'loading', error: null });
    const scene = ref<SceneLoad | null>(null);
    const mergeListeners = new Set<(boardId: string, json: string) => void>();
    let revision = 0;
    let token = 0;
    let pending: { boardId: string; json: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let saving: Promise<void> | null = null;
    let pull: (() => { boardId: string; json: string } | null) | null = null;
    let disposed = false;

    const setError = (e: unknown) => {
        state.status = e instanceof PersonalBoardError && e.code === 'network' ? 'offline' : 'error';
        state.error = messageOf(e);
    };

    const show = (b: OpenedBoard) => {
        state.currentId = b.id;
        state.title = b.title;
        revision = b.revision;
        pending = null;
        state.status = 'idle';
        state.error = null;
        scene.value = { boardId: b.id, json: b.json, token: ++token };
        port.rememberLastBoard(orgId, b.id);
        if (!state.boards.some((x) => x.id === b.id)) state.boards.unshift(toItem(b));
    };

    const touchItem = (boardId: string, updatedAt: string) => {
        const i = state.boards.findIndex((b) => b.id === boardId);
        if (i < 0) return;
        const [item] = state.boards.splice(i, 1);
        state.boards.unshift({ ...item!, updatedAt });
    };

    const clearTimer = () => {
        if (timer !== null) timers.clear(timer);
        timer = null;
    };

    const schedule = (ms: number) => {
        clearTimer();
        timer = timers.set(() => {
            timer = null;
            void runSave();
        }, ms);
    };

    async function saveOnce(): Promise<void> {
        const job = pending;
        if (!job || job.boardId !== state.currentId) {
            pending = null;
            return;
        }
        pending = null;
        state.status = 'saving';
        try {
            const r = await port.save(orgId, job.boardId, job.json, revision);
            if (job.boardId !== state.currentId) return;
            revision = r.revision;
            touchItem(job.boardId, r.updatedAt);
            state.status = pending ? 'pending' : 'saved';
            state.error = null;
        } catch (e) {
            if (job.boardId !== state.currentId) return;
            if (e instanceof PersonalBoardError && e.code === 'board_changed') {
                // Fusion : l'éditeur reçoit la version enregistrée et renvoie TOUJOURS la scène fusionnée par
                // `sceneChanged` (tout de suite dans l'app, après un aller-retour pour la fenêtre détachée). La scène
                // refusée n'est jamais renvoyée telle quelle : elle écraserait l'autre version.
                const latest = await port.open(orgId, job.boardId);
                if (job.boardId !== state.currentId) return;
                revision = latest.revision;
                state.status = 'pending';
                for (const l of mergeListeners) l(job.boardId, latest.json);
                return;
            }
            pending ??= job;
            setError(e);
            // Hors ligne : nouvel essai plus tard ; trop gros ou autre : à la prochaine modification.
            if (e instanceof PersonalBoardError && e.code === 'network') schedule(RETRY_OFFLINE_MS);
        }
    }

    function runSave(): Promise<void> {
        if (saving) return saving;
        saving = (async () => {
            try {
                while (pending && state.status !== 'error' && state.status !== 'offline') {
                    // Une scène signalée pendant l'écriture attend la fin de son délai (frappe en cours).
                    if (timer !== null) break;
                    await saveOnce();
                }
                // Une erreur précédente : un essai, déclenché par une nouvelle modification ou par le minuteur.
                if (pending && (state.status === 'error' || state.status === 'offline')) {
                    state.status = 'saving';
                    await saveOnce();
                }
            } catch (e) {
                setError(e);
            } finally {
                saving = null;
            }
        })();
        return saving;
    }

    const ctrl: LocalBoardController = {
        state,
        scene,
        onMerge(listener) {
            mergeListeners.add(listener);
            return () => mergeListeners.delete(listener);
        },
        sceneChanged(boardId, json) {
            if (disposed || boardId !== state.currentId) return;
            pending = { boardId, json };
            if (state.status !== 'saving') state.status = 'pending';
            schedule(SAVE_DEBOUNCE_MS);
        },
        setPull(fn) {
            pull = fn;
        },
        async flush() {
            clearTimer();
            const pulled = pull?.();
            if (pulled && pulled.boardId === state.currentId) pending = pulled;
            if (saving) await saving;
            if (pending) await runSave();
        },
        async init(boardId) {
            state.status = 'loading';
            try {
                state.boards = (await port.list(orgId)).map(toItem);
                const wanted = boardId ?? port.lastBoardId(orgId);
                const target = (wanted && state.boards.find((b) => b.id === wanted)?.id) ?? state.boards[0]?.id;
                show(target ? await port.open(orgId, target) : await port.create(orgId));
            } catch (e) {
                setError(e);
            }
        },
        async newBoard() {
            await ctrl.flush();
            state.status = 'loading';
            try {
                show(await port.create(orgId));
            } catch (e) {
                setError(e);
            }
        },
        async open(boardId) {
            if (boardId === state.currentId) return;
            await ctrl.flush();
            state.status = 'loading';
            try {
                show(await port.open(orgId, boardId));
            } catch (e) {
                setError(e);
                if (e instanceof PersonalBoardError && e.code === 'not_found') state.boards = state.boards.filter((b) => b.id !== boardId);
            }
        },
        async rename(boardId, title) {
            const clean = title.trim().slice(0, 200);
            if (!clean) return;
            const item = state.boards.find((b) => b.id === boardId);
            const before = item?.title;
            if (item) item.title = clean;
            if (boardId === state.currentId) state.title = clean;
            try {
                await port.rename(orgId, boardId, clean);
            } catch (e) {
                if (item && before !== undefined) item.title = before;
                if (boardId === state.currentId && before !== undefined) state.title = before;
                setError(e);
            }
        },
        async remove(boardId) {
            try {
                if (boardId === state.currentId) {
                    clearTimer();
                    pending = null;
                }
                await port.remove(orgId, boardId);
                state.boards = state.boards.filter((b) => b.id !== boardId);
                if (boardId === state.currentId) {
                    state.currentId = null;
                    port.rememberLastBoard(orgId, null);
                    const next = state.boards[0];
                    state.status = 'loading';
                    show(next ? await port.open(orgId, next.id) : await port.create(orgId));
                }
            } catch (e) {
                setError(e);
            }
        },
        async refresh() {
            try {
                const fresh = (await port.list(orgId)).map(toItem);
                state.boards = fresh;
            } catch (e) {
                setError(e);
            }
        },
        async dispose() {
            if (disposed) return;
            await ctrl.flush();
            disposed = true;
            mergeListeners.clear();
            pull = null;
        },
    };
    return ctrl;
}
