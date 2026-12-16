/**
 * Client des routes de transcription d'appel (synco_api, `/api/orgs/:orgId/threads/:threadId/call-transcriptions`).
 * L'API ne voit jamais d'audio ni de clair : `ciphertext` est un `gcm1:` chiffré sous TrK.
 */
import sfetch from '@/assets/utils/sfetch';
import type { ConsentState } from './types';

export type TranscriptStatus = 'active' | 'finalizing' | 'done' | 'lost';

export interface TranscriptState {
    transcriptId: string;
    status: TranscriptStatus;
    startedBy: string;
    startedAtMs: number;
    endedAtMs: number | null;
    endedBy: string | null;
    folderId: string | null;
    /** Active mais en pause (aucun appareil ne capte) ; faux pour une API antérieure à la pause. */
    paused: boolean;
}

export interface TranscriptParticipantRow {
    userId: string;
    consent: ConsentState;
    deviceUnable: boolean;
    present: boolean;
    firstJoinedAt: string | null;
    lastLeftAt: string | null;
}

export interface TranscriptDetail extends TranscriptState {
    segmentCount: number;
    finalizerUserId: string | null;
    finalizerLeaseUntilMs: number | null;
    participants: TranscriptParticipantRow[];
}

export interface TranscriptListItem extends TranscriptState { lost: boolean }

export interface ApiSegment { id: number; seq: number; speakerUserId: string; keyVersion: number; ciphertext: string }

export type ApiResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const ms = (v: unknown): number | null => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };

export function parseState(raw: unknown): TranscriptState | null {
    if (!isObj(raw) || typeof raw.transcriptId !== 'string' || typeof raw.startedBy !== 'string') return null;
    const status = raw.status;
    if (status !== 'active' && status !== 'finalizing' && status !== 'done' && status !== 'lost') return null;
    const startedAtMs = ms(raw.startedAt);
    if (startedAtMs === null) return null;
    return {
        transcriptId: raw.transcriptId, status, startedBy: raw.startedBy, startedAtMs,
        endedAtMs: ms(raw.endedAt), endedBy: str(raw.endedBy), folderId: str(raw.folderId),
        paused: status === 'active' && raw.paused === true,
    };
}

export function parseDetail(raw: unknown): TranscriptDetail | null {
    const base = parseState(raw);
    if (!base || !isObj(raw)) return null;
    const rows = Array.isArray(raw.participants) ? raw.participants : [];
    const participants: TranscriptParticipantRow[] = [];
    for (const r of rows.slice(0, 200)) {
        if (!isObj(r) || typeof r.userId !== 'string') continue;
        const consent: ConsentState = r.consent === 'accepted' || r.consent === 'refused' ? r.consent : 'pending';
        participants.push({
            userId: r.userId, consent, deviceUnable: r.deviceUnable === true, present: r.present !== false,
            firstJoinedAt: str(r.firstJoinedAt), lastLeftAt: str(r.lastLeftAt),
        });
    }
    return {
        ...base,
        segmentCount: typeof raw.segmentCount === 'number' ? raw.segmentCount : 0,
        finalizerUserId: str(raw.finalizerUserId),
        finalizerLeaseUntilMs: ms(raw.finalizerLeaseUntil),
        participants,
    };
}

/** Transcription renvoyée avec le jeton LiveKit (`transcription` de `POST /api/livekit/token`). */
export interface TokenTranscription extends TranscriptState { consent: ConsentState; participantLimitReached: boolean }

export function parseTokenTranscription(raw: unknown): TokenTranscription | null {
    if (!isObj(raw)) return null;
    const base = parseState({ ...raw, endedAt: null, endedBy: null, folderId: null });
    if (!base || (base.status !== 'active' && base.status !== 'finalizing')) return null;
    const consent: ConsentState = raw.consent === 'accepted' || raw.consent === 'refused' ? raw.consent : 'pending';
    return { ...base, consent, participantLimitReached: raw.participantLimitReached === true };
}

const root = (orgId: string, threadId: string) => `/api/orgs/${encodeURIComponent(orgId)}/threads/${encodeURIComponent(threadId)}/call-transcriptions`;

