/**
 * État et orchestration de la transcription d'un appel de salon (CALL_TRANSCRIPTION_FEATURE.md).
 *
 * Chacun transcrit SA voix, sur son appareil, seulement après avoir accepté pour CET appel (G1, G3). L'état fait foi côté
 * API (jeton LiveKit, socket `voc:transcription`) ; ce module n'en garde qu'un miroir pour l'écran. Les phrases voyagent
 * chiffrées sous TrK par le canal de données `synco-transcript` (affichage direct) et par l'API (segments temporaires,
 * relus par l'appareil finaliseur à la fin de l'appel).
 */
import { computed, ref, shallowRef } from 'vue';
import { RoomEvent, Track, type Room } from 'livekit-client';
import { openedOrg, user } from '@/assets/var';
import { useToast } from './useToast';
import useWSocket from './useWSocket';
import { getTranscriptionLang, saveVoicePrefs } from '@/assets/utils/voicePrefs';
import { getThreadKey } from '@/assets/utils/fileKeys';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import {
    callTranscriptApi as api, parseTokenTranscription,
    type TranscriptDetail, type TranscriptListItem, type TranscriptState, type TranscriptStatus,
} from '@/services/callTranscript/api';
import { ConsentGate } from '@/services/callTranscript/consent';
import { announcePresence } from '@/services/callTranscript/presence';
import { TRANSCRIPT_TOPIC, openChannelMessage, sealChannelMessage } from '@/services/callTranscript/channel';
import type { TranscriptContext } from '@/services/callTranscript/crypto';
import { VoicePipeline } from '@/services/callTranscript/pipeline';
import { SegmentUploader } from '@/services/callTranscript/uploader';
import { createSpeechEngine, resolveSttTargetFor, useSttPrefs } from '@/services/transcription/engineFactory';
import { engineErrorMessage, type EngineLocation, type SpeechEngine } from '@/services/transcription/speechEngine';
import { SttEngineError } from '@/services/transcription/remoteEngines';
import { STT_PROVIDERS, type SttTarget } from '@/services/transcription/sttProviders';
import { startMicSource, type MicSource } from '@/services/callTranscript/micSource';
import { createTranscriptKeyring, type TranscriptKeyring } from '@/services/callTranscript/keys';
import { finalizeTranscript } from '@/services/callTranscript/finalizer';
import { createSpaceFiles } from '@/services/callTranscript/spaceFiles';
import type { ConsentState, LocalUtterance, TranscriptLine, TranscriptParticipantState } from '@/services/callTranscript/types';

export type EngineStatus = 'idle' | 'downloading' | 'testing' | 'running' | 'unable' | 'error';
export type FinalizeStatus = 'idle' | 'running' | 'done' | 'error';

const MAX_LINES = 2000;
const HISTORY_PAGES = 8; // 4 000 segments au plus relus pour un arrivant

// --- État partagé (un seul appel à la fois) ----------------------------------------------------------------------------
const room = shallowRef<Room | null>(null);
const orgId = ref('');
const threadId = ref('');
const spaceId = ref('');
const roomName = ref('');
const callEncrypted = ref(false);

const transcript = ref<TranscriptState | null>(null);
const myConsent = ref<ConsentState>('pending');
const participants = ref<Record<string, TranscriptParticipantState>>({});
const lines = ref<TranscriptLine[]>([]);
const drafts = ref<Record<string, TranscriptLine>>({});
const policyAllowed = ref(false);
const panelOpen = ref(false);
const busy = ref(false);

const engineStatus = ref<EngineStatus>('idle');
const engineProgress = ref<number | null>(null);
const engineLabel = ref('');
/** Où part ma voix avec le moteur retenu, et lequel (carte d'accord, carte « Ma voix »). */
const engineTarget = ref<SttTarget | null>(null);
const engineLocation = computed<EngineLocation | null>(() => engineTarget.value?.location ?? null);
/** Message lisible de la dernière erreur d'un moteur distant (quota, refus, serveur injoignable). */
const engineError = ref<string | null>(null);
const draftsOn = ref(true);
/** Mode développeur : moteur réellement retenu (fournisseur, modèle chargé, appareil, vitesse mesurée). */
export interface EngineDebug {
    provider: string;
    /** Modèle demandé (`auto` compris) et modèle effectivement chargé. */
    requested: string;
    model: string;
    device?: string;
    dtype?: string;
    revision?: string;
    /** Secondes de calcul par seconde d'audio : au test de capacité, puis au dernier calcul. */
    rtf: number | null;
    lastRtf: { value: number; kind: 'draft' | 'final' } | null;
}
const engineDebug = ref<EngineDebug | null>(null);
const finalizeStatus = ref<FinalizeStatus>('idle');
const finalizedFolderId = ref<string | null>(null);
const previous = ref<TranscriptListItem[]>([]);
const previousLoading = ref(false);

