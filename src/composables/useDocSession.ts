/**
 * Collaboration en direct sur un document Markdown (DocEditor.vue), chiffrée de bout en bout.
 *
 * Même relais et même chiffrement que le tableau blanc (useBoardSession.ts, boardCrypto.ts) : salon
 * `board:<fileId>` de synco_api, qui ne lit rien, clé de session AES-256-GCM emballée par la clé du space ou du
 * salon. Ce qui circule ici, ce sont des mises à jour Yjs (docSync.ts pour le format).
 *
 *   - entrée : si un écrivain est déjà là, son état complet est demandé et le document part de lui ; sinon le
 *     document part du fichier enregistré (docSeed.ts, identique chez tous ceux qui ouvrent le même fichier) ;
 *   - envoi : mises à jour Yjs locales regroupées (~12/s au plus), découpées si elles sont grosses ;
 *   - réception : déchiffrement (AAD : fichier, session, expéditeur, instance, type, seq), contrôle du `seq`,
 *     de la lignée, puis `Y.applyUpdate` ; un trou dans les `seq` redemande l'état complet (idempotent) ;
 *   - présence : awareness de y-protocols, filtrée (docSync.sanitizeAwareness) ;
 *   - enregistrement : l'écrivain présent de plus petit identifiant de socket (même élection que le tableau).
 * Sans session (MP, support, hors ligne, refus), le document part du fichier et l'édition reste locale.
 */
import { computed, ref, shallowRef } from 'vue';
import type { Socket } from 'socket.io-client';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import useWSocket from '@/composables/useWSocket';
import {
    BoardCryptoError, SeqTracker, createSessionKey, fromBase64, newClientId, openMessage, openSessionKey, sealMessage, toBase64,
    type BoardEnvelope, type BoardMessageType, type BoardSessionContext, type IncomingEnvelope, type WrappedBoardKey,
} from '@/services/whiteboard/boardCrypto';
import { electSaver } from '@/services/whiteboard/boardSync';
import { PartAssembler, isLineage, sanitizeAwareness, splitParts } from '@/services/docEditor/docSync';

export interface DocPeer { userId: string; socketId: string; canWrite: boolean }

/** Origine des changements appliqués depuis le réseau (pas renvoyés, hors historique d'annulation). */
export const REMOTE_ORIGIN = Symbol('doc-remote');

export interface DocSessionOptions {
    fileId: string;
    userId: string;
    doc: Y.Doc;
    awareness: Awareness;
    /** Met le document initial tiré du fichier dans `doc` et rend sa lignée (docSeed.seedClientId). */
    seed: () => Promise<number>;
    /** `false` : pas de session en direct (MP, support…), le document part du fichier. */
    collaborative: boolean;
    kekAt: (keyVersion: number) => Promise<CryptoKey>;
    keyVersion: () => number;
    displayName: (userId: string) => string;
    colorOf: (userId: string) => string;
    onCanWrite: (canWrite: boolean) => void;
    onEvicted: (reason?: string) => void;
    onFailure: (message: string) => void;
    /** Le document de la session ne descend pas du nôtre (fichier changé pendant une coupure) : recharger. */
    onDiverged: () => void;
    save: (reason: 'interval' | 'leave') => Promise<void>;
    isDirty: () => boolean;
    onPeerSaved: (fingerprint: string) => void;
    /**
     * Sessions ooxml (Word, Excel) : ajoute à la présence reçue le champ `presence`, dont la charge passe par
     * ce validateur (celui de l'éditeur) ; l'identité vient toujours de l'expéditeur.
     */
    ooxmlPresence?: (raw: Record<string, unknown>) => object;
}

const OP_FLUSH_MS = 80;
const AWARENESS_MS = 50;
const SAVE_EVERY_MS = 15_000;
const ACK_TIMEOUT_MS = 10_000;
/** Attente de l'état complet d'un écrivain présent avant de partir du fichier. */
const SNAPSHOT_WAIT_MS = 5_000;

