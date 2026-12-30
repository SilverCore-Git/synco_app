import { computed, ref, shallowRef } from 'vue';
import Peer, { type DataConnection } from 'peerjs';
import { encryptForPeer, decryptFromPeer, encryptBufferForPeer, decryptBufferFromPeer, type SealParams } from '@/assets/utils/crypto';
import { isMeetKeyMessage, MeetKeyAgreement, type MeetChannel, type MeetKeyResult } from '@/assets/utils/meetKeyAgreement';
import { PEER_CONFIG } from '@/assets/utils/peerConfig';
import useWSocket from './useWSocket';
import useNotifications from './useNotifications';
import { useToast } from './useToast';
import type { OrgMember } from '@/types/types';
import router from '@/router';
import { openedOrg } from '@/assets/var';
import waitFor from '@/assets/utils/waitfor';
import { debugLog } from '@/assets/utils/debugLog';
import { createPeerReconnector } from '@/assets/utils/peerReconnect';
import sfetch from '@/assets/utils/sfetch';
import { nativeRingsInstead } from '@/assets/nativeCalls';

// ============================================================================
// État partagé — niveau module, comme useSecurePeer.ts (pas par instance de
// composant). Une session éphémère doit survivre à la navigation entre
// routes/workspaces : elle ne doit se terminer que sur une action explicite
// (bouton raccrocher, refus, ou l'autre partie qui ferme), jamais parce que
// le composant qui l'affichait a été démonté.
// ============================================================================

export const isMeeting = ref<boolean>(false);

// Taille max côté client pour un fichier partagé — tout transite et reste en
// mémoire (chiffrement + buffer complet des deux côtés), pas de streaming.
const MAX_FILE_SIZE = 200 * 1024 * 1024; // 200 Mo

// Un fichier chiffré est découpé nous-mêmes en morceaux de cette taille
// (plutôt qu'un seul connection.send() sur tout le ciphertext) pour pouvoir
// afficher une vraie progression des deux côtés — PeerJS chunke déjà en
// interne les gros payloads, mais ne remonte aucun événement de progression
// exploitable : côté récepteur, un fichier volumineux restait invisible
// jusqu'à l'arrivée du tout dernier octet, plusieurs dizaines de secondes
// sans aucun signe que quoi que ce soit était en cours.
const FILE_CHUNK_SIZE = 64 * 1024; // 64 Ko
const MAX_FILE_CHUNKS = Math.ceil(MAX_FILE_SIZE / FILE_CHUNK_SIZE) + 1; // + 1 : étiquette GCM du repli RSA

export interface MeetMessage {
    kind: 'text' | 'file';
    sender: 'Vous' | 'Correspondant.e';
    text?: string;
    fileId?: string;
    fileName?: string;
    fileType?: string;
    fileSize?: number;
    fileUrl?: string;
    status?: 'sending' | 'receiving' | 'done';
    progress?: number;
    // Vrai une fois que LE CORRESPONDANT a confirmé avoir reçu et déchiffré
    // le fichier avec succès (FILE_RECEIVED) — distinct de status 'done',
    // qui côté expéditeur signifie seulement "j'ai fini d'envoyer tous les
    // morceaux", pas "l'autre les a bien tous reçus et déchiffrés".
    confirmedReceived?: boolean;
    timestamp: number;
}

interface IncomingFileTransfer {
    chunks: BlobPart[];
    receivedChunks: number;
    totalChunks: number;
    /** Repli RSA seulement : le fichier entier est chiffré sous une clé scellée à part (D55). */
    sealed?: { encryptedAesKey: ArrayBuffer; iv: ArrayBuffer };
}

// Suivi interne des fichiers en cours de réception (pas exposé, pas
// réactif — seul messages.value pilote l'affichage).
const incomingFileTransfers = new Map<string, IncomingFileTransfer>();

/** Contexte des scellés du repli RSA (D30, D55) ; entre deux apps à jour, tout passe par MeetChannel. */
const peerSeal = (from: string, to: string): SealParams => ({ ctx: `peer:${from}:${to}`, version: 0 });

// Même son que les appels DM (useSecurePeer.ts) — une instance séparée pour
// ne pas se marcher dessus si un appel classique sonne en même temps qu'une
// invitation à une session éphémère. Avant ça, une invitation entrante ou
// un appel en cours de sonnerie ne jouait que le petit "ding" générique de
// Notifications.vue (playNotificationSound), une seule fois — pas le vrai
// son d'appel en boucle.
const ringtone = new Audio('/sounds/call_incoming.mp3');
ringtone.loop = true;

const startRingtone = () => {
    // App Android en arrière-plan : la notification d'appel native sonne déjà.
    if (nativeRingsInstead()) return;
    ringtone.play().catch(() => {});
};

const stopRingtone = () => {
    ringtone.pause();
    ringtone.currentTime = 0;
};

const peer = ref<Peer | null>(null);
const fetchPeerTicket = async (): Promise<string | null> => {
    const res = await sfetch('/api/users/me/peer-ticket');
    return res.ok ? (await res.json()).ticket : null;
};
const peerReconnector = createPeerReconnector(() => peer.value, { fetchToken: fetchPeerTicket });
const myPeerId = ref<string>('');
// shallowRef : un ref profond rendrait un proxy, jamais égal à la connexion d'origine.
const connection = shallowRef<DataConnection | null>(null);
const isConnected = ref<boolean>(false);
const messages = ref<MeetMessage[]>([]);

// Vrai tant qu'un fichier est en cours d'envoi/réception, OU qu'on l'a fini
// d'envoyer mais que le correspondant n'a pas encore confirmé l'avoir reçu
// et déchiffré — utilisé pour empêcher/confirmer la fermeture de la session
// pendant qu'un transfert n'est pas réellement terminé des deux côtés.
const hasPendingFileTransfer = computed(() =>
    messages.value.some(m =>
        m.kind === 'file' && (
            m.status === 'sending' ||
            m.status === 'receiving' ||
            (m.sender === 'Vous' && m.status === 'done' && !m.confirmedReceived)
        )
    )
);