const gate = new ConsentGate();
let keyring: TranscriptKeyring | null = null;
let engine: SpeechEngine | null = null;
let pipeline: VoicePipeline | null = null;
let uploader: SegmentUploader | null = null;
let mic: MicSource | null = null;
let micTrack: MediaStreamTrack | null = null;
let engineRun = 0;
let socketHandler: ((e: unknown) => void) | null = null;
let rotationHandler: ((e: unknown) => void) | null = null;
let boundRoom: Room | null = null;
/** Transcriptions où la présence de cet appareil est déjà inscrite (I2). */
const announced = new Set<string>();
let onLocalTrack: (() => void) | null = null;
let finalizing = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const me = () => user.value?.id ?? '';
const nameOf = (userId: string): string => openedOrg.value?.members?.find(m => String(m.userId) === userId)?.user?.name ?? 'Un membre';
const ctxOf = (): TranscriptContext | null => (transcript.value ? { orgId: orgId.value, threadId: threadId.value, transcriptId: transcript.value.transcriptId } : null);

const isActive = computed(() => transcript.value?.status === 'active');
/** Active mais en pause : personne ne capte, la reprise continue la même transcription. */
const isPaused = computed(() => isActive.value && !!transcript.value?.paused);
/** La capture tourne seulement sur une transcription active et pas en pause. */
const capturing = () => transcript.value?.status === 'active' && !transcript.value.paused;
// Une seule transcription active par salon (l'API libère le salon dès l'arrêt) : on peut en relancer une dès que la
// précédente est enregistrée (`done`) ou perdue — pas pendant sa finalisation, que CET appareil peut être en train d'écrire.
const canStart = computed(() => {
    const s = transcript.value?.status;
    return policyAllowed.value && callEncrypted.value && (!s || s === 'done' || s === 'lost');
});
/** Le panneau de transcription a quelque chose à montrer : une transcription, l'historique, ou de quoi en démarrer une. */
const panelAvailable = computed(() => !!transcript.value || previous.value.length > 0 || canStart.value);
const canStop = computed(() => {
    const t = transcript.value;
    return !!t && t.status === 'active' && (t.startedBy === me() || canManageRoom.value);
});
const canManageRoom = ref(false);

function setParticipant(userId: string, patch: Partial<TranscriptParticipantState>) {
    const cur = participants.value[userId] ?? { userId, consent: 'pending' as ConsentState, deviceUnable: false };
    participants.value = { ...participants.value, [userId]: { ...cur, ...patch } };
}

// --- Lignes affichées ---------------------------------------------------------------------------------------------------
function upsertLine(l: TranscriptLine) {
    if (l.gap) return;
    if (!l.final) { drafts.value = { ...drafts.value, [l.speakerUserId]: l }; return; }
    const d = drafts.value[l.speakerUserId];
    if (d && d.seq <= l.seq) { const { [l.speakerUserId]: _gone, ...rest } = drafts.value; drafts.value = rest; }
    const i = lines.value.findIndex(x => x.key === l.key);
    const next = i >= 0 ? lines.value.map((x, k) => (k === i ? l : x)) : [...lines.value, l];
    next.sort((a, b) => a.startMs - b.startMs || a.seq - b.seq);
    lines.value = next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
}

const lineOf = (speakerUserId: string, seq: number, kind: 'draft' | 'final', p: { text: string; lang: string; startMs: number; endMs: number; gap?: boolean }): TranscriptLine =>
    ({ key: `${speakerUserId}:${seq}`, speakerUserId, seq, text: p.text, lang: p.lang, startMs: p.startMs, endMs: p.endMs, final: kind === 'final', gap: p.gap });

// --- Réception (canal de données) ---------------------------------------------------------------------------------------
function bindChannel(r: Room) {
    r.registerTextStreamHandler(TRANSCRIPT_TOPIC, async (reader, info) => {
        const c = ctxOf();
        const k = keyring;
        if (!c || !k || info.identity === me()) return;
        let text: string;
        try { text = await reader.readAll(); } catch { return; }
        // Seul l'orateur lui-même peut parler en son nom : l'identité LiveKit de l'émetteur doit être celle de l'AAD.
        const opened = await openChannelMessage(c, info.identity, text, v => k.keyFor(v));
        if (!opened) return;
        upsertLine(lineOf(opened.meta.speakerUserId, opened.meta.seq, opened.meta.kind, opened.payload));
    });
}

