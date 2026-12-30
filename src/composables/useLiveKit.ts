import { ref, reactive, shallowRef } from 'vue';
import {
    Room,
    RoomEvent,
    RemoteTrack,
    Track,
    Participant,
    ExternalE2EEKeyProvider,
    VideoPresets,
    ScreenSharePresets,
    type VideoCaptureOptions,
    type ScreenShareCaptureOptions,
    type AudioCaptureOptions,
    type LocalAudioTrack,
    type RemoteTrackPublication
} from 'livekit-client';
import { openedOrg } from '@/assets/var';
import { E2EEUnloked } from '@/assets/utils/crypto';
import { openServedThreadKey } from '@/assets/utils/threadKeys';
import { UnprovenKeyError } from '@/assets/utils/keyVersions';
import { RNNoiseProcessor } from '@/assets/utils/rnnoiseProcessor';
import { getVoicePrefs, saveVoicePrefs } from '@/assets/utils/voicePrefs';
// En dev, Vite force toujours le worker ?worker en type: module (visible en
// Réseau : ...e2ee.worker.js?worker_file&type=module), quelle que soit la
// façon dont on l'instancie côté code — donc .mjs (la cible "import" de la
// map exports du package, un vrai module ES) et non .js (la cible "require",
// un bundle UMD/IIFE). Charger l'UMD en module fonctionnait par chance sur
// Chrome mais échouait sur Firefox (onerror vide, sans message).
import E2EEWorker from '../../node_modules/livekit-client/dist/livekit-client.e2ee.worker.mjs?worker';
import useWSocket from './useWSocket';
import { useToast } from './useToast';
import { guardScreenShareFrames } from '@/assets/tauriWebrtcShim';
import { SoundService } from '@/services/SoundService';
import sfetch from '@/assets/utils/sfetch';
import { speakingIds, startSpeakingDetector, stopSpeakingDetector } from './speakingDetector';
import type { OrgMember } from '@/types/types';
import { useCallTranscription } from './useCallTranscription';


const room = shallowRef<Room | null>(null);
const isConnected = ref<boolean>(false);
const allParticipants = shallowRef<Participant[]>([]);
const audioTracks = ref<Map<string, RemoteTrack>>(new Map());
const videoTracks = ref<Map<string, RemoteTrack>>(new Map());

const isMicEnabled = ref<boolean>(false);
const isCameraEnabled = ref<boolean>(false);
const isScreenShareEnabled = ref<boolean>(false);
const isDeafened = ref<boolean>(false);
const keyProvider = new ExternalE2EEKeyProvider();
let intentionalDisconnect = false;

const isNoiseSuppressionEnabled = ref<boolean>(getVoicePrefs().noiseSuppressionEnabled);
let noiseProcessor: RNNoiseProcessor | null = null;

/**
 * État réel du chiffrement de bout en bout de l'appel en cours, lu sur la
 * Room après connexion — jamais supposé (audit FC3).
 */
const isCallE2EE = ref<boolean>(false);

/**
 * Dev seulement : l'API locale annonce un LiveKit local en ws:// (LIVEKIT_HOST=localhost:7880), alors que la page est
 * servie en https:// par Vite. WebKit (app de bureau Tauri en dev) bloque ce contenu mixte même vers localhost, là
 * où Firefox et Chromium le laissent passer. La signalisation passe alors par le proxy /livekit-dev de vite.config.ts,
 * en https comme la page ; les médias (UDP) vont toujours directement au serveur. Absent des builds.
 */
function reachableLiveKitUrl(url: string): string
{
    if (!import.meta.env.DEV || window.location.protocol !== 'https:') return url;
    try
    {
        const parsed = new URL(url);
        const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        if (parsed.protocol === 'ws:' && local) return `wss://${window.location.host}/livekit-dev`;
    }
    catch { /* URL invalide : livekit-client la refusera lui-même */ }
    return url;
}

