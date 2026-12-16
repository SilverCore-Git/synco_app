/**
 * Fichiers Markdown du dossier de transcription (§4.7, G9) : informations, transcription fusionnée, un fichier par
 * personne. Chacun commence par un en-tête YAML que l'app relit pour un affichage riche. Pur : aucun accès réseau.
 */
import type { TranscriptPayload } from './crypto';
import type { VoiceStatus } from './types';

export const INFO_FILE_NAME = "Informations de l'appel.md";
export const MERGED_FILE_NAME = 'Transcription complète.md';
export const SPEAKER_FILE_PREFIX = 'Transcription — ';
export const ROOT_FOLDER_NAME = "Transcriptions d'appels";

export type TranscriptFileKind = 'info' | 'merged' | 'speaker';

export interface Utterance extends TranscriptPayload {
    speakerUserId: string;
    seq: number;
}

export interface SpeakerInfo {
    userId: string;
    name: string;
    status: VoiceStatus;
    /** ISO ; arrivée et départ pendant la transcription. */
    joinedAt?: string | null;
    leftAt?: string | null;
}

export interface CallMeta {
    transcriptId: string;
    roomName: string;
    spaceName: string;
    startedAtMs: number;
    endedAtMs: number;
    startedByName: string;
    /** `null` : fin de l'appel (arrêt automatique). */
    endedByName: string | null;
}

const LOCALE = 'fr-FR';
const two = (n: number) => String(n).padStart(2, '0');

/** Retire ce que les noms de dossier et de fichier de Synco interdisent (`< > : " / \ | ? *`) et borne la longueur. */
export function safeName(raw: string, max = 120): string {
    // eslint-disable-next-line no-control-regex
    const cleaned = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
    return (cleaned || 'Sans nom').slice(0, max).trim();
}