async function loadHistory() {
    const c = ctxOf();
    const k = keyring;
    if (!c || !k) return;
    let after: number | undefined;
    for (let page = 0; page < HISTORY_PAGES; page++) {
        const res = await api.segments(c.orgId, c.threadId, c.transcriptId, after);
        if (!res.ok) return;
        for (const s of res.value.segments) {
            const opened = await openChannelMessage(c, s.speakerUserId,
                JSON.stringify({ k: 'f', s: s.seq, sp: s.speakerUserId, kv: s.keyVersion, c: s.ciphertext }), v => k.keyFor(v));
            if (opened) upsertLine(lineOf(s.speakerUserId, s.seq, 'final', opened.payload));
        }
        if (res.value.next === null) return;
        after = res.value.next;
    }
}

async function refreshDetail(): Promise<TranscriptDetail | null> {
    const t = transcript.value;
    if (!t) return null;
    const res = await api.state(orgId.value, threadId.value, t.transcriptId);
    if (!res.ok) return null;
    const d = res.value;
    transcript.value = { transcriptId: d.transcriptId, status: d.status, startedBy: d.startedBy, startedAtMs: d.startedAtMs, endedAtMs: d.endedAtMs, endedBy: d.endedBy, folderId: d.folderId, paused: d.paused };
    for (const p of d.participants) setParticipant(p.userId, { consent: p.consent, deviceUnable: p.deviceUnable });
    const mine = d.participants.find(p => p.userId === me());
    if (mine) showServerConsent(mine.consent);
    return d;
}

/** Le serveur ne fait que fermer la porte (retrait, refus) ; « accepté » n'est crédité que si CET appareil l'a donné. */
function showServerConsent(server: ConsentState) {
    gate.applyServer(server);
    myConsent.value = gate.isOpen() ? 'accepted' : server === 'refused' ? 'refused' : 'pending';
}

// --- Moteur local --------------------------------------------------------------------------------------------------------
function currentMicTrack(): MediaStreamTrack | null {
    const pub = room.value?.localParticipant.getTrackPublication(Track.Source.Microphone);
    return pub?.audioTrack?.mediaStreamTrack ?? null;
}

async function attachMic() {
    if (!pipeline || engineStatus.value !== 'running' || !capturing()) return;
    const track = currentMicTrack();
    if (!track || track === micTrack) return;
    await mic?.stop().catch(() => {});
    mic = null;
    micTrack = track;
    try { mic = await startMicSource(track, pipeline); } catch (e) { console.error('[Transcription] VAD indisponible :', e); engineStatus.value = 'error'; }
}

// Plus haut numéro de phrase émis par CET appareil dans la transcription en cours : un moteur relancé (pause puis
// reprise) repart après lui — l'API refuse un numéro déjà pris (unicité transcription × personne × numéro).
let mySeqHigh = -1;
function nextSeqForMe(): number {
    const id = me();
    const seen = lines.value.reduce((m, l) => (l.speakerUserId === id ? Math.max(m, l.seq) : m), -1);
    return Math.max(mySeqHigh, seen) + 1;
}

async function onUtterance(u: LocalUtterance) {
    const c = ctxOf();
    const k = keyring;
    const r = room.value;
    if (!c || !k || !gate.isOpen()) return;
    mySeqHigh = Math.max(mySeqHigh, u.seq);
    upsertLine(lineOf(me(), u.seq, u.kind, u));
    try {
        const { key, version } = await k.current();
        const wire = await sealChannelMessage(key, version, c, me(), u.kind, u.seq, { v: 1, text: u.text, lang: u.lang, startMs: u.startMs, endMs: u.endMs });
        await r?.localParticipant.sendText(wire, { topic: TRANSCRIPT_TOPIC });
    } catch { /* un message de direct perdu : la phrase définitive passe aussi par l'API */ }
    if (u.kind === 'final') void uploader?.submit({ ...u, engine: engineLabel.value || undefined });
}

