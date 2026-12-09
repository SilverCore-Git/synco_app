import { shallowRef } from 'vue';
import { Track, type Room, type Participant } from 'livekit-client';

/**
 * Détection « en train de parler » côté client.
 *
 * `Participant.isSpeaking` / ActiveSpeakersChanged sont calculés par le SFU et
 * renvoyés par paquets (~500 ms, lissés) : le voyant vert avait jusqu'à une
 * seconde de retard, y compris pour soi. Ici on mesure directement le signal :
 *   - soi : la piste micro locale (après RNNoise si actif, cf. getter
 *     LocalAudioTrack.mediaStreamTrack) → instantané ;
 *   - les autres : leur piste audio déjà reçue et déchiffrée → le voyant
 *     s'allume au moment où on les entend.
 *
 * Un seul AudioContext partagé, un AnalyserNode par participant (pas de
 * createAudioAnalyser de livekit-client : il ouvre un AudioContext par piste
 * et lisse sur 0,8, ce qui réintroduit de la latence).
 */

const POLL_MS = 40;
/** Seuil de parole, en dBFS (RMS sur ~10 ms). */
const SPEAK_DB = -48;
/** Maintien après la dernière trame forte : évite le clignotement entre deux mots. */
const HANGOVER_MS = 280;

type Node = {
    track: MediaStreamTrack;
    source: MediaStreamAudioSourceNode;
    analyser: AnalyserNode;
    lastLoud: number;
};

export const speakingIds = shallowRef<ReadonlySet<string>>(new Set());

let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let currentRoom: Room | null = null;
const nodes = new Map<string, Node>();
const buf = new Float32Array(512);

const micTrack = (p: Participant): MediaStreamTrack | null => {
    const pub = p.getTrackPublication(Track.Source.Microphone);
    if (!pub || pub.isMuted || !pub.track) return null;
    const mst = pub.track.mediaStreamTrack;
    return mst && mst.readyState === 'live' ? mst : null;
};

const dropNode = (identity: string) => {
    const n = nodes.get(identity);
    if (!n) return;
    try { n.source.disconnect(); } catch { /* déjà déconnecté */ }
    nodes.delete(identity);
};

const ensureNode = (identity: string, track: MediaStreamTrack): Node | null => {
    const existing = nodes.get(identity);
    if (existing && existing.track === track) return existing;
    dropNode(identity);
    if (!ctx) return null;
    try {
        const source = ctx.createMediaStreamSource(new MediaStream([track]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = buf.length;
        analyser.smoothingTimeConstant = 0;
        source.connect(analyser);
        const node = { track, source, analyser, lastLoud: 0 };
        nodes.set(identity, node);
        return node;
    } catch {
        return null;
    }
};

const levelDb = (analyser: AnalyserNode) => {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i]! * buf[i]!;
    const rms = Math.sqrt(sum / buf.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
};

const tick = () => {
    const room = currentRoom;
    if (!room || !ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = performance.now();
    const participants = [room.localParticipant, ...room.remoteParticipants.values()];
    const seen = new Set<string>();
    const next = new Set<string>();

    for (const p of participants) {
        seen.add(p.identity);
        const track = micTrack(p);
        if (!track) { dropNode(p.identity); continue; }
        const node = ensureNode(p.identity, track);
        if (!node) continue;
        if (levelDb(node.analyser) > SPEAK_DB) node.lastLoud = now;
        if (now - node.lastLoud < HANGOVER_MS) next.add(p.identity);
    }
    for (const id of [...nodes.keys()]) if (!seen.has(id)) dropNode(id);

    // Nouvel objet uniquement si l'ensemble change : pas de re-rendu à 25 Hz.
    const prev = speakingIds.value;
    if (prev.size !== next.size || [...next].some(id => !prev.has(id))) speakingIds.value = next;
};

export function startSpeakingDetector(room: Room) {
    stopSpeakingDetector();
    currentRoom = room;
    try {
        ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    } catch {
        ctx = null;
        return;
    }
    timer = setInterval(tick, POLL_MS);
}

export function stopSpeakingDetector() {
    if (timer) clearInterval(timer);
    timer = null;
    for (const id of [...nodes.keys()]) dropNode(id);
    ctx?.close().catch(() => {});
    ctx = null;
    currentRoom = null;
    if (speakingIds.value.size) speakingIds.value = new Set();
}