/** Salon sans clé E2EE : rejoindre en clair exige un choix explicite. */
export class CallNotEncryptedError extends Error {
    constructor() {
        super("Ce salon vocal n'est pas chiffré de bout en bout.");
        this.name = 'CallNotEncryptedError';
    }
}

/** Le salon est chiffré mais le chiffrement n'a pas pu être mis en place : on ne rejoint pas. */
export class CallEncryptionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CallEncryptionError';
    }
}

/** Origine de la clé du salon pas encore prouvée sur cet appareil (UnprovenKeyError). */
export class CallKeyUnprovenError extends CallEncryptionError {}

export interface ConnectOptions {
    /** Le serveur indique que le salon est chiffré (au moins un membre a une ThreadKey). */
    e2eeRequired?: boolean;
    /** L'utilisateur a accepté explicitement de rejoindre un salon non chiffré. */
    allowUnencrypted?: boolean;
    // FC4 §2 : même enveloppe que get-thread-access/fileKeys.ts, servie par
    // /api/livekit/token aux côtés de e2eeKey.
    creatorId?: string | null;
    commitment?: string | null;
    envelopeDelegationId?: string | null;
    signature?: string | null;
    /** Version de la clé servie (`e2eeKeyVersion` de /api/livekit/token, docs/plan/14 §4.2) ; absente = 1. */
    keyVersion?: number | null;
    /** `transcription` de /api/livekit/token : la transcription en cours dans ce salon, vue avant que le micro soit capté. */
    transcription?: unknown;
    roomName?: string;
    /** L'utilisateur gère ce salon (peut arrêter une transcription démarrée par un autre). */
    canManage?: boolean;
}

// ── Volume local par participant (0-200%) ───────────────────────────────
// Un <audio> natif plafonne à 100% (el.volume max = 1) : pour permettre un
// boost au-delà, chaque flux audio distant est routé à travers un GainNode
// Web Audio plutôt que de compter sur el.volume.
const VOLUMES_STORAGE_KEY = 'synco:voiceVolumes';
let audioCtx: AudioContext | null = null;
const gainNodes = new Map<string, GainNode>();
const participantVolumes = reactive<Map<string, number>>(new Map());