/** Moteur que j'utiliserais pour cet appel (config de l'org, mon choix, politique cloud), pour l'annoncer avant l'accord. */
async function refreshEngineTarget(): Promise<SttTarget | null> {
    if (!orgId.value) return (engineTarget.value = null);
    const target = await resolveSttTargetFor(orgId.value, 'calls', useSttPrefs(orgId.value).prefs.value);
    engineTarget.value = target;
    return target;
}

/** Erreurs consécutives d'un moteur distant avant d'arrêter de lui envoyer ma voix. */
const REMOTE_FAILURES_BEFORE_STOP = 3;

async function startEngine() {
    const t = transcript.value;
    const c = ctxOf();
    if (!t || !c || !keyring || engine || !gate.isOpen() || !capturing()) return;
    const run = ++engineRun;
    const lang = getTranscriptionLang();
    engineError.value = null;
    const target = await refreshEngineTarget();
    if (run !== engineRun || engine) return;
    if (!target) {
        engineError.value = "Aucun moteur de transcription n'est permis pour les appels dans votre organisation.";
        engineStatus.value = 'error';
        return;
    }
    engine = createSpeechEngine({
        orgId: c.orgId, userId: me(), target,
        scope: { usage: 'calls', threadId: c.threadId, transcriptId: c.transcriptId },
        hooks: { onProgress: (p) => { engineProgress.value = p; engineStatus.value = p === null ? 'testing' : 'downloading'; } },
    });
    engineStatus.value = target.location === 'device' ? 'downloading' : 'testing';
    try {
        const cap = await engine.capability(lang);
        // L'accord a pu être retiré, ou l'appel terminé, pendant le téléchargement.
        // (Une pause pendant le chargement ne l'interrompt pas : le micro ne sera branché qu'à la reprise.)
        if (run !== engineRun || !gate.isOpen()) { stopEngine(); return; }
        engineLabel.value = cap.label;
        const plan = 'plan' in cap ? (cap as { plan?: { device: string; model: string; dtype: string | Record<string, string>; revision: string } }).plan : undefined;
        engineDebug.value = {
            provider: target.provider,
            requested: target.model,
            model: plan?.model ?? target.model,
            device: plan?.device,
            dtype: plan ? (typeof plan.dtype === 'string' ? plan.dtype : Object.entries(plan.dtype).map(([k, v]) => `${k}:${v}`).join(' ')) : undefined,
            revision: plan?.revision.slice(0, 7),
            rtf: target.location === 'device' ? cap.rtf : null,
            lastRtf: null,
        };
        if (cap.verdict === 'unable') {
            engineStatus.value = 'unable';
            setParticipant(me(), { deviceUnable: true });
            void api.consent(c.orgId, c.threadId, c.transcriptId, { deviceUnable: true });
            stopEngine(false);
            return;
        }
        draftsOn.value = cap.verdict === 'drafts';
        const eng = engine;
        let failures = 0;
        // Un moteur distant qui échoue : l'erreur est montrée ; après plusieurs échecs de suite, ma voix n'est plus envoyée.
        const transcribe = async (audio: Float32Array, l: string) => {
            try {
                const text = await eng.transcribe(audio, l);
                failures = 0;
                if (engineError.value) engineError.value = null;
                return text;
            } catch (e) {
                if (eng.location !== 'device' && run === engineRun) {
                    failures++;
                    engineError.value = engineErrorMessage(e instanceof SttEngineError ? e.code : 'stt_unreachable');
                    const fatal = e instanceof SttEngineError && (e.code === 'consent_required' || e.code === 'stt_not_allowed');
                    if (fatal || failures >= REMOTE_FAILURES_BEFORE_STOP) { stopEngine(false); engineStatus.value = 'error'; }
                }
                throw e;
            }
        };
        pipeline = new VoicePipeline({
            gate, lang, epochMs: t.startedAtMs, draftsEnabled: draftsOn.value, firstSeq: nextSeqForMe(),
            transcribe,
            emit: (u) => { void onUtterance(u); },
            onDraftsDisabled: () => { draftsOn.value = false; },
            onRealtimeFactor: (rtf, kind) => { if (engineDebug.value && run === engineRun) engineDebug.value.lastRtf = { value: rtf, kind }; },
            onTiming: (t) => console.debug(
                `[Transcription] phrase : ${Math.round(t.endToTextMs)} ms après la fin de la parole (attente ${Math.round(t.waitMs)} ms, calcul ${Math.round(t.computeMs)} ms, ${(t.audioMs / 1000).toFixed(1)} s d'audio)`,
            ),
        });
        uploader = new SegmentUploader({
            ctx: c, speakerUserId: me(), keys: keyring,
            post: async (seg) => {
                const r = await api.postSegment(c.orgId, c.threadId, c.transcriptId, seg);
                return r.ok ? { ok: true } : { ok: false, status: r.status, code: r.code };
            },
            onConsentRefused: () => { myConsent.value = 'pending'; gate.close('pending'); },
        });
        engineStatus.value = 'running';
        await attachMic();
    } catch (e) {
        console.error('[Transcription] moteur indisponible :', e instanceof Error ? e.message : e);
        if (e instanceof SttEngineError) engineError.value = engineErrorMessage(e.code);
        engineStatus.value = 'error';
        stopEngine(false);
    }
}

