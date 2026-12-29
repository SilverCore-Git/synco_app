import { markRaw, ref, shallowRef, triggerRef } from 'vue';
import { Peer, type MediaConnection } from 'peerjs';
import type { User, OrgMember } from '@/types/types';
import { openedOrg } from '@/assets/var';
import useNotifications from './useNotifications';
import useWSocket from './useWSocket';
import { keycloak } from '@/assets/keycloak';
import { generateCallId } from '@/assets/utils/webhookCrypto';
import { getVoicePrefs, resolveCameraCaptureOptions } from '@/assets/utils/voicePrefs';
import { PEER_CONFIG } from '@/assets/utils/peerConfig';
import { debugLog } from '@/assets/utils/debugLog';
import { createPeerReconnector } from '@/assets/utils/peerReconnect';
import { normalizeSas } from '@/assets/utils/sas';
import { CallKeyAgreement, isCallKeyMessage, type CallKeyMessage } from '@/assets/utils/callKeyAgreement';
import sfetch from '@/assets/utils/sfetch';
import { createFrameTransform, preferVp8 } from '@/assets/utils/frameCrypto';
import { SoundService } from '@/services/SoundService';
import waitFor from '@/assets/utils/waitfor';
import { nativeRingsInstead } from '@/assets/nativeCalls';
import { guardScreenShareFrames } from '@/assets/tauriWebrtcShim';

// ============================================================================
// Types
// ============================================================================

interface SecureCallSession {
    call: MediaConnection;
    callId: string;
    peerId: string;
    e2eeKey: CryptoKey | null;
    e2eeKeyId: number;
    /** Worker RTCRtpScriptTransform (Firefox, Safari), cf. setupMediaEncryption. */
    frameWorker?: Worker;
    /** Échange de clés de cet appel (ML-KEM, ou repli ECDH face à une app ancienne) ; une paire par appel. */
    agreement: ReturnType<typeof markRaw<CallKeyAgreement>>;
    /** Issue de l'échange : `secure` = ML-KEM, `legacy` = app ancienne en face (D55), `failed` sinon. */
    keyState: 'pending' | 'secure' | 'legacy' | 'failed';
    keySettled: Promise<void>;
    settleKeys: () => void;
    keyExchangeTimeout: any | null;
    // Référence au canal 'secure-control' une fois ouvert, réutilisé pour la
    // renégociation manuelle (cf. triggerRenegotiation) — PeerJS ne réagit
    // jamais à 'negotiationneeded' (son Negotiator interne n'écoute pas cet
    // événement), donc une piste vidéo ajoutée après le début de l'appel
    // (pc.addTrack) n'est jamais réellement négociée avec le correspondant
    // par la signalisation PeerJS/serveur : on doit renégocier nous-mêmes,
    // via ce canal déjà chiffré et authentifié.
    dataChannel: RTCDataChannel | null;
    // Vrai dès que le flux distant arrive ('stream'), c-à-d dès que l'appel
    // a réellement été décroché — sert à distinguer un appel encore en
    // sonnerie (où ni MediaConnection.close() ni le canal HANGUP, pas encore
    // ouvert, ne préviennent le correspondant : cf. call:cancel) d'un appel
    // déjà établi qu'on raccroche normalement.
    answered: boolean;
}

/** Messages de `secure-control` : échange de clés (callKeyAgreement.ts), renégociation, raccrochage. */
interface ControlMessage extends CallKeyMessage {
    timestamp?: number;
    callId?: string;
    sdp?: RTCSessionDescriptionInit;
}

interface SecurityStatus {
    encrypted: boolean;
    authenticated: boolean;
    fingerprint: string;
    /** Surchiffrement des trames média réellement en place (audit FC8). */
    mediaE2EE?: boolean;
    /** App ancienne en face : clé non post-quantique, code non vérifiable (D55). */
    legacy?: boolean;
}

// ============================================================================
// State
// ============================================================================

const peer = ref<Peer | null>(null);
const fetchPeerTicket = async (): Promise<string | null> => {
    const res = await sfetch('/api/users/me/peer-ticket');
    return res.ok ? (await res.json()).ticket : null;
};
const peerReconnector = createPeerReconnector(() => peer.value, { fetchToken: fetchPeerTicket });
const localStream = ref<MediaStream | null>(null);
const screenStream = ref<MediaStream | null>(null);
const isCalling = ref<boolean>(false);
const isSpeaking = ref<boolean>(false);
const enteringCall = shallowRef<MediaConnection | null>(null);

const remoteStreams = ref<Map<string, MediaStream>>(new Map());
const activeCalls = ref<Map<string, SecureCallSession>>(new Map());
/** Session telle que rendue par `activeCalls` (types dépliés par Vue). */
type ActiveSession = typeof activeCalls.value extends Map<string, infer S> ? S : never;

const isMicOn = ref<boolean>(true);
const isCamOn = ref<boolean>(false);
const isScreenSharing = ref<boolean>(false);
// Caméra et partage d'écran se remplacent l'un l'autre sur l'unique piste
// vidéo (un seul sender vidéo à la fois) : si la caméra était active au
// moment de démarrer un partage d'écran, on le note ici pour la rallumer
// automatiquement à l'arrêt du partage plutôt que de laisser un écran noir.
let wasCamOnBeforeScreenShare = false;

// Deafen simple (mute de l'élément média distant) : à 2 personnes, le
// GainNode par-participant à volume réglable des vocal threads (useLiveKit.ts)
// serait de la sur-ingénierie — cf. plan.
const isDeafened = ref<boolean>(false);

// "Le correspondant parle" par peerId — équivalent P2P de ce que LiveKit
// fournit nativement (ActiveSpeakersChanged) pour les vocal threads.
const remoteSpeaking = ref<Map<string, boolean>>(new Map());

// "Le flux distant a une piste vidéo" par peerId, en primitif booléen plutôt
// que dérivé de remoteStreams.get(peerId).getVideoTracks() : sur une
// renégociation, le navigateur redonne le MÊME objet MediaStream que la
// première fois (même id), juste muté en place avec la piste ajoutée — donc
// un computed qui lit ses tracks recalcule bien (après triggerRef), mais son
// RÉSULTAT (cet objet, par référence) ne change pas, et Vue court-circuite
// la propagation vers les computed qui en dépendent (hasRemoteVideo)
// puisqu'il ne voit "rien de changé" à son niveau. Un booléen ici est comparé
// par valeur, pas par référence, donc ne souffre pas de ce court-circuit.
const remoteHasVideo = ref<Map<string, boolean>>(new Map());

// Éléments <video>/<audio> du flux distant réellement montés, enregistrés par
// CallOverlay.vue via :ref — nécessaire pour appliquer setSinkId (changement
// d'enceinte) sur l'élément qui joue vraiment le son, pas sur le MediaStream
// lui-même (qui n'a pas cette API).
const remoteMediaEls = new Map<string, HTMLMediaElement>();

// Security status
const callSecurityStatus = ref<Map<string, SecurityStatus>>(new Map());

// '/callSound.wav' n'a jamais existé dans public/ (404 silencieux — .play()
// rejette, avalé par .catch(() => {})) : la sonnerie en boucle des appels
// DM n'a donc jamais réellement joué de son, malgré ce code qui semblait
// la déclencher correctement. Le seul fichier son réellement présent et
// prévu pour cet usage est public/sounds/call_incoming.mp3.
const ringtone = new Audio('/sounds/call_incoming.mp3');
ringtone.loop = true;