// OrgMember.id du correspondant de la session en cours (ou en cours
// d'établissement), et son User.id — seule source de vérité pour "y a-t-il
// une session active, avec qui". null = aucune session.
const activeMeetPeerId = ref<string | null>(null);
const activeMeetPeerUserId = ref<string | null>(null);
const isMeetConnecting = ref<boolean>(false);
const meetLoadingStatus = ref<string>('');

let myOrgMemberId = '';
let pendingCallTimeout: ReturnType<typeof setTimeout> | null = null;

// useSecurePeer.ts (les appels) enregistre lui aussi un Peer sur le MÊME
// serveur de signalisation avec le MÊME OrgMember.id comme identifiant (les
// deux composables sont initialisés côte à côte dans OrgLayout.vue). Deux
// objets Peer distincts revendiquant le même id sur le même serveur PeerJS
// entrent en conflit — c'était la cause exacte de la boucle "Établissement
// du canal sécurisé" / connexion qui s'ouvre puis se ferme sans fin : le
// serveur ne peut faire vivre qu'une seule connexion par id à la fois. Un
// suffixe distinct isole complètement l'espace de nommage des deux features.
const MEET_PEER_SUFFIX = '-meet';
const toMeetPeerId = (orgMemberId: string) => `${orgMemberId}${MEET_PEER_SUFFIX}`;

// ── Authentification du pair (audit FC6) ─────────────────────────────────
// Une invitation acceptée fixe le seul pair admis et un secret de session,
// transmis par Socket.IO (authentifié) au seul destinataire. Le handshake P2P
// est authentifié par HMAC avec ce secret : un autre membre de l'org qui
// tente peer.connect('<id>-meet') n'est ni admis ni capable de substituer sa
// clé. Le secret transite par le serveur : contre l'opérateur, c'est le code
// de vérification (meetSasCode) qui protège.
let expectedPeer: { peerId: string; secret: Uint8Array } | null = null;
// Invitation que J'AI lancée et qui attend une réponse : de quoi la renvoyer à l'identique quand le
// destinataire ouvre l'app depuis la notification d'appel native (privateMeet:redial).
let outgoingMeet: { recipientUserId: string; recipientMemberId: string; secret: string } | null = null;
/** Sonnerie côté appelant : le temps de voir la notification, comme pour un appel DM (30 s). */
const OUTGOING_RING_TIMEOUT = 30000;

// Invitation attendue après une action sur la notification d'appel native (nativeCalls.ts) : l'app
// vient de s'ouvrir et l'appelant va la renvoyer. autoAccept : bouton Répondre.
let expectedMeet: { callerUserId: string; autoAccept: boolean; until: number } | null = null;
// Posé par OrgLayout.vue une fois ses écouteurs privateMeet:* enregistrés : avant, une invitation
// renvoyée serait perdue.
let meetSignalsReady = false;
export const markMeetSignalsReady = () => { meetSignalsReady = true; };
const incomingMeetSecrets = new Map<string, string>();
export const meetSasCode = ref<string>('');

// Échange de clés de la connexion en cours (une paire ML-KEM neuve par connexion), puis son
// résultat. Rien n'est envoyé ni traité tant que `meetSession` est nul.
const HANDSHAKE_TIMEOUT = 20000; // large : le repli RSA génère une paire de 4096 bits
let agreement: MeetKeyAgreement | null = null;
let handshakeTimeout: ReturnType<typeof setTimeout> | null = null;
const meetSession = shallowRef<MeetKeyResult | null>(null);
/** App ancienne en face : clés non post-quantiques, pas de code de vérification (D55). */
const isMeetLegacy = computed(() => meetSession.value?.legacy === true);

const endKeyAgreement = () => {
    if (handshakeTimeout) clearTimeout(handshakeTimeout);
    handshakeTimeout = null;
    agreement?.dispose();
    agreement = null;
};

const resetSecurity = () => {
    endKeyAgreement();
    meetSession.value = null;
    meetSasCode.value = '';
};

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const bytesToB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

/** Appelé par OrgLayout.vue à la réception de privateMeet:incomingCall. */
export const registerIncomingMeetSecret = (callerUserId: string, meetSecret?: string) => {
    if (meetSecret) incomingMeetSecrets.set(callerUserId, meetSecret);
};

const clearPendingCallTimeout = () => {
    if (pendingCallTimeout) {
        clearTimeout(pendingCallTimeout);
        pendingCallTimeout = null;
    }
};

/**
 * Initialise le Peer PeerJS pour toute la durée de la session (appelé une
 * fois depuis OrgLayout.vue, pas depuis PrivateMeetView.vue) — sinon la
 * session éphémère mourait à chaque changement de route, faute de survivre
 * au démontage du composant qui la possédait auparavant.
 */