/** Le membre change de moteur ou de modèle : le moteur en cours est relancé avec le nouveau choix. */
async function setEngineChoice(provider: SttTarget['provider'], model?: string) {
    if (!orgId.value) return;
    const prefs = useSttPrefs(orgId.value);
    prefs.setProvider(provider);
    if (model) prefs.setModel(provider, model);
    const running = !!engine;
    stopEngine(running ? false : true);
    await refreshEngineTarget();
    if (running && capturing() && gate.isOpen()) void startEngine();
}

function stopEngine(resetStatus = true) {
    engineRun++;
    pipeline?.stop();
    uploader?.stop();
    void mic?.stop();
    engine?.dispose();
    pipeline = null; uploader = null; mic = null; micTrack = null; engine = null;
    engineProgress.value = null;
    if (resetStatus) engineStatus.value = 'idle';
}

// --- Adoption d'une transcription (jeton, socket, démarrage) --------------------------------------------------------------
/**
 * I2 : l'API n'inscrit un participant que sur présence confirmée par LiveKit, accord ou non (le dossier revient à tous
 * les présents, G10). Sans inscription, `GET /:id` et les segments sont refusés : à faire avant toute lecture d'état.
 */
async function ensurePresence(id: string): Promise<void> {
    if (announced.has(id) || !boundRoom) return;
    const ok = await announcePresence(() => api.presence(orgId.value, threadId.value, id, true), {
        stillWanted: () => !!boundRoom,
    });
    if (ok) announced.add(id);
}

async function adopt(state: TranscriptState, consent: ConsentState) {
    if (transcript.value?.transcriptId === state.transcriptId) { transcript.value = state; return; }
    stopEngine();
    mySeqHigh = -1;
    transcript.value = state;
    lines.value = [];
    drafts.value = {};
    participants.value = {};
    finalizeStatus.value = 'idle';
    finalizedFolderId.value = null;
    gate.reset(state.transcriptId); // rouvre seulement un accord déjà donné ici pour cet appel
    showServerConsent(consent);
    void refreshEngineTarget(); // la carte d'accord annonce le moteur (et l'endroit) avant toute réponse
    keyring = createTranscriptKeyring(threadId.value, state.transcriptId, me());
    if (state.status === 'active') {
        panelOpen.value = true;
        await ensurePresence(state.transcriptId);
    }
    await refreshDetail();
    await loadHistory();
    if (capturing() && gate.isOpen()) void startEngine();
    if (transcript.value?.status === 'finalizing') void maybeFinalize();
}

async function maybeFinalize() {
    if (finalizing || !transcript.value || transcript.value.status !== 'finalizing') return;
    const d = await refreshDetail();
    if (!d || d.status !== 'finalizing') return;
    const leaseFree = !d.finalizerUserId || (d.finalizerLeaseUntilMs ?? 0) < Date.now();
    if (d.finalizerUserId !== me() && !leaseFree) return;
    if (!d.participants.some(p => p.userId === me())) return;
    await runFinalization();
}

async function runFinalization() {
    const t = transcript.value;
    if (finalizing || !t || !keyring) return;
    finalizing = true;
    finalizeStatus.value = 'running';
    try {
        const out = await finalizeTranscript({
            api, keys: keyring,
            files: createSpaceFiles({ spaceId: spaceId.value, orgId: orgId.value, threadId: threadId.value }),
            ctx: { orgId: orgId.value, threadId: threadId.value, transcriptId: t.transcriptId, roomName: roomName.value, spaceName: '', selfId: me() },
            nameOf,
        });
        if (out.kind === 'done') {
            finalizeStatus.value = 'done';
            finalizedFolderId.value = out.folderId;
            // La fin est annoncée par la pop-up de récapitulatif (CallTranscriptDoneModal.vue), pour tout le monde.
            if (transcript.value) transcript.value = { ...transcript.value, status: 'done', folderId: out.folderId };
        } else if (out.kind === 'not_finalizer') {
            finalizeStatus.value = 'idle';
            // Un autre appareil écrit le dossier ; s'il disparaît, son bail expire et on reprend.
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => { void maybeFinalize(); }, 5 * 60_000 + 10_000);
        } else {
            finalizeStatus.value = 'error';
        }
    } catch (e) {
        console.error('[Transcription] finalisation :', e);
        finalizeStatus.value = 'error';
    } finally {
        finalizing = false;
    }
}