function loadStoredVolumes(): Record<string, number> {
    try {
        const raw = localStorage.getItem(VOLUMES_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function persistVolumes() {
    try {
        const obj: Record<string, number> = {};
        participantVolumes.forEach((v, k) => { obj[k] = v; });
        localStorage.setItem(VOLUMES_STORAGE_KEY, JSON.stringify(obj));
    } catch {
        // localStorage indisponible (navigation privée, quota) : préférence non persistée, sans impact fonctionnel
    }
}

function getStoredVolume(identity: string): number {
    if (participantVolumes.has(identity)) return participantVolumes.get(identity)!;
    const stored = loadStoredVolumes()[identity];
    const vol = typeof stored === 'number' ? stored : 100;
    participantVolumes.set(identity, vol);
    return vol;
}

/**
 * Choix « pour moi » pendant l'appel, jamais envoyés au serveur ni aux autres : personnes dont je coupe le son, et
 * personnes dont je masque la vidéo (caméra et partage d'écran : je me désabonne de leurs pistes, leur tuile montre
 * leur avatar). Remis à zéro en quittant l'appel.
 */
const mutedForMe = reactive<Set<string>>(new Set());
const hiddenForMe = reactive<Set<string>>(new Set());

/** Gain d'écoute d'un participant : assourdi, coupé pour moi, sinon son volume (0-200 %). */
function gainFor(identity: string): number {
    return isDeafened.value || mutedForMe.has(identity) ? 0 : getStoredVolume(identity) / 100;
}

function getAudioContext(): AudioContext {
    if (!audioCtx) audioCtx = new AudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
}


/**
 * Unwraps the room's E2EE media key from the sealed blob (`pq1` or RSA-OAEP) the
 * backend returns alongside the LiveKit token. That blob is the thread's
 * existing ThreadKey — the same AES key already used for this thread's
 * text messages, already securely distributed per-member (cf.
 * encryptThreadKeyForMember). The backend only ever handles/stores the
 * ciphertext; it's meaningless without the recipient's private key.
 *
 * Returns null when there's nothing to decrypt (thread has no E2EE key,
 * e.g. a guest joining via invite link, or a non-E2EE thread) — callers
 * treat that as "this call isn't E2EE", not an error.
 */
/**
 * Clé média dédiée, dérivée de la ThreadKey et liée au salon : la clé de
 * messages n'est jamais réutilisée telle quelle par un second protocole
 * (audit FC3 §4). Déterministe : tous les membres obtiennent la même.
 */
async function deriveMediaKey(threadKeyRaw: ArrayBuffer, threadId: string): Promise<ArrayBuffer> {
    const ikm = await crypto.subtle.importKey('raw', threadKeyRaw, 'HKDF', false, ['deriveBits']);
    return crypto.subtle.deriveBits(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(32),
            info: new TextEncoder().encode(`synco-livekit-media-v1:${threadId}`),
        },
        ikm,
        256,
    );
}

async function unwrapRoomKey(
    encryptedThreadKey: string | null | undefined,
    threadId: string,
    opts: Pick<ConnectOptions, 'creatorId' | 'commitment' | 'signature' | 'envelopeDelegationId' | 'keyVersion'> = {}
): Promise<ArrayBuffer | null> {
    if (!encryptedThreadKey || !E2EEUnloked.value) return null;
    try {
        // Revue L21c (I5, PC120) : même chemin que les messages du salon — version SERVIE, enveloppe vérifiée par
        // verifyServedKeyEnvelope (stricte en version ≥ 2) puis épinglage à cette version. Plus de version 1 en dur : une clé
        // renouvelée n'empoisonne plus l'épingle de la version 1.
        const { key } = await openServedThreadKey(threadId, {
            encryptedKey: encryptedThreadKey,
            version: opts.keyVersion ?? undefined,
            creatorId: opts.creatorId,
            commitment: opts.commitment,
            signature: opts.signature,
            envelopeDelegationId: opts.envelopeDelegationId,
        });
        return await crypto.subtle.exportKey('raw', key);
    } catch (e) {
        // Un appel est une écriture : refusé, avec sa raison, tant que l'origine de la clé n'est pas prouvée ici.
        if (e instanceof UnprovenKeyError) throw new CallKeyUnprovenError(e.message);
        console.error('[LiveKit E2EE] Impossible de déchiffrer la clé du salon:', e);
        return null;
    }
}

/**
 * L'activation réelle de l'E2EE est un aller-retour asynchrone avec le
 * worker (postMessage 'enable' → le worker répond 'enable' confirmé →
 * ParticipantEncryptionStatusChanged) : `room.isE2EEEnabled` juste après
 * `connect()` peut encore valoir false alors que l'activation est seulement
 * en cours, pas en échec (observé plus lent sur Firefox que Chrome,
 * suffisant pour perdre la course sur une vérification synchrone). On
 * attend donc le véritable événement, avec un timeout en dernier recours.
 */
function waitForE2EEActivation(room: Room, timeoutMs: number): Promise<boolean> {
    if (room.isE2EEEnabled) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
        let settled = false;
        const cleanup = () => {
            clearTimeout(timer);
            room.off(RoomEvent.ParticipantEncryptionStatusChanged, onStatusChanged);
        };
        const onStatusChanged = (encrypted: boolean, participant?: Participant) => {
            if (settled || !encrypted) return;
            if (participant && participant.identity !== room.localParticipant.identity) return;
            settled = true;
            cleanup();
            resolve(true);
        };
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(room.isE2EEEnabled);
        }, timeoutMs);
        room.on(RoomEvent.ParticipantEncryptionStatusChanged, onStatusChanged);
    });
}