const initPeer = async (userId?: string): Promise<void> => {

    if (peer.value && !peer.value.destroyed) return;

    try {

        myOrgMemberId = userId || myOrgMemberId;

        // Ticket lié au compte, exigé par le serveur PeerJS (audit FC6 §4).
        const ticketRes = await sfetch('/api/users/me/peer-ticket');
        if (!ticketRes.ok) throw new Error('Ticket PeerJS indisponible.');
        const { ticket } = await ticketRes.json();

        const peerOptions = {
            token: ticket,
            host: import.meta.env.VITE_PEER_HOST || 'localhost',
            port: Number(import.meta.env.VITE_PEER_PORT || 9001),
            path: import.meta.env.VITE_PEER_PATH || '/webrtc',
            secure: import.meta.env.VITE_PEER_SECURE === 'true' || false,
            key: import.meta.env.VITE_PEER_PUBLISHABLE_KEY || 'peerjs',
            config: PEER_CONFIG,
            debug: 1
        };

        peer.value = myOrgMemberId ? new Peer(toMeetPeerId(myOrgMemberId), peerOptions) : new Peer(peerOptions);

        peer.value.on('open', (id) => {
            myPeerId.value = id;
            peerReconnector.reset();
        });

        peer.value.on('connection', (conn) => {
            debugLog('Nouvelle discussion entrante de:', conn.peer);
            // Seul le pair d'une invitation en cours est admis, et une session
            // ouverte n'est jamais remplacée (audit FC6).
            if (!expectedPeer || conn.peer !== expectedPeer.peerId || connection.value?.open) {
                conn.close();
                return;
            }
            setupDataConnection(conn, 'responder');
        });

        peer.value.on('error', (err) => console.error('Erreur PeerJS:', err));

        peer.value.on('disconnected', () => {
            console.warn('[PRIVATE-MEET] Peer disconnected from server');
            // Comme pour useSecurePeer.ts (les appels) : PeerJS ne se
            // reconnecte jamais tout seul — sans cet appel, une session
            // éphémère devenait injoignable après le moindre blip réseau,
            // jusqu'au rechargement complet de la page.
            peerReconnector.schedule();
        });

        // Écouté ici une fois pour toute la session org (pas dans
        // PrivateMeetView.vue) : un refus doit être visible même si on a
        // navigué ailleurs en attendant la réponse, et enregistré une seule
        // fois évite d'empiler un handler à chaque remontage de la vue.
        const socket = await useWSocket();
        // Le destinataire a accepté : il attend maintenant notre connexion. Celle ouverte au lancement
        // (si c'est nous qui composons, cf. connectToPeer) a pu être refusée faute d'invitation acceptée
        // à ce moment-là, ou perdue s'il était hors ligne : on recompose.
        socket.value?.off('privateMeet:accepted');
        socket.value?.on('privateMeet:accepted', ({ recipientId }: { recipientId: string }) => {
            const out = outgoingMeet;
            if (!out || out.recipientUserId !== recipientId || isConnected.value) return;
            redialDataConnection(out.recipientMemberId);
        });

        // Le destinataire vient d'ouvrir l'app depuis la notification d'appel (synco_api
        // privateMeet:ready) : l'invitation partie pendant que son app était fermée est perdue, on la
        // renvoie avec le même secret de session.
        socket.value?.off('privateMeet:redial');
        socket.value?.on('privateMeet:redial', ({ recipientId }: { recipientId: string }) => {
            const out = outgoingMeet;
            if (!out || out.recipientUserId !== recipientId || isConnected.value || !isMeetConnecting.value) return;
            socket.value?.emit('privateMeet:call', { recipientId, meetSecret: out.secret });
            armOutgoingTimeout(out.recipientMemberId);
        });

        socket.value?.off('privateMeet:declined');
        socket.value?.on('privateMeet:declined', () => {
            const { show } = useToast();
            show('La conversation a été refusée.', 'error');
            // cleanupMeetState() (pas endMeet()) : on réagit déjà à un signal
            // distant, pas la peine de renvoyer privateMeet:cancel à
            // quelqu'un qui vient justement de nous répondre.
            cleanupMeetState();
        });

        // Symétrique de privateMeet:declined, côté appelé cette fois : reçu
        // quand l'appelant raccroche/abandonne avant qu'on ait répondu (ou
        // pendant que la connexion P2P s'établissait). OrgLayout.vue gère en
        // plus le retrait de la carte "invitation entrante" et le "manqué"
        // qui doit rester derrière — ce composable ne s'occupe ici que de
        // nettoyer son propre état (sonnerie, éventuelle connexion en cours).
        socket.value?.off('privateMeet:cancelled');
        socket.value?.on('privateMeet:cancelled', () => {
            cleanupMeetState();
        });

    } catch (error) {
        console.error("Erreur lors de l'initialisation:", error);
    }

};

const connectToPeer = (targetPeerId: string) => {

    const myId = String(myPeerId.value);
    const targetId = toMeetPeerId(String(targetPeerId));

    if (!peer.value || !myId) return;

    if (connection.value?.peer === targetId && isConnected.value) return;

    // Un seul côté doit composer activement (sinon deux connexions
    // concurrentes se disputent) — celui dont l'id est lexicalement
    // inférieur appelle, l'autre attend passivement via peer.on('connection').
    if (myId > targetId) return;

    const conn = peer.value.connect(targetId, { reliable: true });
    setupDataConnection(conn, 'initiator');

};

/**
 * Remplace une connexion de données jamais ouverte par une nouvelle tentative. L'ancienne est fermée
 * sans ses écouteurs : son 'close' remettrait toute la session à zéro (setupDataConnection).
 */
const redialDataConnection = (targetMemberId: string) => {
    if (String(myPeerId.value) > toMeetPeerId(targetMemberId)) return; // l'autre côté compose
    const previous = connection.value;
    if (previous && !previous.open) {
        previous.removeAllListeners();
        try { previous.close(); } catch { /* déjà fermée */ }
        connection.value = null;
    }
    connectToPeer(targetMemberId);
};