// --- Socket `voc:transcription` ------------------------------------------------------------------------------------------
interface WireEvent { type?: string; threadId?: string; transcriptId?: string; status?: TranscriptStatus; userId?: string; consent?: ConsentState; deviceUnable?: boolean; folderId?: string | null; paused?: boolean }

async function onSocketEvent(raw: unknown) {
    const e = raw as WireEvent;
    if (!e || e.threadId !== threadId.value || typeof e.transcriptId !== 'string') return;
    const t = transcript.value;
    if (e.type === 'started' && t?.transcriptId !== e.transcriptId) {
        await ensurePresence(e.transcriptId);
        const res = await api.state(orgId.value, threadId.value, e.transcriptId);
        if (res.ok) await adopt(res.value, res.value.participants.find(p => p.userId === me())?.consent ?? 'pending');
        return;
    }
    if (!t || t.transcriptId !== e.transcriptId) return;
    if (e.type === 'consent' && e.userId) {
        setParticipant(e.userId, { consent: e.consent ?? 'pending', deviceUnable: e.deviceUnable === true });
    } else if ((e.type === 'paused' || e.type === 'resumed') && t.status === 'active') {
        setPausedLocally(e.type === 'paused');
    } else if (e.type === 'stopped' || e.type === 'finalizing') {
        stopEngine();
        await refreshDetail();
        if (transcript.value && transcript.value.status === 'active') transcript.value = { ...transcript.value, status: 'finalizing' };
        void maybeFinalize();
    } else if (e.type === 'done') {
        transcript.value = { ...t, status: 'done', folderId: e.folderId ?? t.folderId };
        if (finalizeStatus.value !== 'done') { finalizeStatus.value = 'done'; finalizedFolderId.value = e.folderId ?? null; }
        void loadPrevious();
    }
}

// --- Connexion à l'appel ---------------------------------------------------------------------------------------------------
export interface RoomBinding {
    room: Room;
    orgId: string;
    threadId: string;
    spaceId: string;
    roomName: string;
    /** `isCallE2EE` : la transcription n'est offerte que dans un salon chiffré. */
    encrypted: boolean;
    /** `transcription` de la réponse de `POST /api/livekit/token`. */
    tokenTranscription?: unknown;
    canManage?: boolean;
    /** Pourquoi `encrypted` est faux (journal de diagnostic seulement). */
    unencryptedReason?: string;
}

// Diagnostic : le bouton « Transcrire l'appel » est simplement masqué quand une condition manque ; ce journal dit laquelle.
const whyUnavailable = (reason: string, detail?: unknown) =>
    console.info(`[Transcription] indisponible dans ce salon : ${reason}`, ...(detail === undefined ? [] : [detail]));