type AckResult = { ok: true; [k: string]: unknown } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function useDocSession(opts: DocSessionOptions) {
    const { fileId, userId, doc, awareness } = opts;
    const cid = newClientId();

    const socket = shallowRef<Socket | null>(null);
    const sessionId = ref<string | null>(null);
    const ready = ref(false);
    /** Le document affiché a une base (fichier ou état d'un pair) : l'éditeur peut s'ouvrir. */
    const synced = ref(false);
    const canWrite = ref(false);
    const peers = ref(new Map<string, DocPeer>());
    const mySocketId = ref<string | null>(null);
    const stopped = ref(false);

    let lineage: number | null = null;
    let ctx: BoardSessionContext | null = null;
    let seq = { b: 0, d: 0, p: 0 };
    let seqSession: string | null = null;
    const tracker = new SeqTracker();
    const assembler = new PartAssembler();
    const claims = new Map<number, string>();
    let pendingUpdates: Uint8Array[] = [];
    /** Reçu avant d'avoir une base : appliqué ensuite (ou refusé si la lignée ne correspond pas). */
    let earlyOps: { update: Uint8Array; lineage: number }[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let awarenessTimer: ReturnType<typeof setTimeout> | null = null;
    let awarenessDirty = false;
    let snapshotTimer: ReturnType<typeof setTimeout> | null = null;
    let saveTimer: ReturnType<typeof setInterval> | null = null;
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;
    let keyTask: Promise<void> | null = null;
    let sending: Promise<void> = Promise.resolve();
    let seeding: Promise<void> | null = null;

    const live = computed(() => ready.value && peers.value.size > 0);
    const saverSocketId = computed(() => {
        const writers = [...peers.value.values()].filter((p) => p.canWrite).map((p) => p.socketId);
        if (canWrite.value && mySocketId.value) writers.push(mySocketId.value);
        return electSaver(writers);
    });
    const isSaver = computed(() => !live.value || (canWrite.value && !!mySocketId.value && saverSocketId.value === mySocketId.value));

    // ── Base du document ─────────────────────────────────────────────────────

    /** Part du fichier enregistré (une seule fois). Aussi quand la collaboration s'est arrêtée : l'édition seule continue. */
    function seedFromFile(): Promise<void> {
        seeding ??= (async () => {
            const l = await opts.seed();
            lineage = l;
            synced.value = true;
            drainEarlyOps();
        })();
        return seeding;
    }

    function adoptBase(update: Uint8Array, l: number) {
        if (synced.value) {
            if (l !== lineage) return diverge();
            Y.applyUpdate(doc, update, REMOTE_ORIGIN);
            return;
        }
        if (snapshotTimer) { clearTimeout(snapshotTimer); snapshotTimer = null; }
        lineage = l;
        Y.applyUpdate(doc, update, REMOTE_ORIGIN);
        synced.value = true;
        seeding = Promise.resolve();
        drainEarlyOps();
    }

    function drainEarlyOps() {
        const ops = earlyOps;
        earlyOps = [];
        for (const op of ops) applyRemote(op.update, op.lineage);
    }

    function applyRemote(update: Uint8Array, l: number) {
        if (!synced.value) {
            if (earlyOps.length < 500) earlyOps.push({ update, lineage: l });
            return;
        }
        if (l !== lineage) return diverge();
        try {
            Y.applyUpdate(doc, update, REMOTE_ORIGIN);
        } catch (error) {
            console.warn('[Doc] mise à jour illisible', error);
        }
    }

    let diverged = false;
    function diverge() {
        if (diverged) return;
        diverged = true;
        stop();
        opts.onDiverged();
    }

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

    async function send(event: 'board:op' | 'board:snapshot', env: BoardEnvelope): Promise<boolean> {
        for (let attempt = 0; attempt < 8; attempt++) {
            const r = await emitAck(event, env);
            if (r.ok) return true;
            if (r.error !== 'rate_limited') return false;
            await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
        return false;
    }

    function enqueue(task: () => Promise<unknown>): Promise<void> {
        sending = sending.then(task).then(() => undefined, (e) => console.warn('[Doc] envoi', e));
        return sending;
    }

    async function seal(type: BoardMessageType, channel: 'b' | 'd' | 'p', payload: unknown, to?: string) {
        if (!ctx) return null;
        seq[channel] += 1;
        return sealMessage(ctx, { userId, cid }, type, seq[channel], payload, to);
    }

    /** Mise à jour Yjs vers tous (`op`) ou vers un seul arrivant (`snapshot`), découpée si besoin. */
    async function sendUpdate(update: Uint8Array, to?: string): Promise<boolean> {
        if (lineage === null) return false;
        const data = toBase64(update);
        const parts = splitParts(data);
        const event = to ? 'board:snapshot' : 'board:op';
        const type: BoardMessageType = to ? 'snapshot' : 'op';
        const channel = to ? 'd' : 'b';
        if (parts.length === 1 && !to) {
            const env = await seal(type, channel, { u: data, l: lineage });
            return !!env && send(event, env);
        }
        const x = newClientId();
        for (let part = 0; part < parts.length; part++) {
            const env = await seal(type, channel, { x, part, parts: parts.length, data: parts[part], l: lineage, ...(to ? { toSocket: to } : {}) }, to);
            if (!env || !(await send(event, env))) return false;
        }
        return true;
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
                if (!r.ok) return;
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
            assembler.clear();
        } catch (error) {
            // Clé illisible : jamais de repli (ni clé de remplacement, ni clair) ; la collaboration s'arrête.
            console.error('[Doc] clé de session', error);
            opts.onFailure(error instanceof BoardCryptoError
                ? 'La clé de collaboration de ce document est illisible : la modification à plusieurs est désactivée.'
                : 'La collaboration en direct n\'a pas pu démarrer.');
            stop();
        }
    }

    function ensureKey(wrapped: WrappedBoardKey | null): Promise<void> {
        keyTask = (keyTask ?? Promise.resolve()).then(() => (ctx?.sessionId === sessionId.value ? undefined : adoptKey(wrapped)));
        return keyTask;
    }

    // ── Envoi des modifications locales ──────────────────────────────────────

    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
        if (origin === REMOTE_ORIGIN || !synced.value) return;
        pendingUpdates.push(update);
        scheduleFlush();
    };

    function scheduleFlush() {
        if (flushTimer || !ctx || !canWrite.value || pendingUpdates.length === 0) return;
        flushTimer = setTimeout(() => { flushTimer = null; void flush(); }, OP_FLUSH_MS);
    }

    function flush(): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || pendingUpdates.length === 0) return;
            const update = pendingUpdates.length === 1 ? pendingUpdates[0]! : Y.mergeUpdates(pendingUpdates);
            pendingUpdates = [];
            if (!(await sendUpdate(update))) requestResync();
        });
    }

    /** Tout notre état à tous (retour après une coupure : ce qui a été tapé hors ligne part aux autres). */
    function broadcastState(): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || !synced.value) return;
            pendingUpdates = [];
            await sendUpdate(Y.encodeStateAsUpdate(doc));
        });
    }

    // ── Réception ────────────────────────────────────────────────────────────

    async function receive(env: IncomingEnvelope, channel: 'b' | 'd' | 'p'): Promise<Record<string, unknown> | null> {
        if (!ctx || env.fileId !== fileId || env.sessionId !== ctx.sessionId || !env.from?.userId) return null;
        let payload: unknown;
        try {
            payload = await openMessage(ctx, env);
        } catch (error) {
            console.warn('[Doc] message refusé', (error as Error).message);
            return null;
        }
        if (!isRecord(payload)) return null;
        const verdict = tracker.check(`${env.from.userId}/${env.cid}/${channel}`, env.seq ?? 0, channel === 'b');
        if (verdict === 'replay') return null;
        if (verdict === 'gap') requestResync();
        return payload;
    }

    /** Mise à jour complète (un message ou le dernier morceau), décodée ; `null` si incomplète ou invalide. */
    function updateFrom(payload: Record<string, unknown>, stream: string): { update: Uint8Array; lineage: number } | null {
        if (!isLineage(payload.l)) return null;
        const data = typeof payload.u === 'string' ? payload.u : assembler.add(stream, payload);
        if (data === null || data.length === 0) return null;
        try {
            return { update: fromBase64(data), lineage: payload.l };
        } catch {
            return null;
        }
    }

    // ── État complet ─────────────────────────────────────────────────────────

    function requestResync() {
        if (resyncTimer) return;
        resyncTimer = setTimeout(() => { resyncTimer = null; void requestSnapshot(); }, 500);
    }

    async function requestSnapshot(): Promise<boolean> {
        if (!ctx) return false;
        const r = await emitAck('board:snapshot-request', { fileId, sessionId: ctx.sessionId });
        return r.ok;
    }

    function sendSnapshot(to: IncomingEnvelope['from']) {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || !synced.value) return;
            await sendUpdate(Y.encodeStateAsUpdate(doc), to.socketId);
        });
    }

    // ── Présence ─────────────────────────────────────────────────────────────

    const onAwarenessUpdate = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        if (origin === REMOTE_ORIGIN) return;
        if (![...added, ...updated, ...removed].includes(doc.clientID)) return;
        awarenessDirty = true;
        if (awarenessTimer) return;
        awarenessTimer = setTimeout(() => { awarenessTimer = null; void sendAwareness(); }, AWARENESS_MS);
    };

    async function sendAwareness() {
        if (!awarenessDirty || !ctx || peers.value.size === 0) return;
        awarenessDirty = false;
        const env = await seal('pointer', 'p', { a: toBase64(encodeAwarenessUpdate(awareness, [doc.clientID])) });
        if (env) socket.value?.emit('board:pointer', env);
    }

    function forgetPeerPresence(socketId: string) {
        const ids = [...claims].filter(([, s]) => s === socketId).map(([id]) => id);
        for (const id of ids) claims.delete(id);
        if (ids.length) removeAwarenessStates(awareness, ids, REMOTE_ORIGIN);
    }

    function setPeers(list: DocPeer[]) {
        const next = new Map<string, DocPeer>();
        for (const p of list) {
            if (p.socketId === mySocketId.value) {
                if (p.canWrite !== canWrite.value) { canWrite.value = p.canWrite; opts.onCanWrite(p.canWrite); }
                continue;
            }
            next.set(p.socketId, p);
        }
        for (const id of peers.value.keys()) if (!next.has(id)) forgetPeerPresence(id);
        const arrived = [...next.keys()].some((id) => !peers.value.has(id));
        peers.value = next;
        // Un arrivant doit voir notre curseur sans attendre qu'on bouge.
        if (arrived) { awarenessDirty = true; void sendAwareness(); }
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
                // Session renouvelée (retrait d'un membre, rotation) : nouvelle clé, puis remise à niveau mutuelle.
                sessionId.value = d.sessionId;
                ctx = null;
                void ensureKey(null).then(async () => {
                    if (!ctx) return;
                    await broadcastState();
                    if ([...peers.value.values()].some((p) => p.canWrite)) await requestSnapshot();
                });
            }
        },
        'board:evicted': (d) => {
            if (d?.fileId !== fileId) return;
            stop(false);
            opts.onEvicted(d.reason);
        },
        'board:op': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'b');
            if (!payload || env.type !== 'op') return;
            if (typeof payload.saved === 'string') return opts.onPeerSaved(payload.saved.slice(0, 200));
            const r = updateFrom(payload, `${env.from.userId}/${env.cid}/b`);
            if (r) applyRemote(r.update, r.lineage);
        },
        'board:snapshot': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'd');
            if (!payload || env.type !== 'snapshot' || payload.toSocket !== mySocketId.value) return;
            const r = updateFrom(payload, `${env.from.userId}/${env.cid}/d`);
            if (r) adoptBase(r.update, r.lineage);
        },
        'board:snapshot-request': (d) => {
            if (d?.fileId !== fileId || d.sessionId !== ctx?.sessionId || !d.from?.socketId) return;
            void sendSnapshot(d.from);
        },
        'board:pointer': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'p');
            if (!payload || typeof payload.a !== 'string' || payload.a.length > 2048) return;
            const peer = peers.value.get(env.from.socketId);
            if (!peer) return;
            let raw: Uint8Array;
            try { raw = fromBase64(payload.a); } catch { return; }
            const { update } = sanitizeAwareness(raw, {
                socketId: peer.socketId,
                user: { id: peer.userId, name: opts.displayName(peer.userId), color: opts.colorOf(peer.userId) },
            }, claims, doc.clientID, undefined, opts.ooxmlPresence);
            if (update) applyAwarenessUpdate(awareness, update, REMOTE_ORIGIN);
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
            if (r.error !== 'not_found' && r.error !== 'offline') console.warn('[Doc] entrée refusée', r.error);
            return void seedFromFile();
        }
        mySocketId.value = s.id ?? null;
        sessionId.value = r.sessionId as string;
        canWrite.value = r.canWrite as boolean;
        opts.onCanWrite(canWrite.value);
        setPeers(r.peers as DocPeer[]);
        await ensureKey((r.wrappedKey as WrappedBoardKey | null) ?? null);
        if (!ctx) return void seedFromFile();
        ready.value = true;
        const writerHere = [...peers.value.values()].some((p) => p.canWrite);
        if (synced.value) {
            // Retour après une coupure : nos changements aux autres, les leurs à nous.
            await broadcastState();
            if (writerHere) await requestSnapshot();
            return;
        }
        if (writerHere && await requestSnapshot()) {
            snapshotTimer = setTimeout(() => { snapshotTimer = null; void seedFromFile(); }, SNAPSHOT_WAIT_MS);
        } else {
            await seedFromFile();
        }
    }

    async function start(): Promise<void> {
        doc.on('update', onDocUpdate);
        awareness.on('update', onAwarenessUpdate);
        if (!opts.collaborative) return seedFromFile();
        const wsRef = await useWSocket();
        if (stopped.value) return;
        if (!wsRef.value) return seedFromFile();
        socket.value = wsRef.value;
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
        for (const t of [flushTimer, awarenessTimer, resyncTimer, snapshotTimer]) if (t) clearTimeout(t);
        if (saveTimer) clearInterval(saveTimer);
        doc.off('update', onDocUpdate);
        awareness.off('update', onAwarenessUpdate);
        const s = socket.value;
        if (s) {
            for (const [event, handler] of Object.entries(handlers)) s.off(event, handler);
            s.off('connect', onReconnect);
            if (notify) s.emit('board:leave', { fileId });
        }
        const others = [...awareness.getStates().keys()].filter((id) => id !== doc.clientID);
        if (others.length) removeAwarenessStates(awareness, others, REMOTE_ORIGIN);
        claims.clear();
        peers.value = new Map();
    }

    /** Fermeture : les dernières modifications partent, l'élu enregistre, puis on quitte la session. */
    async function leave(): Promise<void> {
        if (stopped.value) return;
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
        await flush();
        if (live.value && isSaver.value && opts.isDirty()) await opts.save('leave');
        await sending;
        stop();
    }

    function announceSaved(fingerprint: string): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || peers.value.size === 0) return;
            const env = await seal('op', 'b', { saved: fingerprint });
            if (env) await send('board:op', env);
        });
    }

    return { start, leave, stop, announceSaved, live, isSaver, peers, canWrite, ready, synced };
}

export type DocSession = ReturnType<typeof useDocSession>;