const setupDataConnection = (conn: DataConnection, role: 'initiator' | 'responder') => {

    if (connection.value && connection.value.peer !== conn.peer) {
        connection.value.close();
    }

    connection.value = conn;
    isConnected.value = false;
    resetSecurity();

    // Une seule poignée de main par connexion, prouvée par le secret de l'invitation : échec ou
    // délai dépassé, la connexion est fermée (audit FC6).
    const keys = expectedPeer && conn.peer === expectedPeer.peerId ? new MeetKeyAgreement({
        role,
        localId: myPeerId.value,
        remoteId: conn.peer,
        secret: expectedPeer.secret,
        sdp: () => ({
            local: conn.peerConnection?.localDescription?.sdp,
            remote: conn.peerConnection?.remoteDescription?.sdp,
        }),
        send: (message) => conn.send(message),
    }) : null;
    agreement = keys;

    const refuse = (reason: unknown) => {
        console.warn('[PRIVATE-MEET] Échange de clés refusé, connexion fermée.', reason);
        if (connection.value === conn) useToast().show("La session n'a pas pu être sécurisée.", 'error');
        conn.close();
    };

    conn.on('open', async () => {

        isConnected.value = true;
        isMeetConnecting.value = false;
        isMeeting.value = true;
        clearPendingCallTimeout();
        stopRingtone();
        debugLog('Text P2P canal open');

        if (!keys) return refuse('pair inattendu');
        if (agreement !== keys) return;
        handshakeTimeout = setTimeout(() => { if (agreement === keys) refuse('délai dépassé'); }, HANDSHAKE_TIMEOUT);
        await keys.start().catch(refuse);

    });

    // Un message à la fois, dans l'ordre : le déchiffrement est asynchrone.
    let queue: Promise<void> = Promise.resolve();
    conn.on('data', (data: any) => {
        queue = queue.then(async () => {
            if (connection.value !== conn || !data) return;

            if (isMeetKeyMessage(data.type)) {
                if (!keys || agreement !== keys) return; // échange terminé : clés figées pour la session
                try {
                    const result = await keys.handle(data);
                    if (!result || agreement !== keys) return;
                    endKeyAgreement();
                    meetSession.value = result;
                    meetSasCode.value = result.legacy ? '' : result.sas;
                    debugLog('Handshake E2EE terminé.', result.legacy ? '(app ancienne)' : '');
                } catch (e) {
                    refuse(e);
                }
                return;
            }

            const session = meetSession.value;
            if (!session) return; // rien n'est traité avant un handshake authentifié
            try {
                if (!session.legacy && data.type === 'MEET2') await handleSecureMessage(await session.channel.open(data));
                else if (session.legacy) await handleLegacyMessage(session, data);
            } catch (e) {
                console.error('Erreur de déchiffrement P2P:', e);
            }
        });
    });

    conn.on('close', () => {
        if (connection.value && connection.value !== conn) return; // remplacée entre-temps
        isConnected.value = false;
        resetSecurity();
        isMeeting.value = false;
        isMeetConnecting.value = false;
        activeMeetPeerId.value = null;
        activeMeetPeerUserId.value = null;
        clearPendingCallTimeout();
        stopRingtone();
        debugLog('Meet closed');
    });

};

type LegacySession = Extract<MeetKeyResult, { legacy: true }>;

const receiveText = (text: string) => {
    messages.value.push({ kind: 'text', sender: 'Correspondant.e', text, timestamp: Date.now() });
    notifyIfAway();
};

// Un fichier arrive en 3 temps : métadonnées (crée la bulle "réception..." tout de suite), puis une
// série de morceaux (chaque arrivée met à jour la progression affichée), assemblés une fois le
// dernier reçu.
const receiveFileMeta = (meta: any, sealed?: IncomingFileTransfer['sealed']) => {
    const { fileId, fileName, fileType, fileSize, totalChunks } = meta;
    if (typeof fileId !== 'string' || incomingFileTransfers.has(fileId)
        || !Number.isSafeInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_FILE_CHUNKS) {
        throw new Error('Métadonnées de fichier invalides');
    }

    incomingFileTransfers.set(fileId, { chunks: new Array(totalChunks), receivedChunks: 0, totalChunks, sealed });

    messages.value.push({
        kind: 'file',
        sender: 'Correspondant.e',
        fileId,
        fileName: String(fileName),
        fileType: String(fileType),
        fileSize: Number(fileSize),
        status: 'receiving',
        progress: 0,
        timestamp: Date.now()
    });
};

/** Range un morceau ; rend le transfert une fois complet. */
const receiveFileChunk = (fileId: string, index: number, data: BlobPart): IncomingFileTransfer | null => {
    const transfer = incomingFileTransfers.get(fileId);
    // Pas de métadonnées connues pour ce fichier, morceau hors bornes ou déjà reçu : ignoré.
    if (!transfer || !Number.isSafeInteger(index) || index < 0 || index >= transfer.totalChunks || transfer.chunks[index]) return null;

    transfer.chunks[index] = data;
    transfer.receivedChunks++;
    updateFileMessage(fileId, { progress: Math.round((transfer.receivedChunks / transfer.totalChunks) * 100) });

    if (transfer.receivedChunks < transfer.totalChunks) return null;
    incomingFileTransfers.delete(fileId);
    return transfer;
};

const completeFile = (fileId: string, parts: BlobPart[]) => {
    const message = messages.value.find(m => m.fileId === fileId);
    const blob = new Blob(parts, { type: message?.fileType || 'application/octet-stream' });
    updateFileMessage(fileId, { status: 'done', progress: 100, fileUrl: URL.createObjectURL(blob) });
    notifyIfAway();
};

// Morceau de fichier : fileId (36 caractères) ‖ index (uint32 grand-boutiste) ‖ octets.
const FILE_ID_LENGTH = 36;
const FILE_CHUNK_HEADER = FILE_ID_LENGTH + 4;

const encodeFileChunk = (fileId: string, index: number, data: ArrayBuffer): Uint8Array => {
    const out = new Uint8Array(FILE_CHUNK_HEADER + data.byteLength);
    out.set(new TextEncoder().encode(fileId), 0);
    new DataView(out.buffer).setUint32(FILE_ID_LENGTH, index);
    out.set(new Uint8Array(data), FILE_CHUNK_HEADER);
    return out;
};