function useLiveKit()
{
    
    const getWSData = (r: Room) => {

        const list = [r.localParticipant, ...Array.from(r.remoteParticipants.values())];

        return list.map(p => ({
            identity: p.identity,
            isSpeaking: p.isSpeaking,
            isMicrophoneEnabled: p.isMicrophoneEnabled,
            isCameraEnabled: p.isCameraEnabled,
            isScreenShareEnabled: p.isScreenShareEnabled,
            metadata: JSON.stringify(openedOrg.value?.members?.find((m: OrgMember) => m.userId === p.identity)?.user),
        }));

    };

    const broadcastUpdate = async (threadId: string, spaceId: string, customList?: any[]) => {

        const socket = (await useWSocket()).value;
        if (!socket) return;

        socket.emit('voc:update', { 
            participants: customList || (room.value ? getWSData(room.value) : []), 
            threadId, 
            orgId: openedOrg.value?.id, 
            spaceId 
        });

    };

    const syncLocalState = () => {

        if (!room.value) return;
        const lp = room.value.localParticipant;
        isMicEnabled.value = lp.isMicrophoneEnabled;
        isCameraEnabled.value = lp.isCameraEnabled;
        isScreenShareEnabled.value = lp.isScreenShareEnabled;
        
    };

    const connectToRoom = async (
        url: string,
        token: string,
        threadId: string,
        spaceId: string,
        encryptedRoomKey?: string | null,
        opts: ConnectOptions = {},
    ) => {

        // Échec fermé (audit FC3) : un salon chiffré ne se rejoint jamais en
        // clair, que la clé manque, soit indéchiffrable ou que l'activation
        // échoue ; un salon sans clé ne se rejoint en clair qu'après un choix
        // explicite de l'utilisateur.
        const threadKeyRaw = await unwrapRoomKey(encryptedRoomKey, threadId, opts);
        if (!threadKeyRaw && (encryptedRoomKey || opts.e2eeRequired)) {
            throw new CallEncryptionError(encryptedRoomKey
                ? "La clé de chiffrement du salon n'a pas pu être déchiffrée (code PIN verrouillé ?)."
                : "Ce salon est chiffré de bout en bout mais vous n'en avez pas encore la clé.");
        }
        if (!threadKeyRaw && !opts.allowUnencrypted) {
            throw new CallNotEncryptedError();
        }

        if (room.value)
        {
            // Changement de salon : pas de son de déconnexion entre les deux.
            await leaveRoom(room.value.name, spaceId, { silent: true });
        }

        let e2eeOptions = undefined;
        if (threadKeyRaw)
        {
            const mediaKey = await deriveMediaKey(threadKeyRaw, threadId);
            new Uint8Array(threadKeyRaw).fill(0);
            await keyProvider.setKey(mediaKey);
            new Uint8Array(mediaKey).fill(0);
            e2eeOptions = {
                keyProvider,
                worker: new E2EEWorker(),
            };
        }

        const newRoom = new Room({
            adaptiveStream: true,
            dynacast: true,
            e2ee: e2eeOptions,
            // Simulcast : publie plusieurs couches de qualité (caméra ET partage
            // d'écran) — le SFU ne transmet à chaque spectateur que la couche
            // adaptée à sa bande passante réelle (combiné à adaptiveStream/dynacast
            // ci-dessus), ce qui évite les lags dus à une connexion faible chez un
            // participant sans dégrader tout le monde.
            publishDefaults: {
                simulcast: true,
                videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
                screenShareSimulcastLayers: [ScreenSharePresets.h360fps15, ScreenSharePresets.h720fps15],
            }
        });

        if (e2eeOptions)
        {
            // L'option `e2ee` du constructeur installe le worker sans activer
            // le chiffrement : sans cet appel, encryptionType reste NONE et
            // le média part en clair vers le SFU (audit FC3). Avant connect()
            // pour que la première piste micro soit déjà publiée chiffrée.
            await newRoom.setE2EEEnabled(true);
        }

        newRoom.on(RoomEvent.ParticipantEncryptionStatusChanged, (encrypted, participant) => {
            if (!participant || participant.identity === newRoom.localParticipant.identity) {
                isCallE2EE.value = encrypted;
            } else if (e2eeOptions && !encrypted) {
                useToast().show(`${participant.name || 'Un participant'} n'est pas chiffré de bout en bout`, 'error');
            }
        });
        newRoom.on(RoomEvent.EncryptionError, (err) => {
            console.error('[LiveKit E2EE]', err);
            useToast().show("Erreur de chiffrement de l'appel", 'error');
        });

        const handleSync = () => {
            // Un mute forcé côté serveur (modération) ne déclenche que TrackMuted,
            // pas LocalTrackPublished/Unpublished : sans ce resync ici, le bouton
            // micro local resterait affiché "actif" après un mute distant.
            syncLocalState();
            allParticipants.value = [newRoom.localParticipant, ...Array.from(newRoom.remoteParticipants.values())];
            broadcastUpdate(threadId, spaceId);
        };

        // ActiveSpeakersChanged/ConnectionQualityChanged peuvent arriver en
        // rafale (plusieurs personnes qui parlent en même temps) ; on groupe
        // ces re-rendus sur une frame plutôt que d'en déclencher un par event.
        let syncScheduled = false;
        const scheduleSync = () => {
            if (syncScheduled) return;
            syncScheduled = true;
            requestAnimationFrame(() => {
                syncScheduled = false;
                handleSync();
            });
        };

        newRoom.on(RoomEvent.ParticipantConnected, handleSync);
        newRoom.on(RoomEvent.ParticipantDisconnected, handleSync);
        // Quelqu'un rejoint ou quitte le salon (les autres, jamais soi-même).
        newRoom.on(RoomEvent.ParticipantConnected, () => SoundService.play('call_join'));
        newRoom.on(RoomEvent.ParticipantDisconnected, () => SoundService.play('call_disconnect'));
        newRoom.on(RoomEvent.TrackMuted, handleSync);
        newRoom.on(RoomEvent.TrackUnmuted, handleSync);
        newRoom.on(RoomEvent.ParticipantMetadataChanged, handleSync);
        newRoom.on(RoomEvent.ActiveSpeakersChanged, scheduleSync);
        newRoom.on(RoomEvent.ConnectionQualityChanged, scheduleSync);

        // Le stop natif du "partage d'écran" via la barre du navigateur (ou une
        // caméra coupée hors de nos boutons) dépublie la track sans passer par
        // toggleCamera/toggleScreenShare : sans ça, isCameraEnabled/
        // isScreenShareEnabled restent bloqués sur leur dernière valeur connue.
        const resyncLocal = () => { syncLocalState(); handleSync(); };
        newRoom.on(RoomEvent.LocalTrackPublished, resyncLocal);
        newRoom.on(RoomEvent.LocalTrackUnpublished, resyncLocal);

        newRoom.on(RoomEvent.Disconnected, () => {
            // Événement tardif d'une room déjà remplacée par un connectToRoom
            // plus récent : ne pas écraser son état avec le nôtre.
            if (room.value !== newRoom) return;

            stopSpeakingDetector();
            room.value = null;
            isConnected.value = false;
            isCallE2EE.value = false;
            allParticipants.value = [];
            mutedForMe.clear(); hiddenForMe.clear();
            audioTracks.value.clear();
            videoTracks.value.clear();
            gainNodes.forEach(g => g.disconnect());
            gainNodes.clear();
            noiseProcessor = null;
            useCallTranscription().onRoomLeft();

            if (!intentionalDisconnect) {
                // Expulsion (removeParticipant côté serveur) ou coupure réseau :
                // leaveRoom() ne passe pas par ici, il joue son propre son.
                SoundService.play('call_disconnect');
                useToast().show("Connexion au salon vocal perdue", "error");
            }
            intentionalDisconnect = false;
        });

        newRoom.on(RoomEvent.TrackSubscribed, (track, pub, participant) => {

            if (track.kind === Track.Kind.Audio)
            {
                const el = track.attach();
                // Routage via un GainNode Web Audio (cf. déclarations en tête de fichier) :
                // permet un volume par-participant jusqu'à 200%, ce qu'un <audio>
                // natif (max 100%) ne permet pas. Le gain porte aussi l'assourdissement
                // (deafen) — plus fiable que el.muted une fois l'élément capturé par
                // createMediaElementSource sur certains navigateurs.
                try {
                    const ctx = getAudioContext();
                    const source = ctx.createMediaElementSource(el);
                    const gain = ctx.createGain();
                    gain.gain.value = gainFor(participant.identity);
                    source.connect(gain);
                    gain.connect(ctx.destination);
                    gainNodes.set(participant.identity, gain);
                } catch (e) {
                    console.error('[LiveKit Audio] Impossible de router le flux via Web Audio:', e);
                    el.muted = isDeafened.value || mutedForMe.has(participant.identity);
                }
                audioTracks.value.set(participant.identity, track);
            }
            else
            {
                // Vidéo masquée pour moi : on se désabonne aussitôt (la tuile garde l'avatar).
                if (hiddenForMe.has(participant.identity) && 'setSubscribed' in pub) {
                    (pub as RemoteTrackPublication).setSubscribed(false);
                    return;
                }
                videoTracks.value.set(`${participant.identity}-${pub.source}`, track);
            }

            handleSync();

        });

        newRoom.on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
            track.detach();
            if (track.kind === Track.Kind.Audio) {
                audioTracks.value.delete(participant.identity);
                gainNodes.get(participant.identity)?.disconnect();
                gainNodes.delete(participant.identity);
            }
            else videoTracks.value.delete(`${participant.identity}-${pub.source}`);
            handleSync();
        });

        try {
            await newRoom.connect(reachableLiveKitUrl(url), token);

            // L'état réel doit correspondre à l'intention : sinon on coupe.
            // Aucune piste n'est encore publiée à ce stade (setMicrophoneEnabled
            // vient après), donc attendre ici ne risque pas de laisser partir du
            // média en clair pendant l'activation.
            if (e2eeOptions && !(await waitForE2EEActivation(newRoom, 5000))) {
                intentionalDisconnect = true;
                await newRoom.disconnect();
                throw new CallEncryptionError("Le chiffrement de bout en bout de l'appel n'a pas pu être activé.");
            }
            isCallE2EE.value = newRoom.isE2EEEnabled;

            room.value = newRoom;
            isConnected.value = true;

            // Transcription (CALL_TRANSCRIPTION_FEATURE.md) : jamais bloquante pour l'appel ; échec = pas de transcription.
            // Lancée dès le chiffrement confirmé, AVANT micro / réduction de bruit / périphérique / métadonnées : une de ces
            // étapes bloquée ou en échec empêchait toute initialisation (bouton absent, sans un mot). Le micro publié
            // ensuite est rattaché par l'écoute de LocalTrackPublished.
            useCallTranscription().onRoomConnected({
                room: newRoom, orgId: openedOrg.value?.id ?? '', threadId, spaceId, roomName: opts.roomName ?? '',
                encrypted: isCallE2EE.value && !!e2eeOptions, tokenTranscription: opts.transcription, canManage: opts.canManage,
                unencryptedReason: !e2eeOptions
                    ? 'salon sans clé de chiffrement, rejoint en clair'
                    : !isCallE2EE.value ? 'chiffrement LiveKit non actif pour le participant local' : undefined,
            }).catch((e) => console.error('[Transcription] initialisation :', e));
            startSpeakingDetector(newRoom);

            const prefs = getVoicePrefs();
            const micOptions: AudioCaptureOptions = {};
            if (prefs.micDeviceId) micOptions.deviceId = prefs.micDeviceId;
            isNoiseSuppressionEnabled.value = prefs.noiseSuppressionEnabled;
            await newRoom.localParticipant.setMicrophoneEnabled(true, micOptions);

            // Le processor doit être attaché après coup, pas via les options
            // ci-dessus : passé à la création, livekit-client (2.18.1) appelle
            // setProcessor avant d'avoir assigné l'audioContext à la piste
            // (ordre interne à create.ts), ce qui fait échouer tout
            // setMicrophoneEnabled avec "Audio context needs to be set [...]".
            if (prefs.noiseSuppressionEnabled) {
                const micTrack = newRoom.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack as LocalAudioTrack | undefined;
                if (micTrack) {
                    noiseProcessor = new RNNoiseProcessor();
                    await micTrack.setProcessor(noiseProcessor);
                }
            }

            // Périphérique de sortie audio choisi dans les réglages, appliqué dès la
            // connexion — échoue silencieusement si le device a disparu depuis
            // (débranché) : on reste alors sur le device par défaut du navigateur.
            if (prefs.speakerDeviceId) {
                try { await newRoom.switchActiveDevice('audiooutput', prefs.speakerDeviceId); } catch { /* device indisponible */ }
            }

            // Broadcast decrypted profile info to guests/others via LiveKit metadata
            const { user, member } = await import('@/assets/var');
            
            const pName = member.value?.user?.name || user.value?.name || '';
            const pAvatar = member.value?.user?.avatarUrl || user.value?.avatarUrl || '';
            
            if (pName || pAvatar) {
                await newRoom.localParticipant.setMetadata(JSON.stringify({
                    name: pName,
                    avatarUrl: pAvatar
                }));
            }

            syncLocalState();
            handleSync();
        } 
        catch (error) 
        {
            console.error("Erreur LiveKit:", error);
            if (error instanceof CallEncryptionError) throw error;
        }
    };

    const leaveRoom = async (threadId: string, spaceId: string, opts: { silent?: boolean } = {}) => {

        if (room.value)
        {
            useCallTranscription().onRoomLeft();

            if (!opts.silent) SoundService.play('call_disconnect');
            intentionalDisconnect = true;
            await room.value.disconnect();
            
            await broadcastUpdate(threadId, spaceId, []);

            stopSpeakingDetector();
            room.value = null;
            isConnected.value = false;
            isCallE2EE.value = false;
            allParticipants.value = [];
            mutedForMe.clear(); hiddenForMe.clear();
            audioTracks.value.clear();
            videoTracks.value.clear();
            gainNodes.forEach(g => g.disconnect());
            gainNodes.clear();
            noiseProcessor = null;

        }

    };

    return {
        room,
        isConnected,
        allParticipants,
        speakingIds,
        videoTracks,
        isCameraEnabled,
        isMicEnabled,
        isScreenShareEnabled,
        isDeafened,
        participantVolumes,
        getWSData,
        connectToRoom,
        isCallE2EE,
        leaveRoom,
        toggleCamera: async (en: boolean, captureOptions?: VideoCaptureOptions) => {
            if (!room.value) return;
            await room.value.localParticipant.setCameraEnabled(en, captureOptions);
            isCameraEnabled.value = en;
        },
        toggleMicrophone: async (en: boolean) => {
            if (!room.value) return;
            await room.value.localParticipant.setMicrophoneEnabled(en);
            isMicEnabled.value = en;
            SoundService.play(en ? 'unmute' : 'mute', 0);
        },
        toggleScreenShare: async (en: boolean, captureOptions?: ScreenShareCaptureOptions) => {
            if (!room.value) return;
            await room.value.localParticipant.setScreenShareEnabled(en, captureOptions);
            isScreenShareEnabled.value = en;
            if (!en) return;
            // App Linux : une capture qui ne livre aucune image est arrêtée plutôt que d'envoyer du noir.
            const track = room.value.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack?.mediaStreamTrack;
            void guardScreenShareFrames(track, async () => {
                const current = room.value?.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack?.mediaStreamTrack;
                if (!room.value || current !== track) return;
                await room.value.localParticipant.setScreenShareEnabled(false);
                isScreenShareEnabled.value = false;
            });
        },
        toggleDeafen: (en: boolean) => {
            isDeafened.value = en;
            gainNodes.forEach((gain, identity) => {
                gain.gain.value = gainFor(identity);
            });
        },

        isNoiseSuppressionEnabled,
        /** Active/désactive RNNoise sur la piste micro déjà publiée, sans republier ni couper l'appel. */
        toggleNoiseSuppression: async (en: boolean) => {
            saveVoicePrefs({ noiseSuppressionEnabled: en });
            isNoiseSuppressionEnabled.value = en;

            const audioTrack = room.value?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack as LocalAudioTrack | undefined;
            if (!audioTrack) return;

            if (en) {
                noiseProcessor = new RNNoiseProcessor();
                await audioTrack.setProcessor(noiseProcessor);
            } else if (audioTrack.getProcessor()) {
                await audioTrack.stopProcessor();
                noiseProcessor = null;
            }
        },

        /** Volume local (0-200%) appliqué au flux d'un participant distant — jamais envoyé au serveur. */
        setParticipantVolume: (identity: string, pct: number) => {
            const clamped = Math.min(200, Math.max(0, Math.round(pct)));
            participantVolumes.set(identity, clamped);
            persistVolumes();
            const gain = gainNodes.get(identity);
            if (gain) gain.gain.value = gainFor(identity);
        },

        mutedForMe,
        hiddenForMe,

        /** Coupe (ou rétablit) le son d'un participant pour moi seul. */
        setMutedForMe: (identity: string, on: boolean) => {
            if (on) mutedForMe.add(identity); else mutedForMe.delete(identity);
            const gain = gainNodes.get(identity);
            if (gain) gain.gain.value = gainFor(identity);
        },

        /** Masque (ou réaffiche) la vidéo d'un participant pour moi seul : abonnement à ses pistes vidéo coupé. */
        setHiddenForMe: (identity: string, on: boolean) => {
            if (on) hiddenForMe.add(identity); else hiddenForMe.delete(identity);
            const p = room.value?.remoteParticipants.get(identity);
            if (!p) return;
            p.trackPublications.forEach((pub) => {
                if (pub.kind === Track.Kind.Video) (pub as RemoteTrackPublication).setSubscribed(!on);
            });
        },

        /** Change le périphérique micro/caméra/enceinte actif sans republier (API native LiveKit). */
        switchDevice: async (kind: MediaDeviceKind, deviceId: string) => {
            if (!room.value) return;
            await room.value.switchActiveDevice(kind, deviceId);
        },

        /** Applique une nouvelle résolution/framerate à une track vidéo locale déjà publiée, sans republier. */
        applyVideoQuality: async (source: Track.Source.Camera | Track.Source.ScreenShare, options: VideoCaptureOptions) => {
            if (!room.value) return;
            const pub = room.value.localParticipant.getTrackPublication(source);
            await pub?.videoTrack?.restartTrack(options);
        },

        /** Force la coupure/réactivation du micro d'un autre participant (nécessite VOICE_MUTE_OTHERS). */
        muteParticipant: async (threadId: string, identity: string, muted: boolean) => {
            return sfetch(`/api/livekit/rooms/${threadId}/participants/${identity}/mute`, {
                method: 'POST',
                body: JSON.stringify({ muted }),
            });
        },

        /** Expulse un participant du salon vocal (nécessite VOICE_DISCONNECT). */
        disconnectParticipant: async (threadId: string, identity: string) => {
            return sfetch(`/api/livekit/rooms/${threadId}/participants/${identity}`, {
                method: 'DELETE',
            });
        }
    };

}

export default useLiveKit;