// Tonalité d'attente côté appelant, tant que le destinataire n'a pas décroché.
const ringback = new Audio('/sounds/call_outgoing.mp3');
ringback.loop = true;

/** Coupe la sonnerie (appelé) et la tonalité d'attente (appelant). */
const stopRinging = () => {
    for (const audio of [ringtone, ringback]) {
        audio.pause();
        audio.currentTime = 0;
    }
};

// Durée maximale de sonnerie avant abandon automatique côté appelant, si
// personne ne décroche — sans ça, la sonnerie et la notification restaient
// affichées indéfiniment des deux côtés (rien ne mettait fin à l'appel tant
// que l'appelant ne raccrochait pas manuellement).
const CALL_RING_TIMEOUT = 30000;
let ringTimeoutId: ReturnType<typeof setTimeout> | null = null;

const clearRingTimeout = () => {
    if (ringTimeoutId) {
        clearTimeout(ringTimeoutId);
        ringTimeoutId = null;
    }
};

// Appel attendu après une action sur la notification d'appel native (nativeCalls.ts) : l'app vient de
// s'ouvrir et l'appelant va recomposer (call:ready → call:redial). Avec autoAccept (bouton Répondre),
// l'appel est décroché dès son arrivée au lieu d'afficher la carte d'appel entrant.
let expectedCall: { callerId: string; autoAccept: boolean; until: number } | null = null;
const EXPECTED_CALL_WINDOW = 45000;

const takeExpectedAutoAccept = (callerId: string): boolean => {
    const expected = expectedCall;
    if (!expected || expected.callerId !== callerId) return false;
    expectedCall = null;
    return expected.autoAccept && Date.now() < expected.until;
};

// Key exchange timeout (10 seconds)
const KEY_EXCHANGE_TIMEOUT = 10000;

// ============================================================================
// Main Composable
// ============================================================================

