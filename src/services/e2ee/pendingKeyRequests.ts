import { watch } from 'vue';
import type { Socket } from 'socket.io-client';
import useWSocket, { isConnected } from '@/composables/useWSocket';
import { useToast } from '@/composables/useToast';
import { E2EEUnloked, encryptThreadKeyForMember } from '@/assets/utils/crypto';
import { isVerifiedKey } from '@/assets/utils/keyTrust';
import { currentMemberKey, isShownMember, threadInOpenedOrg } from '@/assets/utils/keyRecipients';
import { openServedThreadKey, type ServedThreadAccess } from '@/assets/utils/threadKeys';
import { signKeyEnvelope } from '@/assets/utils/keyEnvelope';
import { emitWithAck } from '@/services/support/socket';

/**
 * Demandes de clé de salon en attente (synco_api : threadKeyRequestService.ts).
 *
 * Un membre qui a perdu ses copies (réinitialisation du chiffrement) attend qu'un détenteur scelle la
 * clé de chaque salon pour lui. L'API garde ces demandes ; ce module les sert depuis n'importe quel écran,
 * à la connexion, quand une nouvelle demande arrive, et quand l'utilisateur valide une clé changée.
 *
 * Règle de sécurité : la clé du salon n'est scellée que pour une clé publique déjà vérifiée ici
 * (isVerifiedKey : épinglée, ou atteinte par une chaîne de transitions signées). Jamais de confiance au
 * premier contact : l'API choisit les demandes, elle ne choisit pas la clé de destination.
 */

interface PendingKeyRequest {
    threadId: string;
    requesterId: string;
    publicKey: string;
    cursor: string;
}

const ACK_TIMEOUT_MS = 15_000;
/** Pages de 50 demandes : au plus 1000 par passe, le reste à la passe suivante. */
const MAX_PAGES = 20;

const jitter = (min: number, max: number) => min + (crypto.getRandomValues(new Uint32Array(1))[0]! % (max - min));

let running = false;
let rerun = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Planifie une passe (les appels rapprochés n'en font qu'une). */
export function processPendingKeyRequestsSoon(delayMs = 0): void {
    clearTimeout(timer);
    timer = setTimeout(() => { void run(); }, delayMs);
}

async function run(): Promise<void> {
    if (running) { rerun = true; return; }
    running = true;
    try {
        do {
            rerun = false;
            await passOnce();
        } while (rerun);
    } catch (e) {
        console.warn('[E2EE] demandes de clé en attente :', e);
    } finally {
        running = false;
    }
}

async function passOnce(): Promise<void> {
    if (!E2EEUnloked.value) return;
    const socket = (await useWSocket()).value;
    if (!socket?.connected) return;
    let after: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
        const res = await emitWithAck<{ requests: PendingKeyRequest[]; next: string | null }>(
            socket, 'pending-key-requests', after ? { after } : {}, ACK_TIMEOUT_MS,
        );
        for (const request of res.requests ?? []) {
            await serve(socket, request).catch((e) => console.warn('[E2EE] clé non envoyée pour', request.threadId, e));
        }
        if (!res.next) return;
        after = res.next;
    }
}

async function serve(socket: Socket, r: PendingKeyRequest): Promise<void> {
    if (!E2EEUnloked.value) return;
    // Avant tout contrôle : une alerte levée sur une liste en retard montrerait un code composé d'une clé neuve et d'une ancienne.
    if (threadInOpenedOrg(r.threadId) && !(await currentMemberKey(r.requesterId, r.publicKey))) return;
    if (!(await isVerifiedKey(r.requesterId, r.publicKey))) return;
    // Salon de l'org ouverte : le demandeur, même connu, doit en être un membre affiché. (Une autre org n'est pas chargée ici.)
    if (threadInOpenedOrg(r.threadId) && !(await isShownMember('thread', r.threadId, r.requesterId))) return;
    const access = await emitWithAck<ServedThreadAccess>(socket, 'get-thread-access', { threadId: r.threadId, v: 2 }, ACK_TIMEOUT_MS).catch(() => null);
    if (!access?.encryptedKey || access.needsReadd || access.updateRequired) return;
    // Clé servie VÉRIFIÉE (enveloppe FC4, épingle) avant d'être rescellée : jamais le blanchiment d'une clé
    // injectée par l'API (même règle que la redistribution d'OrgLayout.vue).
    const { key, version } = await openServedThreadKey(r.threadId, access);
    const encryptedKey = await encryptThreadKeyForMember(key, r.publicKey, { ctx: `thread:${r.threadId}`, version });
    const envelope = await signKeyEnvelope(key, `thread:${r.threadId}`, version).catch(() => null);
    socket.emit('distribute-thread-keys', {
        threadId: r.threadId,
        targetUserId: r.requesterId,
        encryptedKey,
        keyVersion: version,
        ...envelope,
    });
}

// --- côté demandeur : clés reçues ---------------------------------------------

let received = 0;
let receivedTimer: ReturnType<typeof setTimeout> | undefined;

function onKeysDistributed(payload: { threadId?: string; fromRequest?: boolean }) {
    if (!payload?.fromRequest) return;
    received++;
    clearTimeout(receivedTimer);
    receivedTimer = setTimeout(() => {
        const n = received;
        received = 0;
        useToast().show(n === 1 ? "Clé d'un salon reçue : il est de nouveau lisible." : `Clés reçues pour ${n} salons : ils sont de nouveau lisibles.`, 'success', 5000);
    }, 4000);
}

// Après la redistribution directe d'OrgLayout (0 à 2 s) : la passe ne trouve alors plus rien à servir.
const onKeyRequested = () => processPendingKeyRequestsSoon(jitter(2500, 6000));

let listenedSocket: Socket | null = null;
let started = false;

/** À appeler une fois (App.vue) : sert les demandes à chaque connexion déverrouillée. */
export function startPendingKeyRequests(): void {
    if (started) return;
    started = true;
    watch(() => [E2EEUnloked.value, isConnected.value] as const, async ([unlocked, connected]) => {
        if (!unlocked || !connected) return;
        const socket = (await useWSocket()).value;
        if (socket && socket !== listenedSocket) {
            listenedSocket?.off('key-requested', onKeyRequested);
            listenedSocket?.off('keys-distributed', onKeysDistributed);
            socket.on('key-requested', onKeyRequested);
            socket.on('keys-distributed', onKeysDistributed);
            listenedSocket = socket;
        }
        // Étalé : après un redémarrage de l'API, tous les clients se reconnectent en même temps.
        processPendingKeyRequestsSoon(jitter(2000, 10_000));
    }, { immediate: true });
}