/** Message du canal chiffré `MEET2` (deux apps à jour), déjà ouvert et dans l'ordre. */
const handleSecureMessage = async ({ k, data }: Awaited<ReturnType<MeetChannel['open']>>) => {
    const text = () => new TextDecoder().decode(data);
    if (k === 'text') receiveText(text());
    else if (k === 'file-meta') receiveFileMeta(JSON.parse(text()));
    else if (k === 'file-received') updateFileMessage(text(), { confirmedReceived: true });
    else {
        if (data.byteLength < FILE_CHUNK_HEADER) throw new Error('Morceau de fichier tronqué');
        const fileId = new TextDecoder().decode(data.subarray(0, FILE_ID_LENGTH));
        const index = new DataView(data.buffer, data.byteOffset).getUint32(FILE_ID_LENGTH);
        const done = receiveFileChunk(fileId, index, data.slice(FILE_CHUNK_HEADER));
        if (!done) return;
        completeFile(fileId, done.chunks);
        // Confirme à l'expéditeur que le fichier est bien arrivé ET déchiffré — sans ça, il ne peut
        // pas distinguer "j'ai tout envoyé" de "l'autre a tout reçu".
        const session = meetSession.value;
        if (session && !session.legacy) await session.channel.send('file-received', fileId);
    }
};

/** Message d'une app ancienne (repli RSA) : mêmes formats qu'avant P5. À supprimer en P6 (D55). */
const handleLegacyMessage = async (session: LegacySession, data: any) => {
    const seal = peerSeal(String(connection.value?.peer ?? ''), myPeerId.value);
    if (data.type === 'ENCRYPTED_MESSAGE') {
        receiveText(await decryptFromPeer(data.ciphertext, data.encryptedAesKey, data.iv, session.privateKey, seal));
    } else if (data.type === 'FILE_META') {
        receiveFileMeta(data, { encryptedAesKey: data.encryptedAesKey, iv: data.iv });
    } else if (data.type === 'FILE_CHUNK') {
        const done = receiveFileChunk(data.fileId, data.chunkIndex, data.data);
        if (!done?.sealed) return;
        try {
            const ciphertext = await new Blob(done.chunks).arrayBuffer();
            completeFile(data.fileId, [await decryptBufferFromPeer(ciphertext, done.sealed.encryptedAesKey, done.sealed.iv, session.privateKey, seal, 'rsa')]);
            connection.value?.send({ type: 'FILE_RECEIVED', fileId: data.fileId });
        } catch (e) {
            console.error('Erreur de déchiffrement de fichier P2P:', e);
            // Débloque quand même l'UI (sort de l'état "réception...") — sans fileUrl, la bulle
            // affichera l'échec plutôt qu'un lien.
            updateFileMessage(data.fileId, { status: 'done' });
        }
    } else if (data.type === 'FILE_RECEIVED') {
        updateFileMessage(data.fileId, { confirmedReceived: true });
    }
};

/**
 * Modifie en place l'entrée de messages.value correspondant à ce fileId
 * (progression, changement de statut, url une fois déchiffré) — la bulle
 * reste la même, seul son contenu affiché change.
 */
const updateFileMessage = (fileId: string, patch: Partial<MeetMessage>) => {
    const message = messages.value.find(m => m.fileId === fileId);
    if (message) Object.assign(message, patch);
};

/**
 * Prévient l'utilisateur d'un nouveau message reçu quand il n'est pas
 * actuellement en train de regarder cette session éphémère précise — sinon,
 * comme la connexion tourne maintenant en arrière-plan indépendamment de la
 * route affichée, un message reçu pendant qu'on est ailleurs disparaissait
 * silencieusement dans messages.value sans que personne ne le sache.
 * Jamais le contenu du message dans la notification (même règle que pour
 * les DM/threads) — juste de quoi savoir qu'il faut y retourner.
 */
const notifyIfAway = () => {

    // Lit activeMeetPeerId (la source de vérité déjà maintenue pour "avec
    // qui suis-je en session") plutôt que conn.peer — depuis le suffixage
    // des ids PeerJS (cf. MEET_PEER_SUFFIX), conn.peer n'est plus directement
    // un OrgMember.id et ne peut plus servir tel quel à retrouver le membre.
    const peerId = activeMeetPeerId.value;
    if (!peerId) return;

    const current = router.currentRoute.value;
    const onThisMeet = current.name === 'OrgThreadChatPrivateMeet' && current.params.userId === peerId;
    if (onThisMeet) return;

    const member = openedOrg.value?.members?.find(m => m.id === peerId);
    if (!member) return;

    const { notify } = useNotifications();
    notify('notif:privateMeetMsg', member, 8000);

};

const sendEncryptedMessage = async (text: string) => {

    const conn = connection.value;
    const session = meetSession.value;
    if (!conn || !session) {
        console.error("Impossible d'envoyer : Non connecté ou échange de clés en cours");
        return;
    }

    try {

        if (session.legacy) {
            const { ciphertext, encryptedAesKey, iv } = await encryptForPeer(text, session.peerPublicKeyJWK, peerSeal(myPeerId.value, String(conn.peer)));
            conn.send({ type: 'ENCRYPTED_MESSAGE', ciphertext, encryptedAesKey, iv });
        } else {
            await session.channel.send('text', text);
        }

        messages.value.push({
            kind: 'text',
            sender: 'Vous',
            text,
            timestamp: Date.now()
        });

    } catch (e) {
        console.error("Erreur de chiffrement P2P:", e);
    }

};