export default function useSecurePeer() {
    const { callNotif, notify } = useNotifications();

    /**
     * Initialize the Peer with secure configuration
     * Note: Media encryption uses DTLS-SRTP (built into WebRTC)
     * Additional E2EE for signaling is handled via data channels
     */
    const initPeer = async () => {
        // Cleanup existing peer if destroyed or disconnected
        if (peer.value) {
            if (peer.value.destroyed) {
                cleanupPeer();
            } else if (peer.value.disconnected) {
                try {
                    const ticket = await fetchPeerTicket();
                    if (!ticket) throw new Error('Ticket PeerJS indisponible.');
                    peer.value.options.token = ticket;
                    peer.value.reconnect();
                    return;
                } catch (e) {
                    console.error('[SECURE-PEER] Reconnect failed, recreating peer:', e);
                    cleanupPeer();
                }
            } else {
                // Peer is already connected
                return;
            }
        }

        const userInfo = await keycloak.loadUserInfo();
        const myId = userInfo.sub;

        if (!myId) return console.error("[SECURE-PEER] ID local introuvable.");

        // Ticket lié au compte, exigé par le serveur PeerJS pour enregistrer
        // cet id (audit FC6 §4).
        const ticketRes = await sfetch('/api/users/me/peer-ticket');
        if (!ticketRes.ok) return console.error("[SECURE-PEER] Ticket PeerJS indisponible.");
        const { ticket } = await ticketRes.json();

        peer.value = new Peer(myId, {
            token: ticket,
            host: import.meta.env.VITE_PEER_HOST || 'localhost',
            port: Number(import.meta.env.VITE_PEER_PORT || 9001),
            path: import.meta.env.VITE_PEER_PATH || '/webrtc',
            secure: import.meta.env.VITE_PEER_SECURE === 'true' || false,
            key: import.meta.env.VITE_PEER_PUBLISHABLE_KEY || 'peerjs',
            config: PEER_CONFIG,
            debug: 1
        });

        peer.value.on('open', () => {
            peerReconnector.reset();
        });

        peer.value.on('call', (call) => {
            handleIncomingCall(call);
        });

        peer.value.on('error', (err) => {
            console.error('[SECURE-PEER] Error:', err);
            // Don't automatically reconnect on all errors - let the caller handle it
        });

        peer.value.on('disconnected', () => {
            console.warn('[SECURE-PEER] Peer disconnected from server');
            // PeerJS ne se reconnecte jamais tout seul ici (contrairement au
            // socket.io principal) — sans cet appel explicite, un simple blip
            // réseau rendait ce client injoignable (calls entrants ET
            // sortants) jusqu'au rechargement complet de la page.
            peerReconnector.schedule();
        });

        peer.value.on('close', () => {
            console.warn('[SECURE-PEER] Peer connection closed');
            peerReconnector.cancel();
        });

        // Seul moyen fiable de savoir que l'appelant a raccroché/abandonné
        // AVANT qu'on ait répondu (cf. le commentaire détaillé sur
        // endCall()) — PeerJS ne relaie rien dans ce cas. Enregistré une
        // seule fois pour toute la session (comme le reste de initPeer()),
        // pas par appel.
        const socket = await useWSocket();
        socket.value?.off('call:cancelled');
        socket.value?.on('call:cancelled', ({ fromUserId }: { fromUserId: string }) => {
            const call = enteringCall.value;
            if (!call || call.peer !== fromUserId) return;
            const member = openedOrg.value?.members?.find(m => m.user?.id === fromUserId);
            if (!member) return;
            dismissMissedIncomingCall(call, member);
        });

        // Le destinataire vient d'ouvrir l'app depuis la notification d'appel (synco_api call:ready) :
        // l'offre partie pendant que son app était fermée est perdue, on recompose.
        socket.value?.off('call:redial');
        socket.value?.on('call:redial', ({ fromUserId }: { fromUserId: string }) => {
            redialIfRinging(fromUserId);
        });
    };

    const cleanupPeer = () => {
        peerReconnector.cancel();
        if (peer.value) {
            try {
                peer.value.off('open');
                peer.value.off('call');
                peer.value.off('error');
                peer.value.off('disconnected');
                peer.value.off('close');
                if (!peer.value.destroyed) {
                    peer.value.destroy();
                }
            } catch (e) {
                console.error('[SECURE-PEER] Error cleaning up peer:', e);
            }
            peer.value = null;
        }
    };

    // Utilisé à la fois par call.on('close') (l'appelant a fermé une
    // MediaConnection déjà négociée avec nous) et par le listener
    // call:cancelled ci-dessous (l'appelant a annulé via le socket, seul
    // moyen fiable de le savoir tant qu'on n'a pas encore répondu — cf.
    // commentaire détaillé sur endCall()). Le garde `enteringCall.value !==
    // call` protège contre un signal tardif/dupliqué arrivant après qu'on a
    // déjà répondu ou raccroché nous-mêmes.
    const dismissMissedIncomingCall = (call: MediaConnection, member: OrgMember) => {
        if (enteringCall.value !== call) return;
        enteringCall.value = null;
        callNotif.value = callNotif.value.filter(m => m.user?.id !== call.peer);
        stopRinging();
        // La carte "Appel entrant" disparaît (ligne au-dessus), mais sans
        // rien d'autre il n'en reste aucune trace — comme un vrai
        // téléphone, on laisse un "appel manqué" derrière.
        notify('notif:missedCall', member, 8000);
    };

    /**
     * Handle incoming call with security handshake
     */
    const handleIncomingCall = (call: MediaConnection) => {
        const member = openedOrg.value?.members?.find(m => m.user?.id === call.peer);
        if (!member) {
            call.close();
            return;
        }

        if (activeCalls.value.size > 0 || enteringCall.value) {
            call.close();
            return;
        }

        // Le correspondant peut raccrocher avant qu'on ait répondu (appel annulé) :
        // avant l'acceptation, aucun listener 'close' n'était posé sur cet appel,
        // donc enteringCall/callNotif/la sonnerie restaient bloqués indéfiniment
        // côté appelé, avec un bouton "Répondre" mort pointant vers un appel fermé.
        // Ceci ne couvre en réalité que le cas où NOUS fermons nous-mêmes cet
        // objet (ex: rejectCall()) — cf. call:cancelled plus bas pour le cas
        // réel rapporté (l'APPELANT raccroche), que .close() ne signale pas.
        call.on('close', () => dismissMissedIncomingCall(call, member));

        enteringCall.value = call;
        callNotif.value.push(member);

        // Répondu depuis la notification d'appel native : on décroche sans repasser par la carte.
        if (takeExpectedAutoAccept(call.peer)) {
            void acceptCall();
            return;
        }
        // App Android en arrière-plan : la notification native sonne déjà.
        if (!nativeRingsInstead()) ringtone.play().catch(() => {});
    };

    /** Abandon automatique côté appelant si personne ne décroche (CALL_RING_TIMEOUT). */
    const armRingTimeout = (recipientId: string) => {
        clearRingTimeout();
        ringTimeoutId = setTimeout(() => {
            const session = activeCalls.value.get(recipientId);
            if (session && !session.answered) endCall();
        }, CALL_RING_TIMEOUT);
    };

    /**
     * Côté appelant, sur call:redial : remplace l'offre PeerJS perdue (destinataire hors ligne quand on a
     * appelé) par une nouvelle, avec les mêmes métadonnées (callId) mais un échange de clés neuf. L'ancienne
     * MediaConnection est fermée sans ses écouteurs, sinon removePeerFromCall terminerait l'appel.
     */
    const redialIfRinging = (targetUserId: string) => {
        const session = activeCalls.value.get(targetUserId);
        if (!isCalling.value || !session || session.answered || !peer.value || !localStream.value) return;

        const previous = session.call;
        const metadata = previous.metadata;
        previous.off('close');
        previous.off('error');
        previous.off('stream');
        try { previous.close(); } catch { /* déjà fermée */ }
        endKeyAgreement(session);
        session.frameWorker?.terminate();

        const call = peer.value.call(targetUserId, localStream.value, { metadata });
        if (!call) return;
        handleCallEvents(call, true);
        armRingTimeout(targetUserId);
    };

    /**
     * Côté appelé, action sur la notification d'appel native (App.vue) : `autoAccept` pour Répondre.
     * Si l'appel est déjà arrivé (app restée en mémoire), on y répond ; sinon on attend que PeerJS et
     * l'organisation soient prêts, puis on demande à l'appelant de recomposer.
     */
    const answerFromNotification = async (callerId: string, autoAccept: boolean) => {
        if (enteringCall.value?.peer === callerId) {
            if (autoAccept) await acceptCall();
            else ringtone.play().catch(() => {});
            return;
        }
        if (activeCalls.value.size > 0) return;

        expectedCall = { callerId, autoAccept, until: Date.now() + EXPECTED_CALL_WINDOW };
        const ready = await waitFor(
            () => !!peer.value?.open && !!openedOrg.value?.members?.some(m => m.user?.id === callerId),
            30000, 200,
        );
        if (!ready || expectedCall?.callerId !== callerId) return;
        const socket = await useWSocket();
        socket.value?.emit('call:ready', { callerId });
    };

    /**
     * Set up secure data channel for encrypted signaling
     */
    const setupSecureDataChannel = (channel: RTCDataChannel, peerId: string) => {
        const session = activeCalls.value.get(peerId);
        if (!session) return;

        channel.onopen = async () => {
            debugLog('[SECURE-PEER] Data channel open with:', peerId);

            session.dataChannel = channel;

            session.keyExchangeTimeout = setTimeout(() => {
                if (session.keyState !== 'pending') return;
                console.warn('[SECURE-PEER] Key exchange timeout for:', peerId);
                failKeyExchange(session, 'TIMEOUT');
            }, KEY_EXCHANGE_TIMEOUT);

            await session.agreement.start().catch(error => {
                console.error('[SECURE-PEER] Key exchange error:', error);
                failKeyExchange(session, 'ERROR');
            });
        };

        // Un message à la fois : l'échange de clés est asynchrone, et une renégociation reçue juste
        // après KX2_FINISH ne doit pas le doubler. HANGUP passe devant.
        let queue: Promise<void> = Promise.resolve();
        channel.onmessage = (event) => {
            let message: ControlMessage;
            try {
                message = JSON.parse(event.data as string);
            } catch (error) {
                console.error('[SECURE-PEER] Error handling message:', error);
                return;
            }
            const run = () => handleControlMessage(message, session, channel);
            if (message?.type === 'HANGUP') void run();
            else queue = queue.then(run);
        };

        channel.onerror = (err) => {
            console.error('[SECURE-PEER] Data channel error:', err);
        };

        channel.onclose = () => {
            debugLog('[SECURE-PEER] Data channel closed for:', peerId);
            endKeyAgreement(session);
        };
    };

    const updateSecurityStatus = (peerId: string, patch: Partial<SecurityStatus>) => {
        const status = callSecurityStatus.value;
        const current = status.get(peerId) ?? { encrypted: false, authenticated: false, fingerprint: '' };
        callSecurityStatus.value = new Map(status).set(peerId, { ...current, ...patch });
    };

    /** Fin de l'échange, réussi ou non : délai levé, secrets éphémères effacés, attentes libérées. */
    const endKeyAgreement = (session: ActiveSession) => {
        if (session.keyExchangeTimeout) clearTimeout(session.keyExchangeTimeout);
        session.keyExchangeTimeout = null;
        session.agreement.dispose();
        if (session.keyState === 'pending') session.keyState = 'failed';
        session.settleKeys();
    };

    const failKeyExchange = (session: ActiveSession, fingerprint: 'TIMEOUT' | 'ERROR') => {
        if (session.keyState !== 'pending') return;
        endKeyAgreement(session);
        updateSecurityStatus(session.peerId, { encrypted: false, authenticated: false, fingerprint });
    };

    /**
     * Messages du canal `secure-control` : échange de clés, renégociation, raccrochage.
     */
    const handleControlMessage = async (
        message: ControlMessage,
        session: ActiveSession,
        channel: RTCDataChannel
    ) => {
        const { peerId } = session;
        // Appel terminé ou recomposé entre-temps.
        if (activeCalls.value.get(peerId)?.agreement !== session.agreement) return;

        // Validate timestamp (prevent replay attacks - accept messages within last 30 seconds)
        // Both fields are required: a message missing either one is rejected outright,
        // rather than skipping the check it would otherwise have failed.
        if (!message.timestamp || Math.abs(Date.now() - message.timestamp) > 30000) {
            console.warn('[SECURE-PEER] Rejecting key exchange message with missing/expired timestamp (possible replay attack)');
            return;
        }

        // Validate callId matches current session (prevent session confusion)
        if (!message.callId || message.callId !== session.callId) {
            console.warn('[SECURE-PEER] Rejecting key exchange message with missing/mismatched callId (possible session hijacking attempt)');
            return;
        }

        if (isCallKeyMessage(message.type)) {
            try {
                const result = await session.agreement.handle(message);
                if (!result) return;
                session.e2eeKey = result.key;
                session.frameWorker?.postMessage({ type: 'key', key: result.key });
                session.keyState = result.legacy ? 'legacy' : 'secure';
                endKeyAgreement(session);
                // « Authentifié » seulement après comparaison du code par l'utilisateur, jamais à
                // la seule fin de l'échange de clés (audit FC8).
                updateSecurityStatus(peerId, { encrypted: true, authenticated: false, fingerprint: result.sas, legacy: result.legacy });
                debugLog('[SECURE-PEER] Key exchange completed for:', peerId, result.legacy ? '(app ancienne)' : '');
            } catch (error) {
                console.error('[SECURE-PEER] Key exchange error:', error);
                failKeyExchange(session, 'ERROR');
            }
            return;
        }

        try {
            switch (message.type) {
                // PeerJS ne renégocie jamais tout seul (cf. commentaire sur
                // SecureCallSession.dataChannel) : quand l'autre côté active sa
                // caméra/son partage d'écran pour la première fois de l'appel
                // (pc.addTrack, pas encore de sender vidéo), il nous envoie sa
                // propre offer via ce canal pour qu'on négocie manuellement.
                case 'RENEGOTIATE_OFFER':
                    if (message.sdp) {
                        debugLog('[SECURE-PEER] RENEGOTIATE_OFFER reçue de', peerId, '— signalingState avant:', session.call.peerConnection.signalingState);
                        const pc = session.call.peerConnection;
                        await pc.setRemoteDescription(message.sdp);
                        // La piste ajoutée en face a son propre receiver : à surchiffrer aussi (D58).
                        protectAddedTracks(session);
                        const answer = await pc.createAnswer();
                        await pc.setLocalDescription(answer);
                        channel.send(JSON.stringify({
                            type: 'RENEGOTIATE_ANSWER',
                            sdp: answer,
                            timestamp: Date.now(),
                            callId: session.callId
                        } satisfies ControlMessage));
                        debugLog('[SECURE-PEER] RENEGOTIATE_ANSWER envoyée à', peerId, '— senders vidéo:', pc.getSenders().filter(s => s.track?.kind === 'video').length, 'receivers vidéo:', pc.getReceivers().filter(r => r.track?.kind === 'video').length);
                    } else {
                        console.warn('[SECURE-PEER] RENEGOTIATE_OFFER reçue sans sdp de', peerId);
                    }
                    break;

                case 'RENEGOTIATE_ANSWER':
                    if (message.sdp) {
                        await session.call.peerConnection.setRemoteDescription(message.sdp);
                        debugLog('[SECURE-PEER] RENEGOTIATE_ANSWER appliquée pour', peerId, '— signalingState:', session.call.peerConnection.signalingState);
                    } else {
                        console.warn('[SECURE-PEER] RENEGOTIATE_ANSWER reçue sans sdp de', peerId);
                    }
                    break;

                // MediaConnection.close() de PeerJS ne prévient jamais le
                // correspondant — il faut attendre que SON PROPRE ICE détecte
                // la perte de transport (état 'failed', pas juste
                // 'disconnected') pour que son propre call.on('close') se
                // déclenche, ce qui peut prendre de longues secondes, voire
                // ne jamais aboutir proprement selon le réseau. En fermant
                // notre côté ici en réponse à ce message explicite, on
                // déclenche notre 'close' local tout de suite, qui route vers
                // le même nettoyage (removePeerFromCall) que pour un
                // raccroché initié localement.
                case 'HANGUP':
                    debugLog('[SECURE-PEER] HANGUP reçu de', peerId);
                    session.call.close();
                    break;
            }
        } catch (error) {
            // Clé déjà établie : un échec de renégociation ne la remet pas en cause.
            console.error('[SECURE-PEER] Control message error:', error);
        }
    };

    /**
     * Renégocie manuellement la connexion (nouvelle offer/answer) après un
     * pc.addTrack() effectué en cours d'appel — PeerJS ne le fait jamais de
     * lui-même. Échangée via le canal 'secure-control' déjà ouvert plutôt que
     * par la signalisation PeerJS, pour ne pas avoir à toucher à son
     * Negotiator interne. Sans ça, la piste ajoutée existe bien localement
     * (le sender existe) mais le correspondant ne reçoit jamais le SDP décrivant
     * cette nouvelle piste : addTrack() seul ne suffit pas à la faire circuler.
     */
    const triggerRenegotiation = async (peerId: string) => {
        const session = activeCalls.value.get(peerId);
        if (!session?.dataChannel || session.dataChannel.readyState !== 'open') {
            console.warn('[SECURE-PEER] Impossible de renégocier : canal de signalisation indisponible pour', peerId, '(dataChannel:', session?.dataChannel?.readyState, ')');
            return;
        }

        try {
            const pc = session.call.peerConnection;
            debugLog('[SECURE-PEER] triggerRenegotiation pour', peerId, '— senders vidéo avant offer:', pc.getSenders().filter(s => s.track?.kind === 'video').length, 'signalingState:', pc.signalingState);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            session.dataChannel.send(JSON.stringify({
                type: 'RENEGOTIATE_OFFER',
                sdp: offer,
                timestamp: Date.now(),
                callId: session.callId
            } satisfies ControlMessage));
            debugLog('[SECURE-PEER] RENEGOTIATE_OFFER envoyée à', peerId);
        } catch (err) {
            console.error('[SECURE-PEER] triggerRenegotiation a échoué:', err);
        }
    };

    /**
     * Met à jour, en booléen primitif, si un peer a actuellement une piste
     * vidéo distante active — cf. commentaire sur remoteHasVideo plus haut
     * pour pourquoi ça ne peut pas être un computed dérivé de remoteStreams.
     * `some(readyState !== 'ended')` plutôt que `.length > 0` : une piste
     * coupée localement par l'autre côté (toggleCam/stopScreenShare, sans
     * renégociation) reste présente dans le stream, juste à l'état 'ended'.
     */
    const updateRemoteHasVideo = (peerId: string, stream: MediaStream) => {
        const hasVideo = stream.getVideoTracks().some(t => t.readyState !== 'ended');
        const videoMap = remoteHasVideo.value;
        videoMap.set(peerId, hasVideo);
        remoteHasVideo.value = videoMap;
    };

    /**
     * Handle call events with E2EE setup
     */
    const handleCallEvents = (call: MediaConnection, isCaller: boolean) => {
        const peerId = call.peer;

        // Le callId DOIT être partagé entre les deux côtés : handleControlMessage
        // rejette tout message dont le callId ne correspond pas exactement à
        // session.callId (protection anti session-hijacking). En générer un
        // localement ici, indépendamment de chaque côté, produisait deux valeurs
        // différentes qui ne pouvaient jamais correspondre — chaque échange de
        // clé était donc rejeté, sur CHAQUE appel. L'appelant le génère et le
        // transmet via call.metadata (cf. startCall) ; l'appelé le relit depuis
        // ce même metadata au lieu d'en fabriquer un autre.
        const callId = (call.metadata as { callId?: string } | undefined)?.callId
            || `${peerId}-${generateCallId()}`;

        let settleKeys = () => {};
        const keySettled = new Promise<void>(resolve => { settleKeys = resolve; });

        // Create secure session
        const session: SecureCallSession = {
            call,
            callId,
            peerId,
            e2eeKey: null,
            e2eeKeyId: Date.now(),
            agreement: markRaw(new CallKeyAgreement({
                role: isCaller ? 'caller' : 'callee',
                callId,
                localId: peer.value?.id ?? '',
                remoteId: peerId,
                sdp: () => ({
                    local: call.peerConnection?.localDescription?.sdp,
                    remote: call.peerConnection?.remoteDescription?.sdp,
                }),
                send: (message) => session.dataChannel?.send(JSON.stringify({ ...message, timestamp: Date.now(), callId } satisfies ControlMessage)),
            })),
            keyState: 'pending',
            keySettled,
            settleKeys,
            keyExchangeTimeout: null,
            dataChannel: null,
            answered: false
        };
        
        const calls = activeCalls.value;
        calls.set(peerId, session);
        activeCalls.value = calls;

        call.on('stream', (incomingStream) => {
            stopRinging();
            session.answered = true;
            clearRingTimeout();

            debugLog(
                '[SECURE-PEER] "stream" event for', peerId,
                '— audio tracks:', incomingStream.getAudioTracks().length,
                'video tracks:', incomingStream.getVideoTracks().length,
                'stream id:', incomingStream.id
            );

            // Store remote stream (DTLS-SRTP encryption is automatic in WebRTC)
            const streams = remoteStreams.value;
            streams.set(peerId, incomingStream);
            remoteStreams.value = streams;

            // Sur une renégociation (caméra/écran activé après le début de
            // l'appel), le navigateur redonne le MÊME objet MediaStream que la
            // première fois (même stream id), juste muté en place avec la
            // nouvelle piste — Map.set() sur une Map réactive ne déclenche rien
            // dans ce cas (Vue compare par référence). Forcé explicitement.
            triggerRef(remoteStreams);

            // Insuffisant à lui seul : un computed qui dérive de
            // remoteStreams.get(peerId).getVideoTracks() (ex: un ancien
            // hasRemoteVideo) se recalcule bien grâce au triggerRef ci-dessus,
            // mais son RÉSULTAT (ce même objet MediaStream, par référence) est
            // identique à avant — Vue voit alors "rien de changé" à CE niveau
            // et court-circuite la propagation vers les computed qui en
            // dépendent, qui ne se ré-exécutent donc jamais. D'où ce booléen
            // primitif à part, mis à jour explicitement ici : comparé par
            // valeur, il ne souffre pas de ce court-circuit.
            updateRemoteHasVideo(peerId, incomingStream);

            // Quand l'autre côté coupe sa caméra/son partage (toggleCam/
            // stopScreenShare), il ne renégocie PAS la fin de la piste — elle
            // reste dans le sender, juste arrêtée localement — donc aucun
            // nouvel événement 'stream' ne se déclenche ici pour nous
            // prévenir. La seule façon de le détecter côté receveur est
            // d'écouter la fin de la piste elle-même.
            incomingStream.getVideoTracks().forEach(track => {
                track.onended = () => updateRemoteHasVideo(peerId, incomingStream);
            });

            monitorAudio(incomingStream, (val) => {
                const speaking = new Map(remoteSpeaking.value);
                speaking.set(peerId, val);
                remoteSpeaking.value = speaking;
            });
        });

        call.on('close', () => removePeerFromCall(peerId));
        call.on('error', (err) => {
            console.error('[SECURE-PEER] Call error:', err);
            removePeerFromCall(peerId);
        });

        // Set up data channel for E2EE signaling
        if (isCaller) {
            const dataChannel = call.peerConnection.createDataChannel('secure-control');
            setupSecureDataChannel(dataChannel, peerId);
        } else {
            call.peerConnection.ondatachannel = (event) => {
                if (event.channel.label === 'secure-control') {
                    setupSecureDataChannel(event.channel, peerId);
                }
            };
        }
        
        setupMediaEncryption(session);
    };

    /**
     * Surchiffrement des trames de chaque piste de l'appel. Rappelée quand une piste vidéo s'ajoute
     * (protectAddedTracks) : `_e2eeSetup` évite de brancher deux fois le même sender ou receiver.
     */
    const setupMediaEncryption = (session: ActiveSession) => {
        const pc = session.call.peerConnection;
        const setMediaE2EE = (enabled: boolean) => updateSecurityStatus(session.peerId, { mediaE2EE: enabled });
        const chrome = 'createEncodedStreams' in RTCRtpSender.prototype;

        if (!chrome && !('RTCRtpScriptTransform' in window)) {
            console.warn('[SECURE-PEER] Ni Insertable Streams ni RTCRtpScriptTransform : le flux média ne sera pas doublement chiffré.');
            // L'interface ne doit plus promettre un surchiffrement absent (audit FC8).
            setMediaE2EE(false);
            return;
        }

        const protect = (target: any, side: 'send' | 'receive') => {
            if (!target.track || target._e2eeSetup) return;
            if (chrome) {
                const streams = target.createEncodedStreams();
                streams.readable.pipeThrough(createFrameTransform(side, () => session.e2eeKey, target.track.kind)).pipeTo(streams.writable);
            } else {
                // Standard (Firefox, Safari) : transform dans un worker, même format de trame
                // (cf. assets/utils/frameCrypto.ts). Un seul worker par appel.
                if (!session.frameWorker) {
                    session.frameWorker = new Worker(new URL('../workers/frameCrypto.worker.ts', import.meta.url), { type: 'module' });
                    if (session.e2eeKey) session.frameWorker.postMessage({ type: 'key', key: session.e2eeKey });
                }
                target.transform = new (window as any).RTCRtpScriptTransform(session.frameWorker, { side, kind: target.track.kind });
            }
            target._e2eeSetup = true;
        };

        try {
            pc.getSenders().forEach(sender => protect(sender, 'send'));
            pc.getReceivers().forEach(receiver => protect(receiver, 'receive'));
            // Un échec antérieur reste signalé : une piste non protégée peut encore circuler.
            if (callSecurityStatus.value.get(session.peerId)?.mediaE2EE !== false) setMediaE2EE(true);
        } catch (e) {
            console.error('[SECURE-PEER] Erreur setup E2EE:', e);
            setMediaE2EE(false);
        }
    };

    /**
     * Avec encodedInsertableStreams (PEER_CONFIG), Chrome retient les trames d'une piste tant que
     * createEncodedStreams n'est pas branché : on les relaie telles quelles (DTLS-SRTP seul).
     */
    const passAddedTracksThrough = (session: ActiveSession) => {
        if (!('createEncodedStreams' in RTCRtpSender.prototype)) return;
        const pc = session.call.peerConnection;
        for (const target of [...pc.getSenders(), ...pc.getReceivers()] as any[]) {
            if (!target.track || target._e2eeSetup) continue;
            target._e2eeSetup = true;
            const streams = target.createEncodedStreams();
            streams.readable.pipeTo(streams.writable).catch(() => { /* piste fermée */ });
        }
    };

    /**
     * Surchiffre une piste ajoutée en cours d'appel (caméra, partage d'écran ; D58). Pas face à une
     * app ancienne : elle ne surchiffre que l'audio de départ, et ne saurait pas lire cette vidéo.
     */
    const protectAddedTracks = (session: ActiveSession) => {
        if (session.keyState === 'legacy') {
            passAddedTracksThrough(session);
            return;
        }
        preferVp8(session.call.peerConnection);
        setupMediaEncryption(session);
    };

    /**
     * Enregistre/désenregistre l'élément <video>/<audio> qui joue réellement
     * le flux distant d'un peer — appelé via :ref depuis CallOverlay.vue.
     * Applique tout de suite l'enceinte déjà choisie (voicePrefs), pour que
     * changer de tuile focus/PiP (donc de <video> monté) ne perde pas le
     * choix précédent.
     */
    const registerRemoteMediaElement = (peerId: string, el: HTMLMediaElement | null) => {
        if (el) {
            remoteMediaEls.set(peerId, el);
            const speakerId = getVoicePrefs().speakerDeviceId;
            if (speakerId && 'setSinkId' in el) {
                (el as any).setSinkId(speakerId).catch(() => {});
            }
        }
        // Pas de suppression ici sur démontage (el === null) : le plein écran
        // et la fenêtre réduite ont chacun leur propre <video>, et pendant la
        // transition entre les deux, le nouveau peut se monter (et s'enregistrer)
        // avant que l'ancien ne se démonte — un `delete` ici effacerait alors le
        // bon élément qui vient d'être enregistré. cleanupCall()/removePeerFromCall()
        // nettoient déjà la map à la fin de l'appel ou du peer concerné.
    };

    /**
     * Change de périphérique micro/caméra/enceinte en cours d'appel, comme
     * switchDevice() dans useLiveKit.ts pour les vocal threads.
     */
    const switchDevice = async (kind: MediaDeviceKind, deviceId: string) => {
        if (kind === 'audiooutput') {
            for (const el of remoteMediaEls.values()) {
                if ('setSinkId' in el) {
                    await (el as any).setSinkId(deviceId).catch((e: unknown) =>
                        console.error('[SECURE-PEER] setSinkId a échoué:', e));
                }
            }
            return;
        }

        try {
            const newStream = kind === 'audioinput'
                ? await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } } })
                : await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } } });

            const newTrack = kind === 'audioinput' ? newStream.getAudioTracks()[0] : newStream.getVideoTracks()[0];
            if (!newTrack || !localStream.value) return;

            // videoinput : rien à remplacer si la caméra n'est pas active — le
            // device choisi sera repris à la prochaine activation via voicePrefs.
            if (kind === 'videoinput' && !isCamOn.value) {
                newTrack.stop();
                return;
            }

            const trackKind = kind === 'audioinput' ? 'audio' : 'video';
            const oldTrack = localStream.value.getTracks().find(t => t.kind === trackKind);
            if (oldTrack) {
                oldTrack.stop();
                localStream.value.removeTrack(oldTrack);
            }
            localStream.value.addTrack(newTrack);

            if (kind === 'audioinput') newTrack.enabled = isMicOn.value;

            activeCalls.value.forEach(session => {
                const sender = session.call.peerConnection.getSenders().find(s => s.track?.kind === trackKind);
                if (sender) sender.replaceTrack(newTrack);
                else if (kind === 'videoinput') session.call.peerConnection.addTrack(newTrack, localStream.value!);
            });
        } catch (err) {
            console.error('[SECURE-PEER] switchDevice a échoué:', err);
        }
    };

    /**
     * Applique une nouvelle résolution/framerate à la track vidéo active
     * (caméra ou partage d'écran) sans la republier, comme applyVideoQuality()
     * dans useLiveKit.ts.
     */
    const applyVideoQuality = async (
        source: 'camera' | 'screenshare',
        options: { resolution: { width: number; height: number }; frameRate: number }
    ) => {
        const track = source === 'camera'
            ? localStream.value?.getVideoTracks()[0]
            : screenStream.value?.getVideoTracks()[0];
        if (!track) return;

        try {
            await track.applyConstraints({
                width: options.resolution.width,
                height: options.resolution.height,
                frameRate: options.frameRate
            });
        } catch (err) {
            console.error('[SECURE-PEER] applyVideoQuality a échoué:', err);
        }
    };

    /**
     * Coupe/réactive le son du correspondant — mute simple de l'élément média
     * (cf. plan : pas de GainNode/volume par-participant, sur-ingénierie à 2).
     */
    const toggleDeafen = () => {
        isDeafened.value = !isDeafened.value;
    };

    /**
     * Toggle microphone
     */
    const toggleMic = () => {
        const audioTrack = localStream.value?.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            isMicOn.value = audioTrack.enabled;
            SoundService.play(audioTrack.enabled ? 'unmute' : 'mute', 0);
        }
    };

    /**
     * Ajoute/remplace la piste vidéo sortante sur chaque appel actif, en
     * renégociant manuellement (cf. triggerRenegotiation) quand aucun sender
     * vidéo n'existe encore — c'est TOUJOURS le cas au premier allumage de la
     * caméra ou de l'écran d'un appel (celui-ci démarre systématiquement
     * audio seul, cf. startCall/acceptCall), donc sans ce fallback PeerJS
     * n'a jamais négocié la piste avec le correspondant : elle existait bien
     * localement mais ne partait nulle part.
     */
    const publishVideoTrack = (track: MediaStreamTrack) => {
        activeCalls.value.forEach(async session => {
            // Le surchiffrement de la piste dépend de l'issue de l'échange de clés (D58).
            await session.keySettled;
            const stream = localStream.value;
            // Piste coupée ou appel terminé pendant l'attente.
            if (!stream || track.readyState === 'ended' || activeCalls.value.get(session.peerId)?.agreement !== session.agreement) return;
            const sender = session.call.peerConnection.getSenders().find(s => s.track?.kind === 'video');
            if (sender) {
                debugLog('[SECURE-PEER] publishVideoTrack: sender vidéo existant, replaceTrack (pas de renégociation nécessaire) pour', session.peerId);
                sender.replaceTrack(track);
            } else {
                debugLog('[SECURE-PEER] publishVideoTrack: aucun sender vidéo, addTrack + renégociation pour', session.peerId);
                session.call.peerConnection.addTrack(track, stream);
                protectAddedTracks(session);
                triggerRenegotiation(session.peerId);
            }
        });
    };

    /**
     * Retire la piste de partage d'écran (locale + arrête sa capture) sans
     * se soucier de rallumer la caméra ensuite — séparé de stopScreenShare()
     * pour que toggleCam() puisse l'appeler directement quand on bascule de
     * l'écran vers la caméra : passer par stopScreenShare() là aurait
     * déclenché SA propre reprise automatique de la caméra (cf. plus bas),
     * en plus de celle que toggleCam() s'apprête à faire lui-même juste
     * après — activant la caméra deux fois coup sur coup.
     */
    const clearScreenShareTrack = () => {
        const screenTrack = localStream.value?.getVideoTracks()[0];
        if (screenTrack) {
            screenTrack.stop();
            localStream.value?.removeTrack(screenTrack);
        }
        screenStream.value?.getTracks().forEach(t => t.stop());
        screenStream.value = null;
        isScreenSharing.value = false;
    };

    /**
     * Toggle camera. `captureOptions` (device/résolution/framerate) est
     * construit par la vue depuis voicePrefs à l'activation — même split de
     * responsabilité que toggleCamera() dans useLiveKit.ts.
     */
    const toggleCam = async (captureOptions?: { deviceId?: string; resolution?: { width: number; height: number }; frameRate?: number }) => {
        try {
            if (!isCamOn.value) {
                // Caméra et partage d'écran se remplacent sur l'unique piste
                // vidéo : on coupe proprement l'un avant de démarrer l'autre.
                if (isScreenSharing.value) {
                    wasCamOnBeforeScreenShare = false;
                    clearScreenShareTrack();
                }

                const videoStream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        deviceId: captureOptions?.deviceId ? { exact: captureOptions.deviceId } : undefined,
                        width: captureOptions?.resolution?.width,
                        height: captureOptions?.resolution?.height,
                        frameRate: captureOptions?.frameRate
                    }
                });
                const videoTrack = videoStream.getVideoTracks()[0];

                if (localStream.value) {
                    if (!videoTrack) return console.error('[SECURE-PEER] Video track is undefined');
                    localStream.value.addTrack(videoTrack);
                    publishVideoTrack(videoTrack);
                }

                isCamOn.value = true;
            } else {
                const videoTrack = localStream.value?.getVideoTracks()[0];
                if (videoTrack) {
                    videoTrack.stop();
                    localStream.value?.removeTrack(videoTrack);
                    isCamOn.value = false;
                }
            }
        } catch (err) {
            console.error("[SECURE-PEER] Erreur Cam:", err);
        }
    };

    /**
     * Toggle screen sharing. Même logique de `captureOptions` que toggleCam.
     * La piste est ajoutée à `localStream` (pas seulement `screenStream`) :
     * l'aperçu local (PiP dans CallOverlay.vue) est lié à `localStream`, donc
     * sans ça il continuait de montrer l'ancien contenu (caméra ou rien) au
     * lieu de l'écran partagé.
     */
    const toggleScreenShare = async (captureOptions?: { resolution?: { width: number; height: number; frameRate?: number } }) => {
        try {
            if (!isScreenSharing.value) {
                wasCamOnBeforeScreenShare = isCamOn.value;
                if (isCamOn.value) {
                    const camTrack = localStream.value?.getVideoTracks()[0];
                    if (camTrack) {
                        camTrack.stop();
                        localStream.value?.removeTrack(camTrack);
                    }
                    isCamOn.value = false;
                }

                screenStream.value = await navigator.mediaDevices.getDisplayMedia({
                    video: captureOptions?.resolution ? { ...captureOptions.resolution } : true
                });
                const screenTrack = screenStream.value.getVideoTracks()[0];

                if (!screenTrack) return console.error('[SECURE-PEER] screenTrack is undefined');

                localStream.value?.addTrack(screenTrack);
                publishVideoTrack(screenTrack);

                screenTrack.onended = () => stopScreenShare();
                isScreenSharing.value = true;
                // App Linux : une capture qui ne livre aucune image est arrêtée plutôt que d'envoyer du noir.
                void guardScreenShareFrames(screenTrack, async () => {
                    if (!isScreenSharing.value || screenStream.value?.getVideoTracks()[0] !== screenTrack) return;
                    await stopScreenShare();
                });
            } else {
                await stopScreenShare();
            }
        } catch (err) {
            console.error("[SECURE-PEER] Erreur ScreenShare:", err);
        }
    };

    /**
     * Stop screen sharing — rallume automatiquement la caméra si elle était
     * active avant le partage d'écran (comme Zoom/Discord), au lieu de
     * laisser un écran noir côté correspondant.
     */
    const stopScreenShare = async () => {
        clearScreenShareTrack();

        if (wasCamOnBeforeScreenShare) {
            wasCamOnBeforeScreenShare = false;
            const prefs = getVoicePrefs();
            const { resolution, frameRate } = resolveCameraCaptureOptions(prefs);
            await toggleCam({ deviceId: prefs.camDeviceId, resolution, frameRate });
        }
    };

    /**
     * Accept incoming call with E2EE
     */
    const acceptCall = async () => {
        if (!enteringCall.value) return;

        try {
            const micDeviceId = getVoicePrefs().micDeviceId;
            localStream.value = await navigator.mediaDevices.getUserMedia({
                audio: micDeviceId ? { deviceId: { exact: micDeviceId } } : true,
                video: false
            });
            isCamOn.value = false;

            monitorAudio(localStream.value, (val) => isSpeaking.value = val);
            enteringCall.value.answer(localStream.value);
            handleCallEvents(enteringCall.value, false);

            const peerId = enteringCall.value.peer;
            callNotif.value = callNotif.value.filter(m => m.user?.id !== peerId);
            enteringCall.value = null;
            isCalling.value = true;
            
        } catch (err) {
            console.error("[SECURE-PEER] Erreur acceptCall:", err);
        }
    };

    /**
     * Start a secure call with E2EE signaling
     */
    const startCall = async (recipient: User) => {
        if (!recipient?.id) {
            return console.error("[SECURE-PEER] ID du destinataire manquant.");
        }

        if (!peer.value || peer.value.destroyed) {
            debugLog('[SECURE-PEER] Initialisation de l\'instance Peer...');
            await initPeer();
            // Wait a bit for peer to be ready
            await new Promise(resolve => setTimeout(resolve, 500));
            if (!peer.value || peer.value.destroyed) {
                return console.error("[SECURE-PEER] Impossible d'initialiser Peer.");
            }
        }

        if (peer.value.disconnected) {
            try {
                debugLog('[SECURE-PEER] Tentative de reconnexion...');
                await peer.value.reconnect();
                // Wait for reconnection
                await new Promise(resolve => setTimeout(resolve, 1000));
                if (peer.value.disconnected) {
                    console.error('[SECURE-PEER] Échec de la reconnexion');
                    cleanupCall();
                    return;
                }
            } catch (e) {
                console.error('[SECURE-PEER] Erreur de reconnexion:', e);
                cleanupCall();
                return;
            }
        }

        // Prevent duplicate calls
        if (isCalling.value || enteringCall.value || activeCalls.value.size > 0) {
            console.warn('[SECURE-PEER] Un appel est déjà en cours');
            return;
        }

        try {
            const micDeviceId = getVoicePrefs().micDeviceId;
            localStream.value = await navigator.mediaDevices.getUserMedia({
                audio: micDeviceId ? { deviceId: { exact: micDeviceId } } : true,
                video: false
            });
            isCamOn.value = false;

            monitorAudio(localStream.value, (val) => isSpeaking.value = val);
            isCalling.value = true;
            ringback.play().catch(() => {});

            // Create call with E2EE metadata — callId généré ici et transmis dans
            // les metadata pour que handleCallEvents (côté appelé) le relise au
            // lieu d'en générer un différent (cf. commentaire dans handleCallEvents).
            const call = peer.value.call(recipient.id, localStream.value, {
                metadata: {
                    e2ee: true,
                    version: '2',
                    callId: `${recipient.id}-${generateCallId()}`
                }
            });

            if (!call) {
                throw new Error(`L'appel n'a pas pu être établi avec l'ID : ${recipient.id}`);
            }

            handleCallEvents(call, true);
            armRingTimeout(recipient.id);

            // Fait sonner le téléphone du destinataire même app fermée (push « appel » de synco_api) :
            // PeerJS ne passe pas par notre serveur, qui sans ça ignorerait qu'un appel commence.
            useWSocket().then(socket => socket.value?.emit('call:ring', { targetUserId: recipient.id }));

        } catch (err) {
            console.error("[SECURE-PEER] Erreur startCall:", err);
            cleanupCall();
        }
    };

    /**
     * Remove peer from call
     */
    const removePeerFromCall = (peerId: string) => {
        const session = activeCalls.value.get(peerId);
        
        if (session) endKeyAgreement(session);
        
        const streams = remoteStreams.value;
        streams.delete(peerId);
        remoteStreams.value = streams;

        session?.frameWorker?.terminate();

        const calls = activeCalls.value;
        calls.delete(peerId);
        activeCalls.value = calls;

        const status = callSecurityStatus.value;
        status.delete(peerId);
        callSecurityStatus.value = status;

        const speaking = new Map(remoteSpeaking.value);
        speaking.delete(peerId);
        remoteSpeaking.value = speaking;

        const videoMap = new Map(remoteHasVideo.value);
        videoMap.delete(peerId);
        remoteHasVideo.value = videoMap;

        remoteMediaEls.delete(peerId);

        // `session` absent = signal tardif/dupliqué (HANGUP puis 'close') pour
        // un pair déjà retiré : l'appel est déjà terminé, pas de second son.
        if (activeCalls.value.size === 0) cleanupCall({ playEndSound: !!session });
    };

    /**
     * Cleanup call resources
     */
    const cleanupCall = ({ playEndSound = false }: { playEndSound?: boolean } = {}) => {
        if (playEndSound) SoundService.play('call_disconnect');
        stopRinging();
        clearRingTimeout();
        localStream.value?.getTracks().forEach(track => track.stop());
        screenStream.value?.getTracks().forEach(track => track.stop());
        localStream.value = null;
        screenStream.value = null;
        
        activeCalls.value.forEach(session => {
            endKeyAgreement(session);
            session.frameWorker?.terminate();
        });
        
        remoteStreams.value = new Map();
        activeCalls.value = new Map();
        callSecurityStatus.value = new Map();
        remoteSpeaking.value = new Map();
        remoteHasVideo.value = new Map();
        remoteMediaEls.clear();
        enteringCall.value = null;
        isCalling.value = false;
        isCamOn.value = false;
        isScreenSharing.value = false;
        wasCamOnBeforeScreenShare = false;
        // Don't cleanup peer here - let the caller decide if they want to keep it
    };

    /**
     * End all calls
     */
    const endCall = () => {
        const hadCall = activeCalls.value.size > 0;
        activeCalls.value.forEach(session => {
            if (session.dataChannel?.readyState === 'open') {
                // Prévient le correspondant explicitement AVANT de fermer —
                // MediaConnection.close() de PeerJS ne signale rien de lui-même,
                // le correspondant devrait sinon attendre que son propre ICE
                // détecte la coupure (cf. commentaire sur le cas 'HANGUP').
                try {
                    session.dataChannel.send(JSON.stringify({
                        type: 'HANGUP',
                        timestamp: Date.now(),
                        callId: session.callId
                    } satisfies ControlMessage));
                } catch (e) {
                    // Le canal peut s'être fermé entre le check et l'envoi — sans
                    // conséquence, le correspondant détectera la coupure via ICE.
                }
            } else if (!session.answered) {
                // Ça sonne encore, personne n'a décroché : le canal HANGUP
                // ci-dessus n'existe pas encore, et MediaConnection.close()
                // (juste en dessous) ne relaie RIEN au correspondant côté
                // PeerJS (vérifié dans sa source : close() n'émet 'close' que
                // localement, aucun message n'est envoyé à l'autre pair tant
                // qu'il n'a pas répondu — son propre canal de négociation
                // n'existe même pas encore). Sans ce signal applicatif via le
                // socket, sa carte "Appel entrant" et sa sonnerie restaient
                // affichées indéfiniment après qu'on ait raccroché.
                const targetUserId = session.peerId;
                useWSocket().then(socket => socket.value?.emit('call:cancel', { targetUserId }));
            }
            session.call.close();
        });
        cleanupCall({ playEndSound: hadCall });
    };

    /**
     * Monitor audio levels
     */
    const monitorAudio = (stream: MediaStream, callback: (speaking: boolean) => void) => {
        const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
        const source = audioContext.createMediaStreamSource(stream);
        const analyzer = audioContext.createAnalyser();
        analyzer.fftSize = 256;
        source.connect(analyzer);
        const dataArray = new Uint8Array(analyzer.frequencyBinCount);

        const checkVolume = () => {
            if (!stream.active || !isCalling.value) {
                audioContext.close();
                return;
            }

            analyzer.getByteFrequencyData(dataArray);
            const average = dataArray.reduce((a, b) => a + b, 0) / dataArray.length;
            callback(average > 35);
            requestAnimationFrame(checkVolume);
        };
        checkVolume();
    };

    /**
     * Verify call security fingerprint (for user verification - SAS)
     */
    const verifySecurityFingerprint = (peerId: string, userProvidedFingerprint: string): boolean => {
        const status = callSecurityStatus.value.get(peerId);
        // Face à une app ancienne, pas de code : la vérification reste impossible (D55).
        if (!status?.encrypted || status.legacy || !status.fingerprint) return false;
        return normalizeSas(status.fingerprint) === normalizeSas(userProvidedFingerprint);
    };

    /**
     * Vérifie, via les stats WebRTC réelles de la connexion (pas une simple
     * supposition depuis la config), si le média circule vraiment en direct
     * entre les deux pairs ou passe par un serveur relais TURN. PEER_CONFIG
     * ne déclare que des serveurs STUN (pas de TURN) : quand la connexion
     * aboutit, elle est donc nécessairement directe — mais ceci le confirme
     * depuis la paire de candidats ICE réellement sélectionnée, plutôt que de
     * se fier uniquement à la config statique.
     */
    const getConnectionType = async (peerId: string): Promise<'direct' | 'relay' | 'unknown'> => {
        const session = activeCalls.value.get(peerId);
        const pc = session?.call.peerConnection;
        if (!pc) return 'unknown';

        try {
            const stats = await pc.getStats();
            let pair: RTCIceCandidatePairStats | null = null;

            stats.forEach((report) => {
                if (report.type === 'candidate-pair' && report.state === 'succeeded' && (report as any).nominated) {
                    pair = report as RTCIceCandidatePairStats;
                }
            });

            // Repli si aucune paire n'est marquée "nominated" par ce navigateur
            // (le champ est optionnel selon les implémentations).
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
            console.error('[SECURE-PEER] getConnectionType a échoué:', e);
            return 'unknown';
        }
    };

    /**
     * Get security status for a call
     */
    const getCallSecurityStatus = (peerId: string): SecurityStatus => {
        return callSecurityStatus.value.get(peerId) || { encrypted: false, authenticated: false, fingerprint: '' };
    };

    return {
        initPeer,
        startCall,
        endCall,
        acceptCall,
        answerFromNotification,
        cleanupPeer,
        rejectCall: () => {
            if (!enteringCall.value) return;
            const call = enteringCall.value;
            // Nullifié AVANT .close() : le listener 'close' posé dans
            // handleIncomingCall (qui pousse la notification "Appel manqué"
            // quand c'est l'APPELANT qui raccroche avant réponse) se base sur
            // `enteringCall.value !== call` pour ignorer une fermeture qu'on a
            // nous-mêmes déclenchée via "Refuser" — un refus explicite n'est
            // pas un appel manqué. Si .close() émet 'close' de façon
            // synchrone (comportement PeerJS), l'ancien ordre (close() avant
            // la remise à null) aurait laissé passer la garde par erreur.
            enteringCall.value = null;
            call.close();
            callNotif.value = callNotif.value.filter(m => m.user?.id !== call.peer);
            stopRinging();
        },
        toggleMic,
        toggleCam,
        toggleScreenShare,
        toggleDeafen,
        switchDevice,
        applyVideoQuality,
        registerRemoteMediaElement,
        remoteStreams,
        remoteSpeaking,
        remoteHasVideo,
        localStream,
        isCalling,
        isSpeaking,
        isMicOn,
        isCamOn,
        isScreenSharing,
        isDeafened,
        enteringCall,
        activeCalls,
        // Security features
        getCallSecurityStatus,
        verifySecurityFingerprint,
        getConnectionType,
        callSecurityStatus
    };
}