export function formatClock(ms: number, withSeconds = true): string {
    const d = new Date(ms);
    return withSeconds ? `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}` : `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function formatDuration(ms: number): string {
    const minutes = Math.max(1, Math.round(ms / 60000));
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m ? `${h} h ${two(m)}` : `${h} h`;
}

/**
 * Nom du dossier de l'appel (G8). Les noms de dossier de Synco refusent « / » et « : » : la date s'écrit avec des tirets
 * et les heures avec « h » (`15-12-2026, 10h42 → 11h17 (35 min)`).
 */
export function callFolderName(meta: Pick<CallMeta, 'roomName' | 'startedAtMs' | 'endedAtMs'>): string {
    const s = new Date(meta.startedAtMs);
    const e = new Date(meta.endedAtMs);
    const date = `${two(s.getDate())}-${two(s.getMonth() + 1)}-${s.getFullYear()}`;
    const hm = (d: Date) => `${two(d.getHours())}h${two(d.getMinutes())}`;
    const tail = `${date}, ${hm(s)} → ${hm(e)} (${formatDuration(meta.endedAtMs - meta.startedAtMs)})`;
    const head = 'Transcription de l\'appel — ';
    const room = safeName(meta.roomName, 255 - head.length - tail.length - 5);
    return `${head}${room} — ${tail}`;
}

export const speakerFileName = (name: string): string => `${SPEAKER_FILE_PREFIX}${safeName(name, 80)}.md`;

const escapeMd = (s: string): string => s.replace(/([\\`*_{}\[\]<>#|])/g, '\\$1');
const yamlHeader = (kind: TranscriptFileKind, transcriptId: string): string =>
    `---\nsynco: call-transcript\nv: 1\ntranscriptId: ${transcriptId}\nkind: ${kind}\n---\n\n`;

/** Relit l'en-tête d'un fichier de transcription (affichage riche) ; `null` si ce n'en est pas un. */
export function parseTranscriptHeader(md: string): { kind: TranscriptFileKind; transcriptId: string } | null {
    const m = /^---\r?\nsynco: call-transcript\r?\nv: 1\r?\ntranscriptId: ([^\r\n]+)\r?\nkind: (info|merged|speaker)\r?\n---/.exec(md);
    return m ? { transcriptId: m[1]!, kind: m[2] as TranscriptFileKind } : null;
}

/** Ordre de la transcription fusionnée : début, puis orateur, puis numéro. */
export function sortUtterances(list: Utterance[]): Utterance[] {
    return [...list].sort((a, b) => a.startMs - b.startMs || (a.speakerUserId < b.speakerUserId ? -1 : a.speakerUserId > b.speakerUserId ? 1 : 0) || a.seq - b.seq);
}

function lineOf(u: Utterance, name: string, startedAtMs: number): string {
    const at = formatClock(startedAtMs + u.startMs);
    if (u.gap) return `*[${at}] Trou de transcription (${escapeMd(name)}) jusqu'à ${formatClock(startedAtMs + u.endMs)}.*`;
    return `**[${at}] ${escapeMd(name)}** : ${escapeMd(u.text)}`;
}

export function buildMergedMarkdown(meta: CallMeta, utterances: Utterance[], nameOf: (userId: string) => string): string {
    const rows = sortUtterances(utterances).map(u => lineOf(u, nameOf(u.speakerUserId), meta.startedAtMs));
    return `${yamlHeader('merged', meta.transcriptId)}# Transcription de l'appel — ${escapeMd(meta.roomName)}\n\n${rows.join('\n\n')}${rows.length ? '\n' : ''}`;
}

export function buildSpeakerMarkdown(meta: CallMeta, speaker: SpeakerInfo, utterances: Utterance[]): string {
    const rows = sortUtterances(utterances.filter(u => u.speakerUserId === speaker.userId)).map(u => lineOf(u, speaker.name, meta.startedAtMs));
    return `${yamlHeader('speaker', meta.transcriptId)}# Transcription — ${escapeMd(speaker.name)}\n\n${rows.join('\n\n')}${rows.length ? '\n' : ''}`;
}

const STATUS_LABEL: Record<VoiceStatus, string> = {
    transcribed: 'transcrit',
    refused: 'a refusé',
    pending: 'pas de réponse',
    device_unable: 'appareil incapable',
};

export function buildInfoMarkdown(meta: CallMeta, speakers: SpeakerInfo[], utterances: Utterance[], engineOf: (userId: string) => { lang: string; engine: string } | null): string {
    const spoken = utterances.filter(u => !u.gap);
    const gaps = utterances.filter(u => u.gap);
    const start = new Date(meta.startedAtMs);
    const date = `${two(start.getDate())}/${two(start.getMonth() + 1)}/${start.getFullYear()}`;
    const out: string[] = [
        `${yamlHeader('info', meta.transcriptId)}# Informations de l'appel`,
        '',
        `- Salon : ${escapeMd(meta.roomName)}`,
        `- Espace : ${escapeMd(meta.spaceName)}`,
        `- Date : ${date}`,
        `- Début : ${formatClock(meta.startedAtMs, false)}`,
        `- Fin : ${formatClock(meta.endedAtMs, false)}`,
        `- Durée : ${formatDuration(meta.endedAtMs - meta.startedAtMs)}`,
        `- Transcription démarrée par : ${escapeMd(meta.startedByName)}`,
        `- Transcription arrêtée par : ${meta.endedByName ? escapeMd(meta.endedByName) : "fin de l'appel"}`,
        `- Répliques : ${spoken.length}`,
        `- Trous : ${gaps.length ? `${gaps.length} (rotation de clé ou coupure)` : 'aucun'}`,
        '',
        '## Participants',
        '',
    ];
    for (const s of speakers) {
        const eng = engineOf(s.userId);
        const when = [s.joinedAt ? `arrivée ${formatClock(Date.parse(s.joinedAt), false)}` : null, s.leftAt ? `départ ${formatClock(Date.parse(s.leftAt), false)}` : null].filter(Boolean).join(', ');
        const how = s.status === 'transcribed' && eng ? ` — ${escapeMd(eng.engine)}, langue ${escapeMd(eng.lang)}` : '';
        out.push(`- ${escapeMd(s.name)} : ${STATUS_LABEL[s.status]}${when ? ` (${when})` : ''}${how}`);
    }
    return out.join('\n') + '\n';
}
