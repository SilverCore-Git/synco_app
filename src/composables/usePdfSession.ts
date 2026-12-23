/**
 * Collaboration en direct sur un PDF (PdfEditor.vue), chiffrée de bout en bout.
 *
 * Même relais et même chiffrement que le tableau blanc et le .md (useDocSession.ts) : salon `board:<fileId>`
 * de synco_api, qui ne lit rien, clé de session AES-256-GCM emballée par la clé du space ou du salon. Ce qui
 * circule ici, ce sont les enregistrements de synchronisation d'EmbedPDF (`sync: 'client'`), une ligne par
 * annotation, le dernier écrit l'emportant (pdfSync.ts pour le format) :
 *
 *   - base : les enregistrements ne valent que sur les octets exacts du PDF ouvert. Le premier arrivé part du
 *     fichier ; un arrivant reçoit d'un écrivain présent le PDF de départ de la session et l'état complet
 *     (le fichier enregistré entre-temps a d'autres octets) ;
 *   - envoi : enregistrements des écritures locales regroupés (~12/s au plus), découpés s'ils sont gros ;
 *   - réception : déchiffrement, contrôle du `seq` et de la base, puis `sync.apply` au nom de l'expéditeur
 *     (identité tirée de l'enveloppe, droits du relais) : publié comme écriture distante, hors annulation ;
 *   - curseurs : position relative dans la page, ~20/s au plus ;
 *   - enregistrement : l'écrivain présent de plus petit identifiant de socket (même élection que le tableau).
 * Sans session (MP, support, hors ligne, refus), le PDF part du fichier et l'édition reste locale.
 */
import { computed, ref, shallowRef } from 'vue';
import type { Socket } from 'socket.io-client';
import type { ClientDocumentSync, SyncChange, SyncSnapshot } from '@embedpdf/engine';
import useWSocket from '@/composables/useWSocket';
import {
    BoardCryptoError, SeqTracker, createSessionKey, newClientId, openMessage, openSessionKey, sealMessage,
    type BoardEnvelope, type BoardMessageType, type BoardSessionContext, type IncomingEnvelope, type WrappedBoardKey,
} from '@/services/whiteboard/boardCrypto';
import { electSaver } from '@/services/whiteboard/boardSync';
import { PartAssembler, splitParts } from '@/services/docEditor/docSync';
import {
    PEER_WRITE_SCOPE, decodeSnapshot, decodeSync, encodeSnapshot, encodeSync, isBaseId, namePrefixOf, readCursor,
    roundCursor, sha256Hex, type PdfCursor,
} from '@/services/pdfEditor/pdfSync';

export interface PdfPeer { userId: string; socketId: string; canWrite: boolean }

export interface PdfSessionOptions {
    fileId: string;
    userId: string;
    /** Le PDF tel qu'enregistré, déchiffré : la base si personne n'est là. */
    fileBytes: Uint8Array;
    /** `false` : pas de session en direct (MP, support…), le PDF part du fichier. */
    collaborative: boolean;
    kekAt: (keyVersion: number) => Promise<CryptoKey>;
    keyVersion: () => number;
    displayName: (userId: string) => string;
    /** Le PDF à ouvrir (fichier ou base de la session) ; rappelé si la session suit une autre base. */
    onBase: (bytes: Uint8Array) => void;
    onCanWrite: (canWrite: boolean) => void;
    onEvicted: (reason?: string) => void;
    onFailure: (message: string) => void;
    /** Des enregistrements d'un autre participant ont été appliqués. */
    onRemoteChange: () => void;
    save: (reason: 'interval' | 'leave') => Promise<void>;
    isDirty: () => boolean;
    /** Un autre participant a enregistré : `blobId` est la nouvelle version du fichier. */
    onPeerSaved: (blobId: string) => void;
}

const OP_FLUSH_MS = 80;
const POINTER_MS = 50;
const SAVE_EVERY_MS = 15_000;
const ACK_TIMEOUT_MS = 10_000;
/** Attente du début de l'état complet d'un écrivain présent avant de partir du fichier. */
const SNAPSHOT_WAIT_MS = 6_000;
/** Une fois les premiers morceaux reçus : un gros PDF peut prendre du temps. */
const SNAPSHOT_TRANSFER_MS = 90_000;