const sendEncryptedFile = async (file: File) => {

    const conn = connection.value;
    const session = meetSession.value;
    if (!conn || !session) {
        console.error("Impossible d'envoyer : Non connecté ou échange de clés en cours");
        return { error: "Non connecté." };
    }

    if (file.size > MAX_FILE_SIZE) {
        return { error: `Fichier trop volumineux (max ${MAX_FILE_SIZE / (1024 * 1024)} Mo).` };
    }

    const fileId = crypto.randomUUID();

    // Bulle affichée tout de suite (chiffrement + envoi) plutôt qu'une fois
    // tout terminé — c'est précisément l'absence de retour visuel pendant
    // cette attente qui rendait un envoi de fichier volumineux déroutant.
    messages.value.push({
        kind: 'file',
        sender: 'Vous',
        fileId,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        fileUrl: URL.createObjectURL(file),
        status: 'sending',
        progress: 0,
        timestamp: Date.now()
    });

    try {

        const meta = { fileId, fileName: file.name, fileType: file.type, fileSize: file.size };

        // Repli RSA : le fichier entier est chiffré d'un coup, puis découpé. Sinon, chaque morceau est
        // lu puis chiffré à son tour.
        const legacy = session.legacy
            ? await encryptBufferForPeer(await file.arrayBuffer(), session.peerPublicKeyJWK, peerSeal(myPeerId.value, String(conn.peer)))
            : null;
        const totalChunks = Math.max(1, Math.ceil((legacy?.ciphertext.byteLength ?? file.size) / FILE_CHUNK_SIZE));

        if (session.legacy) {
            conn.send({ type: 'FILE_META', ...meta, totalChunks, encryptedAesKey: legacy!.encryptedAesKey, iv: legacy!.iv, alg: legacy!.alg });
        } else {
            await session.channel.send('file-meta', JSON.stringify({ ...meta, totalChunks }));
        }

        // await sur chaque envoi : DataConnection.send() renvoie une promesse
        // qui se résout une fois le morceau réellement accepté par le canal
        // (backpressure PeerJS gérée en interne) — l'attendre ici cadence
        // naturellement les mises à jour de progression sur le rythme réel
        // de l'envoi plutôt que de les afficher toutes d'un coup.
        for (let i = 0; i < totalChunks; i++) {
            if (meetSession.value !== session) throw new Error('Session terminée');
            const start = i * FILE_CHUNK_SIZE;
            if (session.legacy) {
                await conn.send({ type: 'FILE_CHUNK', fileId, chunkIndex: i, data: legacy!.ciphertext.slice(start, start + FILE_CHUNK_SIZE) });
            } else {
                await session.channel.send('file-chunk', encodeFileChunk(fileId, i, await file.slice(start, start + FILE_CHUNK_SIZE).arrayBuffer()));
            }
            updateFileMessage(fileId, { progress: Math.round(((i + 1) / totalChunks) * 100) });
        }

        updateFileMessage(fileId, { status: 'done', progress: 100 });

        return { error: null };

    } catch (e) {
        console.error("Erreur de chiffrement/d'envoi de fichier P2P:", e);
        updateFileMessage(fileId, { status: 'done' });
        return { error: "Échec de l'envoi du fichier." };
    }

};

/**
 * initPeer() peut résoudre avant que le Peer soit réellement prêt : sa garde
 * de départ (peer.value déjà non-null) ne dit rien sur l'événement 'open' —
 * et même sur une toute première init, la fonction ne l'attend pas non plus.
 * myPeerId.value reste alors vide, connectToPeer() s'arrête aussitôt sur son
 * garde-fou `!myId` (silencieusement, sans jamais réessayer), et l'appelant
 * restait bloqué indéfiniment sur "Établissement du canal sécurisé..." —
 * exactement le symptôme "parfois, ça reste bloqué" rapporté, une course
 * dépendant du temps de connexion au serveur de signalisation à ce moment
 * précis. L'ancien code (avant que initPeer() ne soit appelé une fois pour
 * toute la session dans OrgLayout.vue) attendait déjà explicitement ça — la
 * refonte avait fait sauter cette attente par erreur.
 */
const ensurePeerReady = async (): Promise<boolean> => {
    await initPeer(myOrgMemberId);
    return await waitFor(() => myPeerId.value !== '', 8000);
};

/**
 * Initie une nouvelle session (bouton "Session éphémère" dans ChatView.vue).
 * Seul ce chemin émet privateMeet:call — accepter une invitation entrante
 * passe par acceptIncomingMeet(), qui ne ré-émet jamais call. Les deux
 * confondus (l'ancien comportement, où PrivateMeetView.vue émettait call
 * inconditionnellement au montage, que ce soit pour appeler ou pour
 * répondre) est ce qui causait la notification d'appel entrant en double —
 * la personne qui répond ré-appelait sans le vouloir la personne qui
 * l'avait appelée.
 */
const startMeet = async (recipient: OrgMember) => {

    if (!recipient.id || !recipient.userId) return;

    activeMeetPeerId.value = recipient.id;
    activeMeetPeerUserId.value = recipient.userId;
    isMeetConnecting.value = true;
    meetLoadingStatus.value = 'Initialisation de la conversation...';

    router.push({ name: 'OrgThreadChatPrivateMeet', params: { userId: recipient.id } });

    const ready = await ensurePeerReady();
    if (!ready) {
        meetLoadingStatus.value = 'Connexion au serveur impossible.';
        setTimeout(() => {
            if (activeMeetPeerId.value === recipient.id) endMeet();
        }, 2000);
        return;
    }

    const socket = await useWSocket();

    const secret = crypto.getRandomValues(new Uint8Array(32));
    expectedPeer = { peerId: toMeetPeerId(recipient.id), secret };

    connectToPeer(recipient.id);

    outgoingMeet = { recipientUserId: recipient.userId, recipientMemberId: recipient.id, secret: bytesToB64(secret) };
    socket.value?.emit('privateMeet:call', { recipientId: recipient.userId, meetSecret: outgoingMeet.secret });
    meetLoadingStatus.value = 'En attente de la réponse...';
    startRingtone();
    armOutgoingTimeout(recipient.id);

};

