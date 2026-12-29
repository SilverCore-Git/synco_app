/**
 * Collaboration en direct sur un tableau blanc (Excalidraw), chiffrée de bout en bout.
 *
 * Relais : salon `board:<fileId>` de synco_api (src/websocket/board), qui ne lit rien. Crypto : boardCrypto.ts.
 *
 *   - entrée : clé de session ouverte (ou tirée si la session n'en a pas), puis état complet demandé à un pair
 *     écrivain, par-dessus le fichier enregistré déjà chargé ;
 *   - envoi : éléments dont la `version` a changé depuis le dernier envoi, regroupés (~12/s au plus) ;
 *   - réception : déchiffrement (AAD : tableau, session, expéditeur, instance, type, seq), contrôle du `seq`,
 *     puis `reconcileElements` et `updateScene` (hors historique d'annulation) ;
 *   - curseurs : ~30/s au plus, le plus récent l'emporte ;
 *   - images : messages séparés, découpés en morceaux, 4 Mo max par image ;
 *   - enregistrement : un seul client, l'écrivain présent de plus petit identifiant de socket (élection
 *     déterministe, recalculée à chaque arrivée/départ), toutes les 15 s et à la fermeture.
 */
import { computed, ref, shallowRef } from 'vue';
import type { Socket } from 'socket.io-client';
import type { AppState, BinaryFileData, BinaryFiles, Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types';
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile';
import type { ExcalidrawModule } from '@/components/whiteboard/excalidrawLoader';
import useWSocket from '@/composables/useWSocket';
import {
    BoardCryptoError, SeqTracker, createSessionKey, newClientId, openMessage, openSessionKey, sealMessage,
    type BoardEnvelope, type BoardMessageType, type BoardSessionContext, type IncomingEnvelope, type WrappedBoardKey,
} from '@/services/whiteboard/boardCrypto';
import { MAX_BOARD_IMAGE_DATAURL } from '@/services/whiteboard/boardFile';
import { MAX_ELEMENTS_PER_MESSAGE, MAX_JSON_CHARS, chunkElements, electSaver } from '@/services/whiteboard/boardSync';

export interface BoardPeer { userId: string; socketId: string; canWrite: boolean }

export interface BoardSessionOptions {
    fileId: string;
    userId: string;
    excalidraw: ExcalidrawModule;
    api: ExcalidrawImperativeAPI;
    /** KEK du fichier à une version donnée (`fileKekOf` avec cette `keyVersion`). */
    kekAt: (keyVersion: number) => Promise<CryptoKey>;
    /** Version de la KEK qui emballe le fichier enregistré : celle de la BSK tirée par ce client. */
    keyVersion: () => number;
    displayName: (userId: string) => string;
    /** Le serveur a changé notre droit d'écrire (rôle modifié, accès retiré du dossier…). */
    onCanWrite: (canWrite: boolean) => void;
    /** Accès au tableau perdu (retrait du space, fichier supprimé) : la session est terminée. */
    onEvicted: (reason?: string) => void;
    /** Échec qui arrête la collaboration (clé illisible, etc.) ; l'édition seule continue. */
    onFailure: (message: string) => void;
    /** Enregistrement par l'élu (fusion et nouvel essai si le fichier a changé). */
    save: (reason: 'interval' | 'leave') => Promise<void>;
    isDirty: () => boolean;
    /** L'élu annonce l'empreinte de la scène qu'il vient d'enregistrer (cf. `announceSaved`). */
    onPeerSaved: (fingerprint: string) => void;
    /** Juste avant d'appliquer un changement venu d'un pair : c'est une vraie modification du tableau. */
    onRemoteChange: () => void;
}

const OP_FLUSH_MS = 80;
const POINTER_MS = 33;
const SAVE_EVERY_MS = 15_000;
const ACK_TIMEOUT_MS = 10_000;
const FILE_CHUNK_CHARS = 96_000;
const MAX_PENDING_TRANSFERS = 32;

type AckResult = { ok: true; [k: string]: unknown } | { ok: false; error: string };

interface Transfer { parts: (string | undefined)[]; received: number; meta: Record<string, unknown>; startedAt: number }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const IMAGE_DATAURL = /^data:image\/(png|jpeg|gif|webp|svg\+xml|bmp|x-icon|avif);base64,/;

export function useBoardSession(opts: BoardSessionOptions) {
    const { fileId, userId, excalidraw, api } = opts;
    const cid = newClientId();

    const socket = shallowRef<Socket | null>(null);
    const sessionId = ref<string | null>(null);
    const ready = ref(false);
    const canWrite = ref(false);
    const peers = ref(new Map<string, BoardPeer>());
    const mySocketId = ref<string | null>(null);
    const stopped = ref(false);

    let ctx: BoardSessionContext | null = null;
    let seq = { b: 0, d: 0, p: 0 };
    let seqSession: string | null = null;
    const tracker = new SeqTracker();
    /** Version de chaque élément au dernier envoi ou à la dernière réception : base du diff. */
    const sentVersions = new Map<string, number>();
    const knownFiles = new Set<string>();
    const transfers = new Map<string, Transfer>();
    const collaborators = new Map<SocketId, Collaborator>();
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let pointerTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingPointer: Record<string, unknown> | null = null;
    let saveTimer: ReturnType<typeof setInterval> | null = null;
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;
    let collaboratorsFrame = 0;
    let keyTask: Promise<void> | null = null;
    let sending: Promise<void> = Promise.resolve();

    const live = computed(() => ready.value && peers.value.size > 0);
    const saverSocketId = computed(() => {
        const writers = [...peers.value.values()].filter((p) => p.canWrite).map((p) => p.socketId);
        if (canWrite.value && mySocketId.value) writers.push(mySocketId.value);
        return electSaver(writers);
    });
    const isSaver = computed(() => canWrite.value && !!mySocketId.value && saverSocketId.value === mySocketId.value);

    // ── Transport ────────────────────────────────────────────────────────────

    async function emitAck(event: string, payload: unknown): Promise<AckResult> {
        const s = socket.value;
        if (!s?.connected) return { ok: false, error: 'offline' };
        try {
            return await s.timeout(ACK_TIMEOUT_MS).emitWithAck(event, payload) as AckResult;
        } catch {
            return { ok: false, error: 'timeout' };
        }
    }

    /** Envoi d'un message chiffré avec reprise après limitation de débit (l'état complet peut être long). */
    async function send(event: 'board:op' | 'board:snapshot', env: BoardEnvelope): Promise<boolean> {
        for (let attempt = 0; attempt < 8; attempt++) {
            const r = await emitAck(event, env);
            if (r.ok) return true;
            if (r.error !== 'rate_limited') return false;
            await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
        return false;
    }

    /** Les envois partent dans l'ordre (seq croissants côté serveur comme côté pairs). */
    function enqueue(task: () => Promise<unknown>): Promise<void> {
        sending = sending.then(task).then(() => undefined, (e) => console.warn('[Board] envoi', e));
        return sending;
    }

    async function seal(type: BoardMessageType, channel: 'b' | 'd' | 'p', payload: unknown, to?: string) {
        if (!ctx) return null;
        seq[channel] += 1;
        return sealMessage(ctx, { userId, cid }, type, seq[channel], payload, to);
    }

    // ── Clé de session ───────────────────────────────────────────────────────

    async function adoptKey(wrapped: WrappedBoardKey | null): Promise<void> {
        const sid = sessionId.value;
        if (!sid) return;
        try {
            let key: CryptoKey;
            if (wrapped) {
                key = await openSessionKey(await opts.kekAt(wrapped.keyVersion), { fileId, sessionId: sid }, wrapped);
            } else {
                const keyVersion = opts.keyVersion();
                const created = await createSessionKey(await opts.kekAt(keyVersion), { fileId, sessionId: sid, keyVersion });
                const r = await emitAck('board:key', { fileId, sessionId: sid, wrappedKey: created.wrapped });
                if (!r.ok) return; // session renouvelée entre-temps : board:session suivra
                key = r.created
                    ? created.key
                    : await openSessionKey(await opts.kekAt((r.wrappedKey as WrappedBoardKey).keyVersion), { fileId, sessionId: sid }, r.wrappedKey as WrappedBoardKey);
            }
            if (sessionId.value !== sid || stopped.value) return;
            ctx = { fileId, sessionId: sid, key };
            // Même session après une reconnexion : les compteurs continuent, sinon les pairs (qui ont déjà vu
            // nos numéros) prendraient nos messages suivants pour des rejeux et les jetteraient.
            if (seqSession !== sid) {
                seqSession = sid;
                seq = { b: 0, d: 0, p: 0 };
                tracker.reset();
            }
            transfers.clear();
            scheduleFlush();
        } catch (error) {
            // Clé illisible : jamais de repli (ni clé de remplacement, ni clair) ; la collaboration s'arrête.
            console.error('[Board] clé de session', error);
            opts.onFailure(error instanceof BoardCryptoError
                ? 'La clé de collaboration de ce tableau est illisible : la modification à plusieurs est désactivée.'
                : 'La collaboration en direct n\'a pas pu démarrer.');
            stop();
        }
    }

    function ensureKey(wrapped: WrappedBoardKey | null): Promise<void> {
        keyTask = (keyTask ?? Promise.resolve()).then(() => (ctx?.sessionId === sessionId.value ? undefined : adoptKey(wrapped)));
        return keyTask;
    }

    // ── Envoi des modifications locales ──────────────────────────────────────

    function scheduleFlush() {
        if (flushTimer || !ctx || !canWrite.value) return;
        flushTimer = setTimeout(() => { flushTimer = null; void flush(); }, OP_FLUSH_MS);
    }

    function flush(): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value) return;
            const changed = api.getSceneElementsIncludingDeleted().filter((el) => (sentVersions.get(el.id) ?? -1) < el.version);
            for (const el of changed) sentVersions.set(el.id, el.version);
            for (const batch of chunkElements(changed)) {
                const env = await seal('op', 'b', { elements: batch });
                if (env) await send('board:op', env);
            }
            // Images nouvellement collées et utilisées par un élément visible.
            const files = api.getFiles();
            const used = new Set(api.getSceneElements().flatMap((el) => (el.type === 'image' && el.fileId ? [el.fileId] : [])));
            for (const id of used) {
                const file = files[id];
                if (!file || knownFiles.has(id)) continue;
                knownFiles.add(id);
                await sendFile(file, 'b');
            }
        });
    }

    async function sendFile(file: BinaryFileData, channel: 'b' | 'd', to?: string) {
        if (!file.dataURL || file.dataURL.length > MAX_BOARD_IMAGE_DATAURL || !IMAGE_DATAURL.test(file.dataURL)) return;
        const parts = Math.ceil(file.dataURL.length / FILE_CHUNK_CHARS);
        const transferId = newClientId();
        for (let part = 0; part < parts; part++) {
            const env = await seal('file-chunk', channel, {
                transferId, id: file.id, mimeType: file.mimeType, created: file.created, part, parts,
                data: file.dataURL.slice(part * FILE_CHUNK_CHARS, (part + 1) * FILE_CHUNK_CHARS),
                ...(to ? { toSocket: to } : {}),
            }, to);
            if (!env || !(await send(channel === 'b' ? 'board:op' : 'board:snapshot', env))) return;
        }
    }

    // ── Réception ────────────────────────────────────────────────────────────

    /** Vérifie et déchiffre ; `null` si le message est à ignorer (autre tableau, rejeu, illisible). */
    async function receive(env: IncomingEnvelope, channel: 'b' | 'd' | 'p'): Promise<Record<string, unknown> | null> {
        if (!ctx || env.fileId !== fileId || env.sessionId !== ctx.sessionId || !env.from?.userId) return null;
        let payload: unknown;
        try {
            payload = await openMessage(ctx, env);
        } catch (error) {
            console.warn('[Board] message refusé', (error as Error).message);
            return null;
        }
        if (!isRecord(payload)) return null;
        // Après déchiffrement seulement : un seq falsifié ne passe pas l'AAD, il ne peut donc pas
        // empoisonner le suivi.
        const verdict = tracker.check(`${env.from.userId}/${env.cid}/${channel}`, env.seq ?? 0, channel === 'b');
        if (verdict === 'replay') return null;
        if (verdict === 'gap') requestResync();
        return payload;
    }

    function applyElements(raw: unknown) {
        if (!Array.isArray(raw) || raw.length > MAX_ELEMENTS_PER_MESSAGE * 10) return;
        // `restoreElements` répare et normalise ce qui vient d'un pair (données non fiables).
        const remote = excalidraw.restoreElements(raw as OrderedExcalidrawElement[], null) as RemoteExcalidrawElement[];
        if (remote.length === 0) return;
        const merged = excalidraw.reconcileElements(api.getSceneElementsIncludingDeleted(), remote, api.getAppState());
        for (const el of merged) {
            if ((sentVersions.get(el.id) ?? -1) < el.version) sentVersions.set(el.id, el.version);
        }
        opts.onRemoteChange();
        api.updateScene({ elements: merged, captureUpdate: excalidraw.CaptureUpdateAction.NEVER });
    }

    function applyFileChunk(payload: Record<string, unknown>, from: IncomingEnvelope['from'], env: IncomingEnvelope) {
        const { transferId, id, mimeType, created, part, parts, data } = payload;
        if (typeof transferId !== 'string' || typeof id !== 'string' || typeof mimeType !== 'string' || typeof data !== 'string') return;
        if (!Number.isInteger(part) || !Number.isInteger(parts) || (parts as number) < 1 || (part as number) >= (parts as number)) return;
        if ((parts as number) * FILE_CHUNK_CHARS > MAX_BOARD_IMAGE_DATAURL + FILE_CHUNK_CHARS) return;
        const key = `${from.userId}/${env.cid}/${transferId}`;
        let t = transfers.get(key);
        if (!t) {
            if (transfers.size >= MAX_PENDING_TRANSFERS) return;
            t = { parts: new Array(parts as number).fill(undefined), received: 0, meta: { id, mimeType, created }, startedAt: Date.now() };
            transfers.set(key, t);
        }
        if (t.parts.length !== parts || t.parts[part as number] !== undefined) return;
        t.parts[part as number] = data;
        t.received += 1;
        if (t.received < t.parts.length) return;
        transfers.delete(key);
        const dataURL = t.parts.join('');
        if (dataURL.length > MAX_BOARD_IMAGE_DATAURL || !IMAGE_DATAURL.test(dataURL)) return;
        knownFiles.add(id);
        opts.onRemoteChange();
        api.addFiles([{ id, mimeType, dataURL, created: finite(created) ? created : Date.now() } as BinaryFileData]);
    }

    function applySnapshotChunk(payload: Record<string, unknown>, env: IncomingEnvelope) {
        const { snapId, part, parts, data } = payload;
        if (typeof snapId !== 'string' || typeof data !== 'string') return;
        if (!Number.isInteger(part) || !Number.isInteger(parts) || (parts as number) < 1 || (parts as number) > 400 || (part as number) >= (parts as number)) return;
        const key = `${env.from.userId}/${env.cid}/snap/${snapId}`;
        let t = transfers.get(key);
        if (!t) {
            if (transfers.size >= MAX_PENDING_TRANSFERS) return;
            t = { parts: new Array(parts as number).fill(undefined), received: 0, meta: {}, startedAt: Date.now() };
            transfers.set(key, t);
        }
        if (t.parts.length !== parts || t.parts[part as number] !== undefined) return;
        t.parts[part as number] = data;
        t.received += 1;
        if (t.received < t.parts.length) return;
        transfers.delete(key);
        try {
            applyElements(JSON.parse(t.parts.join('')));
        } catch {
            console.warn('[Board] état complet illisible');
        }
    }

    // ── État complet (arrivée en cours de session, trou dans les seq) ─────────

    function requestResync() {
        if (resyncTimer) return;
        resyncTimer = setTimeout(() => { resyncTimer = null; void requestSnapshot(); }, 500);
    }

    async function requestSnapshot() {
        if (!ctx) return;
        await emitAck('board:snapshot-request', { fileId, sessionId: ctx.sessionId });
    }

    function sendSnapshot(to: IncomingEnvelope['from']) {
        return enqueue(async () => {
            if (!ctx || !canWrite.value) return;
            const json = JSON.stringify(api.getSceneElementsIncludingDeleted());
            const parts = Math.max(1, Math.ceil(json.length / MAX_JSON_CHARS));
            const snapId = newClientId();
            // `toSocket` est chiffré : le serveur ne peut pas remettre cet état complet à un autre participant.
            for (let part = 0; part < parts; part++) {
                const env = await seal('snapshot', 'd', {
                    snapId, part, parts, toSocket: to.socketId, data: json.slice(part * MAX_JSON_CHARS, (part + 1) * MAX_JSON_CHARS),
                }, to.socketId);
                if (!env || !(await send('board:snapshot', env))) return;
            }
            const files = api.getFiles();
            for (const el of api.getSceneElements()) {
                if (el.type === 'image' && el.fileId && files[el.fileId]) await sendFile(files[el.fileId]!, 'd', to.socketId);
            }
        });
    }

    // ── Curseurs et participants ─────────────────────────────────────────────

    function renderCollaborators() {
        if (collaboratorsFrame) return;
        collaboratorsFrame = requestAnimationFrame(() => {
            collaboratorsFrame = 0;
            if (!stopped.value) api.updateScene({ collaborators: new Map(collaborators) });
        });
    }

    /** Membres dont le pointeur est sur le tableau (Présents : « aller au curseur »). */
    const pointerOwners = shallowRef<ReadonlySet<string>>(new Set());
    function refreshPointerOwners() {
        const next = new Set<string>();
        for (const c of collaborators.values()) if (c.pointer && c.id) next.add(c.id);
        const prev = pointerOwners.value;
        if (next.size !== prev.size || [...next].some((id) => !prev.has(id))) pointerOwners.value = next;
    }

    function upsertCollaborator(peer: BoardPeer, patch: Partial<Collaborator> = {}) {
        const id = peer.socketId as SocketId;
        collaborators.set(id, { ...collaborators.get(id), id: peer.userId, socketId: id, username: opts.displayName(peer.userId), ...patch });
        if (patch.pointer) refreshPointerOwners();
        renderCollaborators();
    }

    /** Centre la vue sur le pointeur d'un participant ; faux s'il n'est pas sur le tableau. */
    function locate(userId: string): boolean {
        const pointer = [...collaborators.values()].find((c) => c.id === userId && c.pointer)?.pointer;
        if (!pointer) return false;
        const { width, height, zoom } = api.getAppState();
        api.updateScene({
            appState: { scrollX: width / 2 / zoom.value - pointer.x, scrollY: height / 2 / zoom.value - pointer.y },
            captureUpdate: excalidraw.CaptureUpdateAction.NEVER,
        });
        return true;
    }

    function setPeers(list: BoardPeer[]) {
        const next = new Map<string, BoardPeer>();
        for (const p of list) {
            if (p.socketId === mySocketId.value) {
                if (p.canWrite !== canWrite.value) { canWrite.value = p.canWrite; opts.onCanWrite(p.canWrite); }
                continue;
            }
            next.set(p.socketId, p);
        }
        for (const id of collaborators.keys()) if (!next.has(id)) collaborators.delete(id);
        refreshPointerOwners();
        peers.value = next;
        for (const p of next.values()) upsertCollaborator(p);
        renderCollaborators();
    }

    function onPointer(payload: { pointer: { x: number; y: number; tool: 'pointer' | 'laser' }; button: 'down' | 'up' }) {
        pendingPointer = { x: payload.pointer.x, y: payload.pointer.y, tool: payload.pointer.tool, button: payload.button };
        if (pointerTimer || !ctx || peers.value.size === 0) return;
        pointerTimer = setTimeout(async () => {
            pointerTimer = null;
            const p = pendingPointer;
            pendingPointer = null;
            if (!p || !ctx) return;
            const env = await seal('pointer', 'p', { ...p, selected: Object.keys(api.getAppState().selectedElementIds ?? {}).slice(0, 50) });
            if (env) socket.value?.emit('board:pointer', env);
        }, POINTER_MS);
    }

    // ── Événements du serveur ────────────────────────────────────────────────

    const handlers: Record<string, (data: any) => void> = {
        'board:peer-joined': (d) => {
            if (d?.fileId !== fileId || !d.peer) return;
            setPeers([...peers.value.values(), d.peer]);
        },
        'board:peer-left': (d) => {
            if (d?.fileId !== fileId || !d.peer) return;
            setPeers([...peers.value.values()].filter((p) => p.socketId !== d.peer.socketId));
        },
        'board:key': (d) => {
            if (d?.fileId !== fileId || d.sessionId !== sessionId.value || ctx) return;
            void ensureKey(d.wrappedKey);
        },
        'board:session': (d) => {
            if (d?.fileId !== fileId || !Array.isArray(d.peers)) return;
            setPeers(d.peers);
            if (d.sessionId !== sessionId.value) {
                // Session renouvelée (retrait d'un membre, rotation) : nouvelle clé, les envois reprennent ensuite.
                sessionId.value = d.sessionId;
                ctx = null;
                void ensureKey(null);
            }
        },
        'board:evicted': (d) => {
            if (d?.fileId !== fileId) return;
            stop(false);
            opts.onEvicted(d.reason);
        },
        'board:op': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'b');
            if (!payload) return;
            if (env.type === 'op' && typeof payload.saved === 'string') opts.onPeerSaved(payload.saved.slice(0, 200));
            else if (env.type === 'op') applyElements(payload.elements);
            else if (env.type === 'file-chunk') applyFileChunk(payload, env.from, env);
        },
        'board:snapshot': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'd');
            if (!payload || payload.toSocket !== mySocketId.value) return;
            if (env.type === 'snapshot') applySnapshotChunk(payload, env);
            else if (env.type === 'file-chunk') applyFileChunk(payload, env.from, env);
        },
        'board:snapshot-request': (d) => {
            if (d?.fileId !== fileId || d.sessionId !== ctx?.sessionId || !d.from?.socketId) return;
            void sendSnapshot(d.from);
        },
        'board:pointer': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'p');
            if (!payload || !finite(payload.x) || !finite(payload.y)) return;
            const peer = peers.value.get(env.from.socketId);
            if (!peer) return;
            upsertCollaborator(peer, {
                pointer: { x: payload.x, y: payload.y, tool: payload.tool === 'laser' ? 'laser' : 'pointer' },
                button: payload.button === 'down' ? 'down' : 'up',
                selectedElementIds: Object.fromEntries((Array.isArray(payload.selected) ? payload.selected : [])
                    .filter((id): id is string => typeof id === 'string').slice(0, 50).map((id) => [id, true])) as AppState['selectedElementIds'],
            });
        },
    };

    const onReconnect = () => { if (!stopped.value) void join(); };

    // ── Cycle de vie ─────────────────────────────────────────────────────────

    async function join(): Promise<void> {
        const s = socket.value;
        if (!s) return;
        ready.value = false;
        ctx = null;
        const r = await emitAck('board:join', { fileId });
        if (!r.ok) {
            // Hors périmètre (MP…), accès refusé ou hors ligne : on reste en édition seule, sans bruit.
            if (r.error !== 'not_found' && r.error !== 'offline') console.warn('[Board] entrée refusée', r.error);
            return;
        }
        mySocketId.value = s.id ?? null;
        sessionId.value = r.sessionId as string;
        canWrite.value = r.canWrite as boolean;
        opts.onCanWrite(canWrite.value);
        setPeers(r.peers as BoardPeer[]);
        // Base du diff : ce qui est déjà affiché (fichier enregistré) n'est pas renvoyé aux pairs.
        sentVersions.clear();
        for (const el of api.getSceneElementsIncludingDeleted()) sentVersions.set(el.id, el.version);
        knownFiles.clear();
        for (const id of Object.keys(api.getFiles())) knownFiles.add(id);
        await ensureKey((r.wrappedKey as WrappedBoardKey | null) ?? null);
        if (!ctx) return;
        ready.value = true;
        if ([...peers.value.values()].some((p) => p.canWrite)) await requestSnapshot();
    }

    async function start(): Promise<void> {
        const ref = await useWSocket();
        if (!ref.value || stopped.value) return;
        socket.value = ref.value;
        for (const [event, handler] of Object.entries(handlers)) socket.value.on(event, handler);
        socket.value.on('connect', onReconnect);
        await join();
        saveTimer = setInterval(() => {
            if (live.value && isSaver.value && opts.isDirty()) void opts.save('interval');
        }, SAVE_EVERY_MS);
    }

    function stop(notify = true) {
        if (stopped.value) return;
        stopped.value = true;
        ready.value = false;
        ctx = null;
        for (const t of [flushTimer, pointerTimer, resyncTimer]) if (t) clearTimeout(t);
        if (saveTimer) clearInterval(saveTimer);
        if (collaboratorsFrame) cancelAnimationFrame(collaboratorsFrame);
        const s = socket.value;
        if (s) {
            for (const [event, handler] of Object.entries(handlers)) s.off(event, handler);
            s.off('connect', onReconnect);
            if (notify) s.emit('board:leave', { fileId });
        }
        peers.value = new Map();
        collaborators.clear();
    }

    /**
     * Fermeture : les dernières modifications partent aux pairs, puis l'élu enregistre. Un non-élu n'enregistre
     * pas (l'élu le fera) ; seul, on revient au cas d'un éditeur seul (alerte de modifications non enregistrées).
     */
    async function leave(): Promise<void> {
        if (stopped.value) return;
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
        await flush();
        if (live.value && isSaver.value && opts.isDirty()) await opts.save('leave');
        // L'annonce « enregistré » est partie avant de couper (sinon les autres resteraient « non enregistré »).
        await sending;
        stop();
    }

    /** Après un enregistrement par l'élu : les pairs dont la scène est identique n'ont plus rien en attente. */
    function announceSaved(fingerprint: string): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || peers.value.size === 0) return;
            const env = await seal('op', 'b', { saved: fingerprint });
            if (env) await send('board:op', env);
        });
    }

    function onLocalChange(_elements: readonly OrderedExcalidrawElement[], _appState: AppState, _files: BinaryFiles) {
        if (ctx && canWrite.value) scheduleFlush();
    }

    return { start, leave, stop, onLocalChange, onPointer, announceSaved, locate, live, isSaver, peers, pointerOwners, canWrite, ready };
}

export type BoardSession = ReturnType<typeof useBoardSession>;