async function onRoomConnected(b: RoomBinding) {
    console.info('[Transcription] vérification de la disponibilité…', { org: b.orgId || null, thread: b.threadId, encrypted: b.encrypted });
    onRoomLeft(false);
    // Invité (sans organisation ni clé de salon) : jamais de transcription.
    if (!b.orgId) { whyUnavailable("pas d'organisation (invité)"); return; }
    if (!b.encrypted) { whyUnavailable(`appel non chiffré de bout en bout (${b.unencryptedReason ?? 'raison inconnue'})`); return; }
    room.value = b.room; boundRoom = b.room;
    orgId.value = b.orgId; threadId.value = b.threadId; spaceId.value = b.spaceId; roomName.value = b.roomName;
    callEncrypted.value = b.encrypted;
    canManageRoom.value = !!b.canManage;
    bindChannel(b.room);
    onLocalTrack = () => { void attachMic(); };
    b.room.on(RoomEvent.LocalTrackPublished, onLocalTrack);
    try {
        const socket = (await useWSocket()).value;
        socketHandler = (e) => { void onSocketEvent(e); };
        socket?.on('voc:transcription', socketHandler);
        // Rotation de la clé du salon : plus aucun envoi (canal direct compris) sous l'ancienne TrK, la clé est renouvelée avant.
        rotationHandler = (e) => {
            if ((e as { threadId?: string } | null)?.threadId === threadId.value) void keyring?.noteRotation().catch(() => {});
        };
        socket?.on('thread:key-rotated', rotationHandler);
        socket?.on('keys-distributed', rotationHandler);
    } catch { /* sans socket, l'état vient du jeton et des relectures */ }
    try {
        const features = await fetchMyFeatures(runtimeDeps().api, b.orgId);
        const f = features.find(x => x.feature === 'call_transcription');
        policyAllowed.value = !!f?.allowed;
        if (!f) whyUnavailable("l'API ne renvoie pas la politique call_transcription (API pas à jour ?)", features.map(x => x.feature));
        else if (!f.allowed) whyUnavailable("la politique de l'organisation ne vous autorise pas (Paramètres > Sécurité IA)");
    } catch (e) {
        policyAllowed.value = false;
        whyUnavailable('lecture de la politique call_transcription en échec (GET …/ai/feature-policies/me)', e);
    }
    void loadPrevious();
    const tok = parseTokenTranscription(b.tokenTranscription);
    if (tok) await adopt(tok, tok.consent);
    if (policyAllowed.value && !canStart.value && transcript.value) {
        console.info(`[Transcription] bouton masqué : une transcription existe déjà dans ce salon (statut ${transcript.value.status}).`);
    } else if (policyAllowed.value) {
        console.info('[Transcription] disponible : bouton « Transcrire l\'appel » affiché.');
    }
}

function onRoomLeft(signal = true) {
    // Appelée par le départ volontaire ET par l'événement de déconnexion : la seconde ne fait rien.
    if (signal && !boundRoom) return;
    const had = transcript.value;
    const c = { org: orgId.value, thread: threadId.value };
    const wasActive = had?.status === 'active';
    stopEngine();
    if (boundRoom) {
        try { boundRoom.unregisterTextStreamHandler(TRANSCRIPT_TOPIC); } catch { /* déjà retiré */ }
        if (onLocalTrack) boundRoom.off(RoomEvent.LocalTrackPublished, onLocalTrack);
    }
    useWSocket().then(s => {
        if (socketHandler) s.value?.off('voc:transcription', socketHandler);
        if (rotationHandler) { s.value?.off('thread:key-rotated', rotationHandler); s.value?.off('keys-distributed', rotationHandler); }
        socketHandler = null; rotationHandler = null;
    }).catch(() => {});
    boundRoom = null; onLocalTrack = null; room.value = null; announced.clear();
    // Départ pendant une transcription : l'API le note ; si c'est le dernier, elle passe en finalisation et CET appareil
    // (qui a les clés) peut écrire le dossier tout de suite.
    if (signal && had && wasActive) {
        void api.presence(c.org, c.thread, had.transcriptId, false).then(async (r) => {
            if (r.ok) { await refreshDetail(); void maybeFinalize(); }
        });
    } else if (!finalizing) {
        transcript.value = null; lines.value = []; drafts.value = {}; participants.value = {};
    }
    if (!signal) { callEncrypted.value = false; policyAllowed.value = false; panelOpen.value = false; }
    myConsent.value = 'pending';
    gate.reset(null);
}

// --- Actions de l'utilisateur ----------------------------------------------------------------------------------------------
async function start() {
    if (!canStart.value || busy.value) return;
    busy.value = true;
    try {
        const { version } = await getThreadKey(threadId.value);
        const res = await api.start(orgId.value, threadId.value, version);
        if (!res.ok) {
            const msg: Record<string, string> = {
                transcription_active: 'Une transcription est déjà en cours dans ce salon.',
                feature_not_allowed: "Votre organisation n'autorise pas la transcription des appels.",
                key_rotation_required: 'La clé du salon est en cours de renouvellement : réessayez dans un instant.',
                key_rotated: 'La clé du salon vient d\'être renouvelée : réessayez.',
                thread_not_encrypted: 'Ce salon n\'est pas chiffré : il ne peut pas être transcrit.',
            };
            useToast().show(msg[res.code] ?? "Impossible de démarrer la transcription", 'error');
            return;
        }
        await adopt(res.value, 'pending');
    } finally { busy.value = false; }
}