/** Abandon côté appelant si personne ne répond, réarmé quand l'invitation est renvoyée. */
const armOutgoingTimeout = (recipientMemberId: string) => {
    clearPendingCallTimeout();
    pendingCallTimeout = setTimeout(() => {
        if (isMeetConnecting.value && activeMeetPeerId.value === recipientMemberId) {
            meetLoadingStatus.value = 'Aucune réponse, fermeture de la session.';
            setTimeout(() => {
                if (activeMeetPeerId.value === recipientMemberId) endMeet();
            }, 2000);
        }
    }, OUTGOING_RING_TIMEOUT);
};

/** Appelé par OrgLayout.vue à la réception d'une invitation : vrai s'il faut l'accepter d'office. */
export const takeExpectedMeetAutoAccept = (callerUserId: string): boolean => {
    const expected = expectedMeet;
    if (!expected || expected.callerUserId !== callerUserId) return false;
    expectedMeet = null;
    return expected.autoAccept && Date.now() < expected.until;
};

const removeIncomingMeetCard = (callerUserId: string) => {
    const { notifications } = useNotifications();
    notifications.value = notifications.value.filter(
        n => !(n.type === 'notif:privateMeet' && n.privateMeet?.userId === callerUserId)
    );
};

/**
 * Action sur la notification d'appel native (App.vue) : `autoAccept` pour Répondre. Si l'invitation est
 * déjà arrivée (app restée en mémoire), on y répond ; sinon on attend que l'app soit prête et on demande
 * à l'appelant de la renvoyer (privateMeet:ready).
 */
export const answerMeetFromNotification = async (callerUserId: string, autoAccept: boolean) => {
    if (incomingMeetSecrets.has(callerUserId)) {
        const caller = openedOrg.value?.members?.find(m => m.userId === callerUserId);
        if (autoAccept && caller) {
            removeIncomingMeetCard(callerUserId);
            await acceptIncomingMeet(caller);
        } else {
            startRingtone();
        }
        return;
    }
    if (isMeeting.value || isMeetConnecting.value) return;

    expectedMeet = { callerUserId, autoAccept, until: Date.now() + 45000 };
    const ready = await waitFor(
        () => meetSignalsReady && myPeerId.value !== '' && !!openedOrg.value?.members?.some(m => m.userId === callerUserId),
        30000, 200,
    );
    if (!ready || expectedMeet?.callerUserId !== callerUserId) return;
    const socket = await useWSocket();
    socket.value?.emit('privateMeet:ready', { callerId: callerUserId });
};

/**
 * Accepte une invitation entrante (bouton "Répondre" de la notification
 * notif:privateMeet) — émet privateMeet:accept (jamais fait côté client
 * avant ce fix, alors que le backend le gère déjà) au lieu de ré-émettre
 * call comme le faisait l'ancien PrivateMeetView.vue au montage.
 */
const acceptIncomingMeet = async (caller: OrgMember) => {

    if (!caller.id || !caller.userId) return;

    // La sonnerie de l'invitation entrante (démarrée dans OrgLayout.vue dès
    // la réception de privateMeet:incomingCall) s'arrête dès qu'on répond —
    // pas d'attendre que la connexion P2P s'établisse, comme pour un appel
    // classique (acceptCall() dans useSecurePeer.ts).
    stopRingtone();

    activeMeetPeerId.value = caller.id;
    activeMeetPeerUserId.value = caller.userId;
    isMeetConnecting.value = true;
    meetLoadingStatus.value = 'Établissement du canal sécurisé...';

    router.push({ name: 'OrgThreadChatPrivateMeet', params: { userId: caller.id } });

    const ready = await ensurePeerReady();
    if (!ready) {
        meetLoadingStatus.value = 'Connexion au serveur impossible.';
        setTimeout(() => {
            if (activeMeetPeerId.value === caller.id) endMeet();
        }, 2000);
        return;
    }

    const meetSecret = incomingMeetSecrets.get(caller.userId);
    incomingMeetSecrets.delete(caller.userId);
    if (!meetSecret) {
        // Invitation sans secret (client appelant non à jour) : le pair ne
        // pourrait pas être authentifié (audit FC6).
        meetLoadingStatus.value = "Invitation non sécurisée : votre correspondant doit mettre à jour Synco.";
        setTimeout(() => {
            if (activeMeetPeerId.value === caller.id) endMeet();
        }, 3000);
        return;
    }
    expectedPeer = { peerId: toMeetPeerId(caller.id), secret: b64ToBytes(meetSecret) };

    const socket = await useWSocket();

    socket.value?.emit('privateMeet:accept', { callerId: caller.userId });
    connectToPeer(caller.id);

    // Filet de sécurité : si la connexion P2P elle-même ne s'établit jamais
    // (négociation ICE bloquée, l'appelant a fermé sa page entre-temps,
    // etc.), rien d'autre ne sortait l'utilisateur de "Établissement du
    // canal sécurisé..." — contrairement à startMeet(), qui a déjà son
    // propre délai d'attente côté appelant.
    clearPendingCallTimeout();
    pendingCallTimeout = setTimeout(() => {
        if (isMeetConnecting.value && activeMeetPeerId.value === caller.id) {
            meetLoadingStatus.value = 'Impossible d\'établir la connexion.';
            setTimeout(() => {
                if (activeMeetPeerId.value === caller.id) endMeet();
            }, 2000);
        }
    }, 15000);

};

const declineIncomingMeet = async (caller: OrgMember) => {
    if (!caller.userId) return;
    stopRingtone();
    const socket = await useWSocket();
    socket.value?.emit('privateMeet:decline', { callerId: caller.userId });
};

/**
 * Vérifie, via les stats WebRTC réelles (comme getConnectionType() dans
 * useSecurePeer.ts), si le canal P2P est vraiment direct ou passe par un
 * relais — plutôt que d'afficher un badge "P2P" statique jamais vérifié
 * (ce qu'affichait PrivateMeetView.vue jusqu'ici).
 */