async function call<T>(method: 'GET' | 'POST', path: string, body: unknown, parse: (json: unknown) => T | null): Promise<ApiResult<T>> {
    let res: Response;
    try {
        res = await sfetch(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch {
        return { ok: false, status: 0, code: 'network' };
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, code: isObj(json) && typeof json.error === 'string' ? json.error : 'api_error' };
    const value = parse(json);
    return value === null ? { ok: false, status: res.status, code: 'bad_response' } : { ok: true, value };
}

const nothing = () => true as const;

export const callTranscriptApi = {
    /** `keyVersion` : version de la ThreadKey détenue (garde de rotation, comme un message). */
    start: (orgId: string, threadId: string, keyVersion: number) => call('POST', root(orgId, threadId), { keyVersion }, parseState),
    stop: (orgId: string, threadId: string, id: string) => call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/stop`, {}, parseState),
    /** Pause et reprise de la MÊME transcription (accords et document gardés) ; mêmes droits que l'arrêt. */
    pause: (orgId: string, threadId: string, id: string) => call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/pause`, {}, parseState),
    resume: (orgId: string, threadId: string, id: string) => call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/resume`, {}, parseState),
    state: (orgId: string, threadId: string, id: string) => call('GET', `${root(orgId, threadId)}/${encodeURIComponent(id)}`, undefined, parseDetail),
    list: (orgId: string, threadId: string, before?: string) => call('GET', `${root(orgId, threadId)}${before ? `?before=${encodeURIComponent(before)}` : ''}`, undefined, (j): { items: TranscriptListItem[]; next: string | null } | null => {
        if (!isObj(j) || !Array.isArray(j.transcriptions)) return null;
        const items: TranscriptListItem[] = [];
        for (const t of j.transcriptions.slice(0, 50)) {
            const s = parseState(t);
            if (s) items.push({ ...s, lost: isObj(t) && t.lost === true });
        }
        return { items, next: str(isObj(j) ? j.next : null) };
    }),
    consent: (orgId: string, threadId: string, id: string, body: { accepted?: boolean; deviceUnable?: boolean }) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/consent`, body, nothing),
    presence: (orgId: string, threadId: string, id: string, present: boolean) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/presence`, { present }, nothing),
    postSegment: (orgId: string, threadId: string, id: string, seg: { seq: number; keyVersion: number; ciphertext: string }) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/segments`, seg, nothing),
    /** Page de 500 segments au plus ; `after` : `id` du dernier segment lu. */
    segments: (orgId: string, threadId: string, id: string, after?: number) =>
        call('GET', `${root(orgId, threadId)}/${encodeURIComponent(id)}/segments${after !== undefined ? `?after=${after}` : ''}`, undefined, (j): { segments: ApiSegment[]; next: number | null } | null => {
            if (!isObj(j) || !Array.isArray(j.segments)) return null;
            const segments: ApiSegment[] = [];
            for (const s of j.segments) {
                if (isObj(s) && Number.isSafeInteger(s.id) && Number.isSafeInteger(s.seq) && typeof s.speakerUserId === 'string'
                    && Number.isSafeInteger(s.keyVersion) && typeof s.ciphertext === 'string') {
                    segments.push({ id: s.id as number, seq: s.seq as number, speakerUserId: s.speakerUserId, keyVersion: s.keyVersion as number, ciphertext: s.ciphertext });
                }
            }
            return { segments, next: typeof j.next === 'number' ? j.next : null };
        }),
    claimFinalizer: (orgId: string, threadId: string, id: string) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/finalizer`, {}, (j) => (isObj(j) ? { segmentCount: typeof j.segmentCount === 'number' ? j.segmentCount : 0 } : null)),
    /**
     * Dossier de l'appel, créé PAR L'API sous `parentId` (le salon) avec les droits des participants déjà posés ; idempotent :
     * un second appel (reprise) rend le même dossier, le nom est alors ignoré. Réservé au finaliseur au bail valide.
     */
    folder: (orgId: string, threadId: string, id: string, body: { parentId: string; name: string; keyVersion: number }) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/folder`, body, (j) => (isObj(j) && typeof j.folderId === 'string' && j.folderId ? { folderId: j.folderId } : null)),
    finalize: (orgId: string, threadId: string, id: string, folderId: string, keyVersion: number) =>
        call('POST', `${root(orgId, threadId)}/${encodeURIComponent(id)}/finalize`, { folderId, keyVersion }, nothing),
};

export type CallTranscriptApi = typeof callTranscriptApi;