type AckResult = { ok: true; [k: string]: unknown } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function usePdfSession(opts: PdfSessionOptions) {
    const { fileId, userId } = opts;
    const cid = newClientId();

    const socket = shallowRef<Socket | null>(null);
    const sessionId = ref<string | null>(null);
    const ready = ref(false);
    /** Une base est choisie (fichier ou session) : l'éditeur peut s'ouvrir. */
    const based = ref(false);
    const canWrite = ref(false);
    const peers = ref(new Map<string, PdfPeer>());
    /** Curseur de chaque pair présent (socket → position), `null` hors des pages. */
    const cursors = ref(new Map<string, PdfCursor | null>());
    const mySocketId = ref<string | null>(null);
    const stopped = ref(false);

    let base: { id: string; bytes: Uint8Array } | null = null;
    let sync: ClientDocumentSync | null = null;
    let stopSync: (() => void) | null = null;
    /** État reçu avec la base, appliqué dès que le moteur a ouvert le PDF. */
    let pendingState: SyncSnapshot | null = null;
    /** Reçu avant que le moteur soit prêt : appliqué ensuite. */
    let earlyOps: { change: SyncChange; from: PdfPeer }[] = [];
    let ctx: BoardSessionContext | null = null;
    let seq = { b: 0, d: 0, p: 0 };
    let seqSession: string | null = null;
    const tracker = new SeqTracker();
    const assembler = new PartAssembler();
    let pendingChanges: SyncChange[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let pointerTimer: ReturnType<typeof setTimeout> | null = null;
    let myCursor: PdfCursor | null = null;
    let cursorDirty = false;
    let snapshotTimer: ReturnType<typeof setTimeout> | null = null;
    let saveTimer: ReturnType<typeof setInterval> | null = null;
    let resyncTimer: ReturnType<typeof setTimeout> | null = null;
    let keyTask: Promise<void> | null = null;
    let sending: Promise<void> = Promise.resolve();

    const live = computed(() => ready.value && peers.value.size > 0);
    const saverSocketId = computed(() => {
        const writers = [...peers.value.values()].filter((p) => p.canWrite).map((p) => p.socketId);
        if (canWrite.value && mySocketId.value) writers.push(mySocketId.value);
        return electSaver(writers);
    });
    const isSaver = computed(() => !live.value || (canWrite.value && !!mySocketId.value && saverSocketId.value === mySocketId.value));

    // ── Base ─────────────────────────────────────────────────────────────────

    async function adoptBase(bytes: Uint8Array, state: SyncSnapshot | null): Promise<void> {
        if (snapshotTimer) { clearTimeout(snapshotTimer); snapshotTimer = null; }
        const id = await sha256Hex(bytes);
        if (base?.id === id && sync) {
            // Même base (resynchronisation) : seul l'état compte.
            if (state) await applyState(state);
            return;
        }
        detach();
        base = { id, bytes };
        pendingState = state;
        earlyOps = [];
        based.value = true;
        opts.onBase(bytes);
    }

    /** Part du fichier enregistré. Aussi quand la collaboration s'est arrêtée : l'édition seule continue. */
    function baseFromFile(): Promise<void> {
        if (based.value) return Promise.resolve();
        return adoptBase(opts.fileBytes, null);
    }

    /** Le moteur a ouvert la base : la synchronisation démarre (état reçu, puis écritures des autres et les nôtres). */
    async function attach(s: ClientDocumentSync | null): Promise<void> {
        detach();
        sync = s;
        if (!s) return;
        stopSync = s.onChange((change) => {
            // Personne à qui l'envoyer : rien n'est gardé (un arrivant reçoit l'état complet, et un retour
            // après une coupure renvoie tout notre état).
            if (!ctx || !canWrite.value || peers.value.size === 0) return;
            pendingChanges.push(change);
            scheduleFlush();
        });
        const state = pendingState;
        pendingState = null;
        if (state) await applyState(state);
        const ops = earlyOps;
        earlyOps = [];
        for (const op of ops) await applyChange(op.change, op.from);
    }

    function detach() {
        stopSync?.();
        stopSync = null;
        sync = null;
        pendingChanges = [];
    }

    async function applyState(state: SyncSnapshot): Promise<void> {
        if (!sync) { pendingState = state; return; }
        try {
            // État complet de plusieurs auteurs, venu d'un écrivain authentifié : restauration de confiance.
            const r = await sync.apply(state);
            if (r.applied.length) opts.onRemoteChange();
        } catch (error) {
            console.warn('[Pdf] état refusé', error);
        }
    }

    async function applyChange(change: SyncChange, from: PdfPeer): Promise<void> {
        if (!sync) {
            if (earlyOps.length < 500) earlyOps.push({ change, from });
            return;
        }
        try {
            const r = await sync.apply(change, {
                author: {
                    identity: { userId: from.userId, displayName: opts.displayName(from.userId) },
                    scope: PEER_WRITE_SCOPE,
                    namePrefix: namePrefixOf(from.userId),
                },
            });
            if (r.dropped.length) console.warn('[Pdf] enregistrements écartés', r.dropped.map((d) => d.reason));
            if (r.applied.length) opts.onRemoteChange();
        } catch (error) {
            // Autre base (fichier changé pendant une coupure…) : l'état complet d'un écrivain remet d'aplomb.
            console.warn('[Pdf] modification refusée', error);
            requestResync();
        }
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
        sending = sending.then(task).then(() => undefined, (e) => console.warn('[Pdf] envoi', e));
        return sending;
    }

    async function seal(type: BoardMessageType, channel: 'b' | 'd' | 'p', payload: unknown, to?: string) {
        if (!ctx) return null;
        seq[channel] += 1;
        return sealMessage(ctx, { userId, cid }, type, seq[channel], payload, to);
    }

    /** Texte vers tous (`op`, champ `c`) ou vers un seul arrivant (`snapshot`), découpé si besoin. */
    async function sendText(data: string, to?: string): Promise<boolean> {
        if (!base) return false;
        const parts = splitParts(data);
        const event = to ? 'board:snapshot' : 'board:op';
        const type: BoardMessageType = to ? 'snapshot' : 'op';
        const channel = to ? 'd' : 'b';
        if (parts.length === 1 && !to) {
            const env = await seal(type, channel, { c: data, b: base.id });
            return !!env && send(event, env);
        }
        const x = newClientId();
        for (let part = 0; part < parts.length; part++) {
            const env = await seal(type, channel, { x, part, parts: parts.length, data: parts[part], b: base.id, ...(to ? { toSocket: to } : {}) }, to);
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
            // Même session après une reconnexion : les compteurs continuent (sinon pris pour des rejeux).
            if (seqSession !== sid) {
                seqSession = sid;
                seq = { b: 0, d: 0, p: 0 };
                tracker.reset();
            }
            assembler.clear();
        } catch (error) {
            // Clé illisible : jamais de repli (ni clé de remplacement, ni clair) ; la collaboration s'arrête.
            console.error('[Pdf] clé de session', error);
            opts.onFailure(error instanceof BoardCryptoError
                ? 'La clé de collaboration de ce PDF est illisible : la modification à plusieurs est désactivée.'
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
        if (flushTimer || !ctx || !canWrite.value || pendingChanges.length === 0) return;
        flushTimer = setTimeout(() => { flushTimer = null; void flush(); }, OP_FLUSH_MS);
    }

    /** Les enregistrements en attente, en un seul changement (même base ; le plus récent d'une clé l'emporte). */
    function takePending(): SyncChange | null {
        if (pendingChanges.length === 0) return null;
        const list = pendingChanges;
        pendingChanges = [];
        if (list.length === 1) return list[0]!;
        const last = list[list.length - 1]!;
        return {
            ...last,
            records: list.flatMap((c) => c.records),
            resources: Object.assign({}, ...list.map((c) => c.resources)),
        };
    }

    function flush(): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value) return;
            const change = takePending();
            if (change && !(await sendText(encodeSync(change)))) requestResync();
        });
    }

    /** Tout notre état à tous (retour après une coupure : ce qui a été fait hors ligne part aux autres). */
    function broadcastState(): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || !sync) return;
            pendingChanges = [];
            const state = await sync.snapshot();
            if (state.records.length) await sendText(encodeSync(state));
        });
    }

    // ── Réception ────────────────────────────────────────────────────────────

    async function receive(env: IncomingEnvelope, channel: 'b' | 'd' | 'p'): Promise<Record<string, unknown> | null> {
        if (!ctx || env.fileId !== fileId || env.sessionId !== ctx.sessionId || !env.from?.userId) return null;
        let payload: unknown;
        try {
            payload = await openMessage(ctx, env);
        } catch (error) {
            console.warn('[Pdf] message refusé', (error as Error).message);
            return null;
        }
        if (!isRecord(payload)) return null;
        const verdict = tracker.check(`${env.from.userId}/${env.cid}/${channel}`, env.seq ?? 0, channel === 'b');
        if (verdict === 'replay') return null;
        if (verdict === 'gap') requestResync();
        return payload;
    }

    /** Texte complet (un message ou le dernier morceau) ; `null` si incomplet ou invalide. */
    function textFrom(payload: Record<string, unknown>, stream: string): string | null {
        const data = typeof payload.c === 'string' ? payload.c : assembler.add(stream, payload);
        return data && data.length ? data : null;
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
            if (!ctx || !canWrite.value || !sync || !base) return;
            const state = await sync.snapshot();
            await sendText(encodeSnapshot(base.bytes, encodeSync(state)), to.socketId);
        });
    }

    // ── Curseurs ─────────────────────────────────────────────────────────────

    /** Notre curseur (page et position relative) ou `null` hors des pages. */
    function setCursor(c: PdfCursor | null) {
        const next = c ? roundCursor(c) : null;
        if (next?.pg === myCursor?.pg && next?.x === myCursor?.x && next?.y === myCursor?.y) return;
        myCursor = next;
        cursorDirty = true;
        if (pointerTimer) return;
        pointerTimer = setTimeout(() => { pointerTimer = null; void sendCursor(); }, POINTER_MS);
    }

    async function sendCursor() {
        if (!cursorDirty || !ctx || peers.value.size === 0) return;
        cursorDirty = false;
        const env = await seal('pointer', 'p', { cur: myCursor });
        if (env) socket.value?.emit('board:pointer', env);
    }

    function setPeers(list: PdfPeer[]) {
        const next = new Map<string, PdfPeer>();
        for (const p of list) {
            if (p.socketId === mySocketId.value) {
                if (p.canWrite !== canWrite.value) { canWrite.value = p.canWrite; opts.onCanWrite(p.canWrite); }
                continue;
            }
            next.set(p.socketId, p);
        }
        const arrived = [...next.keys()].some((id) => !peers.value.has(id));
        const kept = new Map([...cursors.value].filter(([id]) => next.has(id)));
        if (kept.size !== cursors.value.size) cursors.value = kept;
        peers.value = next;
        // Un arrivant doit voir notre curseur sans attendre qu'on bouge.
        if (arrived) { cursorDirty = true; void sendCursor(); }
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
            const from = peers.value.get(env.from.socketId);
            // Seuls les écrivains (selon le relais) modifient ; une autre base n'a rien à nous apprendre.
            if (!from?.canWrite || !isBaseId(payload.b)) return;
            const text = textFrom(payload, `${env.from.userId}/${env.cid}/b`);
            if (text === null) return;
            if (payload.b !== base?.id) return requestResync();
            const change = decodeSync<SyncChange>(text);
            if (change) await applyChange(change, from);
        },
        'board:snapshot': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'd');
            if (!payload || env.type !== 'snapshot' || payload.toSocket !== mySocketId.value) return;
            if (!peers.value.get(env.from.socketId)?.canWrite) return;
            // Les morceaux arrivent : un gros PDF a le temps de passer.
            if (snapshotTimer && !based.value) {
                clearTimeout(snapshotTimer);
                snapshotTimer = setTimeout(() => { snapshotTimer = null; void baseFromFile(); }, SNAPSHOT_TRANSFER_MS);
            }
            const text = textFrom(payload, `${env.from.userId}/${env.cid}/d`);
            if (text === null) return;
            const snap = decodeSnapshot(text);
            const state = snap ? decodeSync<SyncSnapshot>(snap.state) : null;
            if (snap && state) await adoptBase(snap.pdf, state);
        },
        'board:snapshot-request': (d) => {
            if (d?.fileId !== fileId || d.sessionId !== ctx?.sessionId || !d.from?.socketId) return;
            void sendSnapshot(d.from);
        },
        'board:pointer': async (env: IncomingEnvelope) => {
            const payload = await receive(env, 'p');
            if (!payload || !peers.value.has(env.from.socketId)) return;
            const cur = readCursor(payload.cur);
            if (cur === undefined) return;
            cursors.value = new Map(cursors.value).set(env.from.socketId, cur);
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
            if (r.error !== 'not_found' && r.error !== 'offline') console.warn('[Pdf] entrée refusée', r.error);
            return void baseFromFile();
        }
        mySocketId.value = s.id ?? null;
        sessionId.value = r.sessionId as string;
        canWrite.value = r.canWrite as boolean;
        opts.onCanWrite(canWrite.value);
        setPeers(r.peers as PdfPeer[]);
        await ensureKey((r.wrappedKey as WrappedBoardKey | null) ?? null);
        if (!ctx) return void baseFromFile();
        ready.value = true;
        const writerHere = [...peers.value.values()].some((p) => p.canWrite);
        if (based.value) {
            // Retour après une coupure : nos changements aux autres, les leurs à nous.
            await broadcastState();
            if (writerHere) await requestSnapshot();
            return;
        }
        if (writerHere && await requestSnapshot()) {
            snapshotTimer = setTimeout(() => { snapshotTimer = null; void baseFromFile(); }, SNAPSHOT_WAIT_MS);
        } else {
            await baseFromFile();
        }
    }

    async function start(): Promise<void> {
        if (!opts.collaborative) return baseFromFile();
        const wsRef = await useWSocket();
        if (stopped.value) return;
        if (!wsRef.value) return baseFromFile();
        socket.value = wsRef.value;
        for (const [event, handler] of Object.entries(handlers)) socket.value.on(event, handler);
        socket.value.on('connect', onReconnect);
        await join();
        saveTimer = setInterval(() => {
            if (live.value && isSaver.value && opts.isDirty()) void opts.save('interval');
        }, SAVE_EVERY_MS);
    }

    /** Quitte la session ; `fallback` : sans base encore, l'édition seule part du fichier. */
    function stop(notify = true, fallback = true) {
        if (stopped.value) return;
        stopped.value = true;
        ready.value = false;
        ctx = null;
        for (const t of [flushTimer, pointerTimer, resyncTimer, snapshotTimer]) if (t) clearTimeout(t);
        if (saveTimer) clearInterval(saveTimer);
        detach();
        const s = socket.value;
        if (s) {
            for (const [event, handler] of Object.entries(handlers)) s.off(event, handler);
            s.off('connect', onReconnect);
            if (notify) s.emit('board:leave', { fileId });
        }
        peers.value = new Map();
        cursors.value = new Map();
        if (fallback) void baseFromFile();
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

    /** Annonce de l'enregistrement : les autres participants prennent la nouvelle version du fichier. */
    function announceSaved(blobId: string): Promise<void> {
        return enqueue(async () => {
            if (!ctx || !canWrite.value || peers.value.size === 0) return;
            const env = await seal('op', 'b', { saved: blobId });
            if (env) await send('board:op', env);
        });
    }

    return { start, leave, stop, attach, setCursor, announceSaved, live, isSaver, peers, cursors, canWrite, ready, based };
}

export type PdfSession = ReturnType<typeof usePdfSession>;