const getConnectionType = async (): Promise<'direct' | 'relay' | 'unknown'> => {
    const pc = connection.value?.peerConnection;
    if (!pc) return 'unknown';

    try {
        const stats = await pc.getStats();
        let pair: RTCIceCandidatePairStats | null = null;

        stats.forEach((report) => {
            if (report.type === 'candidate-pair' && report.state === 'succeeded' && (report as any).nominated) {
                pair = report as RTCIceCandidatePairStats;
            }
        });
        if (!pair) {
            stats.forEach((report) => {
                if (report.type === 'candidate-pair' && report.state === 'succeeded') {
                    pair = report as RTCIceCandidatePairStats;
                }
            });
        }
        if (!pair) return 'unknown';

        const local = stats.get((pair as RTCIceCandidatePairStats).localCandidateId);
        const remote = stats.get((pair as RTCIceCandidatePairStats).remoteCandidateId);
        const isRelay = local?.candidateType === 'relay' || remote?.candidateType === 'relay';

        return isRelay ? 'relay' : 'direct';
    } catch (e) {
        console.error('[PRIVATE-MEET] getConnectionType a échoué:', e);
        return 'unknown';
    }
};

// Émis quand JE mets fin à une session localement (raccrocher pendant que ça
// sonne/se connecte, ou un des timeouts sans réponse) AVANT qu'elle ait
// jamais été établie — sans ce signal, l'autre côté n'avait aucun moyen de
// savoir qu'on avait abandonné : sa carte "invitation entrante" restait
// affichée indéfiniment, et son propre statut de connexion restait bloqué.
// Ne PAS appeler ceci depuis un handler qui réagit déjà à un signal distant
// (privateMeet:declined/cancelled) — ça renverrait le signal à l'infini vers
// quelqu'un qui vient justement de l'émettre.
const notifyMeetCancelledIfUnconnected = () => {
    if (isConnected.value) return;
    const targetUserId = activeMeetPeerUserId.value;
    if (!targetUserId) return;
    useWSocket().then(socket => socket.value?.emit('privateMeet:cancel', { targetUserId }));
};

/**
 * Nettoyage local pur, sans notifier personne — utilisé par endMeet() (après
 * avoir notifié l'autre côté si besoin) ET directement par les handlers qui
 * réagissent à un signal DÉJÀ reçu de l'autre côté (privateMeet:declined,
 * privateMeet:cancelled), où prévenir en retour n'aurait pas de sens.
 *
 * Ne détruit PAS peer.value : c'est le point d'écoute PeerJS pour TOUTE la
 * session org (initialisé une fois par OrgLayout.vue), pas par conversation
 * — le détruire ici rendrait injoignable pour toute future session
 * éphémère après la première (même choix que cleanupCall() dans
 * useSecurePeer.ts, qui ne détruit jamais son peer non plus).
 */
const cleanupMeetState = () => {
    stopRingtone();
    outgoingMeet = null;
    connection.value?.close({ flush: true });
    connection.value = null;
    isConnected.value = false;
    isMeeting.value = false;
    isMeetConnecting.value = false;
    activeMeetPeerId.value = null;
    activeMeetPeerUserId.value = null;
    expectedPeer = null;
    resetSecurity();

    // Vider messages.value ne suffit pas à réellement libérer un fichier de
    // la mémoire : chaque bulle fichier porte un Blob URL (URL.createObjectURL,
    // côté envoyeur ET receveur) qui garde le Blob sous-jacent vivant tant
    // qu'il n'est pas explicitement révoqué — sans ça, le contenu déchiffré
    // resterait accessible en mémoire (via cette URL) bien après la fin de
    // la session éphémère.
    for (const msg of messages.value) {
        if (msg.fileUrl) URL.revokeObjectURL(msg.fileUrl);
    }
    messages.value = [];

    // Purge tout transfert de fichier entrant resté incomplet (session
    // fermée en plein milieu d'une réception) — ses morceaux déjà reçus ne
    // doivent pas non plus traîner en mémoire.
    incomingFileTransfers.clear();

    clearPendingCallTimeout();
};

/**
 * Termine la session en cours explicitement (bouton raccrocher, ou l'un des
 * timeouts sans réponse dans startMeet()/acceptIncomingMeet()). Ce n'est plus
 * déclenché automatiquement au démontage de PrivateMeetView.vue — une
 * session éphémère doit survivre à la navigation, seule une action
 * explicite (ou l'autre partie qui ferme) doit y mettre fin.
 * close({flush:true}) fait circuler un message de fermeture à travers le
 * canal avant de le fermer si la session était déjà connectée ; sinon
 * (encore en sonnerie/en cours d'établissement), notifyMeetCancelledIfUnconnected()
 * prévient l'autre côté par le même canal socket que privateMeet:call.
 */
const endMeet = () => {
    notifyMeetCancelledIfUnconnected();
    cleanupMeetState();
};

// Conservé pour compatibilité de nommage avec l'existant (composants qui
// appelaient destroyChat) — alias de endMeet.
const destroyChat = endMeet;

export default function usePrivateMeet() {

    return {
        myPeerId,
        isConnected,
        messages,
        hasPendingFileTransfer,
        activeMeetPeerId,
        activeMeetPeerUserId,
        isMeetConnecting,
        meetLoadingStatus,
        isE2EEReady: () => meetSession.value !== null,
        meetSasCode,
        isMeetLegacy,

        initPeer,
        connectToPeer,
        sendEncryptedMessage,
        sendEncryptedFile,
        startMeet,
        acceptIncomingMeet,
        declineIncomingMeet,
        endMeet,
        destroyChat,
        getConnectionType,
        // Exposée pour OrgLayout.vue : la sonnerie d'une invitation entrante
        // doit démarrer dès la réception de privateMeet:incomingCall (avant
        // même que l'utilisateur clique "Répondre"), qui n'est écouté que là.
        startRingtone
    };

}