async function stop() {
    const t = transcript.value;
    if (!t || !canStop.value || busy.value) return;
    busy.value = true;
    try {
        const res = await api.stop(orgId.value, threadId.value, t.transcriptId);
        if (!res.ok) { useToast().show("Impossible d'arrêter la transcription", 'error'); return; }
        stopEngine();
        transcript.value = res.value;
        void maybeFinalize();
    } finally { busy.value = false; }
}

/** Coupe la capture de cet appareil (pause) ou la relance si mon accord tient (reprise). */
function setPausedLocally(paused: boolean) {
    const t = transcript.value;
    if (!t || t.status !== 'active' || t.paused === paused) return;
    transcript.value = { ...t, paused };
    // Le modèle reste chargé pendant la pause (le recharger coûte plusieurs secondes à la reprise, bien plus sur un
    // appareil lent) : seul le micro est débranché, la phrase en cours est jetée.
    if (paused) { void mic?.stop(); mic = null; micTrack = null; }
    else if (engine) void attachMic();
    else if (gate.isOpen()) void startEngine();
}

/** Pause ou reprise de la transcription pour tout l'appel (auteur du démarrage ou gestionnaire du salon). */
async function setPaused(paused: boolean) {
    const t = transcript.value;
    if (!t || !canStop.value || busy.value || t.paused === paused) return;
    busy.value = true;
    try {
        const res = paused ? await api.pause(orgId.value, threadId.value, t.transcriptId) : await api.resume(orgId.value, threadId.value, t.transcriptId);
        // Déjà dans l'état demandé (quelqu'un d'autre a cliqué en même temps) : on s'aligne.
        if (!res.ok && res.code !== (paused ? 'transcription_paused' : 'transcription_not_paused')) {
            useToast().show(paused ? 'Impossible de mettre la transcription en pause' : 'Impossible de reprendre la transcription', 'error');
            return;
        }
        setPausedLocally(paused);
    } finally { busy.value = false; }
}
const pause = () => setPaused(true);
const resume = () => setPaused(false);

/** Accord ou refus de transcrire SA voix, pour cet appel. L'accord ouvre la porte de l'appareil APRÈS l'enregistrement. */
async function answer(accepted: boolean) {
    const t = transcript.value;
    if (!t || t.status !== 'active') return;
    if (!accepted) {
        // Le retrait est immédiat sur l'appareil, avant même la réponse du serveur.
        myConsent.value = 'refused'; gate.close('refused'); stopEngine();
        setParticipant(me(), { consent: 'refused', deviceUnable: false });
        await api.consent(orgId.value, threadId.value, t.transcriptId, { accepted: false });
        return;
    }
    const res = await api.consent(orgId.value, threadId.value, t.transcriptId, { accepted: true });
    if (!res.ok) { useToast().show("Impossible d'enregistrer votre accord", 'error'); return; }
    myConsent.value = 'accepted'; gate.accept();
    setParticipant(me(), { consent: 'accepted', deviceUnable: false });
    void startEngine();
}

/** Langue de ma voix, partagée par la carte d'accord et la carte « Ma voix » du panneau. */
const voiceLang = ref(getTranscriptionLang());
/** Langue de ma voix : enregistrée pour les prochains appels et appliquée tout de suite (le modèle est multilingue). */
function setLanguage(code: string) {
    voiceLang.value = code;
    saveVoicePrefs({ transcriptionLang: code });
    pipeline?.setLang(code);
}

async function loadPrevious() {
    if (!orgId.value || !threadId.value) return;
    previousLoading.value = true;
    try {
        const res = await api.list(orgId.value, threadId.value);
        if (res.ok) previous.value = res.value.items.filter(i => i.status === 'done' || i.status === 'lost');
    } finally { previousLoading.value = false; }
}


export function useCallTranscription() {
    return {
        transcript, myConsent, participants, lines, drafts, policyAllowed, panelOpen, busy, previous, previousLoading,
        engineStatus, engineProgress, engineLabel, engineDebug, engineTarget, engineLocation, engineError, draftsOn, finalizeStatus, finalizedFolderId, callEncrypted,
        isActive, isPaused, canStart, canStop, panelAvailable, nameOf,
        orgId, threadId, spaceId,
        voiceLang, onRoomConnected, onRoomLeft, start, stop, pause, resume, answer, loadPrevious, setLanguage,
        setEngineChoice, refreshEngineTarget, providerName: (id: SttTarget['provider']) => STT_PROVIDERS[id].name,
        retryFinalize: () => { void maybeFinalize(); },
        togglePanel: () => { panelOpen.value = !panelOpen.value; },
    };
}
