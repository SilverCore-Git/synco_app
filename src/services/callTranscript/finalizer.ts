/**
 * Finalisation d'une transcription (§4.7) : l'appareil qui tient le bail relit les segments, les déchiffre, écrit le dossier
 * de l'appel dans les fichiers de l'espace (informations, fusionnée, un fichier par personne transcrite, chiffrés sous la
 * ThreadKey) puis appelle `finalize`. L'API pose alors les droits et supprime les segments temporaires.
 *
 * Aucune dépendance au navigateur : l'API, les clés et le stockage de fichiers sont injectés (testable).
 */
import type { ApiResult, CallTranscriptApi, TranscriptDetail } from './api';
import { decryptTranscriptMessage, type TranscriptContext } from './crypto';
import {
    buildInfoMarkdown, buildMergedMarkdown, buildSpeakerMarkdown, callFolderName, INFO_FILE_NAME, MERGED_FILE_NAME, ROOT_FOLDER_NAME,
    safeName, speakerFileName, type CallMeta, type SpeakerInfo, type Utterance,
} from './markdown';
import type { TranscriptKeyring } from './keys';
import { voiceStatusOf } from './types';

export interface FinalizerFiles {
    /** Dossier de ce nom sous `parentId` (`null` : racine de l'espace) ; créé s'il n'existe pas. */
    findOrCreateFolder(name: string, parentId: string | null): Promise<string>;
    /** Supprime les fichiers déjà présents dans le dossier de l'appel (restes périmés d'une tentative interrompue). */
    clearFolder(folderId: string): Promise<void>;
    /** Dépose un fichier texte, chiffré sous la ThreadKey du salon (la clé du salon prime sur celle de l'espace). */
    uploadText(name: string, content: string, folderId: string): Promise<void>;
}

export interface FinalizerDeps {
    api: Pick<CallTranscriptApi, 'state' | 'segments' | 'claimFinalizer' | 'folder' | 'finalize'>;
    keys: TranscriptKeyring;
    files: FinalizerFiles;
    ctx: TranscriptContext & { roomName: string; spaceName: string; selfId: string };
    nameOf: (userId: string) => string;
    now?: () => number;
    /** Période de renouvellement du bail pendant l'écriture (le bail dure 5 min). */
    renewEveryMs?: number;
}

export type FinalizeOutcome =
    | { kind: 'done'; folderId: string }
    | { kind: 'not_finalizer' }
    | { kind: 'error'; code: string };

export const LEASE_RENEW_MS = 2 * 60_000;
const MAX_PAGES = 60; // 20 000 segments au plus, 500 par page
const RETRY_CODES = new Set(['key_rotated', 'key_rotation_required', 'folder_invalid']);

async function readAll(deps: FinalizerDeps): Promise<ApiResult<{ utterances: Utterance[]; undecryptable: number }>> {
    const { ctx, api, keys } = deps;
    const byKey = new Map<string, Utterance>();
    let undecryptable = 0;
    let after: number | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
        const res = await api.segments(ctx.orgId, ctx.threadId, ctx.transcriptId, after);
        if (!res.ok) return res;
        for (const s of res.value.segments) {
            try {
                const key = await keys.keyFor(s.keyVersion);
                if (!key) throw new Error('no_key');
                const p = await decryptTranscriptMessage(key, { ...ctx, kind: 'final', seq: s.seq, speakerUserId: s.speakerUserId, keyVersion: s.keyVersion }, s.ciphertext);
                byKey.set(`${s.speakerUserId}:${s.seq}`, { ...p, speakerUserId: s.speakerUserId, seq: s.seq });
            } catch {
                undecryptable++;
            }
        }
        if (res.value.next === null) break;
        after = res.value.next;
    }
    return { ok: true, value: { utterances: [...byKey.values()], undecryptable } };
}

/** Moteur et langue les plus fréquents des phrases d'une personne. */
function engineOfSpeaker(utterances: Utterance[], userId: string): { lang: string; engine: string } | null {
    const counts = new Map<string, number>();
    for (const u of utterances) {
        if (u.speakerUserId !== userId || u.gap || !u.engine) continue;
        const k = `${u.lang}\u0000${u.engine}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!best) return null;
    const [lang, engine] = best[0].split('\u0000');
    return { lang: lang!, engine: engine! };
}

function speakersOf(detail: TranscriptDetail, nameOf: (id: string) => string): SpeakerInfo[] {
    return detail.participants.map(p => ({
        userId: p.userId,
        name: nameOf(p.userId),
        status: voiceStatusOf(p),
        joinedAt: p.firstJoinedAt,
        leftAt: p.lastLeftAt,
    }));
}

/** Le bail est-il perdu pour de bon ? (une coupure réseau passagère ne le prouve pas) */
const leaseGone = (code: string): boolean => code !== 'network' && code !== 'api_error' && code !== 'bad_response';

async function attempt(deps: FinalizerDeps): Promise<FinalizeOutcome> {
    const { ctx, api } = deps;

    const state = await api.state(ctx.orgId, ctx.threadId, ctx.transcriptId);
    if (!state.ok) return { kind: 'error', code: state.code };
    const detail = state.value;
    if (detail.status === 'done' && detail.folderId) return { kind: 'done', folderId: detail.folderId };
    if (detail.status !== 'finalizing') return { kind: 'error', code: 'transcription_not_finalizing' };

    // Bail : un seul appareil finalise. Un autre appareil le tient encore : on lui laisse la main.
    const lease = await api.claimFinalizer(ctx.orgId, ctx.threadId, ctx.transcriptId);
    if (!lease.ok) return lease.code === 'lease_held' ? { kind: 'not_finalizer' } : { kind: 'error', code: lease.code };

    // Le bail (5 min) est renouvelé pendant toute la lecture et l'écriture ; s'il est perdu, on s'arrête là : un autre
    // appareil reprend, réutilise le même dossier et remplace les fichiers.
    let lost: string | null = null;
    const timer = setInterval(() => {
        void api.claimFinalizer(ctx.orgId, ctx.threadId, ctx.transcriptId).then((r) => {
            if (!r.ok && leaseGone(r.code)) lost = r.code;
        }, () => { /* coupure passagère : au prochain tour */ });
    }, deps.renewEveryMs ?? LEASE_RENEW_MS);
    try {
        return await writeFolder(deps, detail, () => lost);
    } finally {
        clearInterval(timer);
    }
}

const stopped = (code: string): FinalizeOutcome => (code === 'lease_held' || code === 'not_finalizer' ? { kind: 'not_finalizer' } : { kind: 'error', code });

async function writeFolder(deps: FinalizerDeps, detail: TranscriptDetail, lostCode: () => string | null): Promise<FinalizeOutcome> {
    const { ctx, api, keys, files } = deps;
    const now = deps.now ?? Date.now;

    const read = await readAll(deps);
    if (!read.ok) return { kind: 'error', code: read.code };
    const { utterances } = read.value;
    if (lostCode()) return stopped(lostCode()!);

    const speakers = speakersOf(detail, deps.nameOf);
    const meta: CallMeta = {
        transcriptId: ctx.transcriptId,
        roomName: ctx.roomName,
        spaceName: ctx.spaceName,
        startedAtMs: detail.startedAtMs,
        endedAtMs: detail.endedAtMs ?? now(),
        startedByName: deps.nameOf(detail.startedBy),
        endedByName: detail.endedBy ? deps.nameOf(detail.endedBy) : null,
    };

    // Parents ordinaires (`Transcriptions d'appels` / `<salon>`), puis le dossier de l'appel : créé PAR L'API avec les droits
    // des participants déjà posés (jamais ouvert à l'espace), et rendu tel quel à chaque reprise.
    const root = await files.findOrCreateFolder(ROOT_FOLDER_NAME, null);
    const room = await files.findOrCreateFolder(safeName(ctx.roomName), root);
    const created = await api.folder(ctx.orgId, ctx.threadId, ctx.transcriptId, { parentId: room, name: callFolderName(meta), keyVersion: (await keys.current()).version });
    if (!created.ok) return stopped(created.code);
    const folderId = created.value.folderId;
    // Reprise : ce que la tentative précédente a laissé est périmé (autre version de clé, autre contenu).
    await files.clearFolder(folderId);
    if (lostCode()) return stopped(lostCode()!);

    const nameOf = deps.nameOf;
    const put = async (name: string, content: string) => {
        if (lostCode()) throw new LeaseLost(lostCode()!);
        await files.uploadText(name, content, folderId);
    };
    try {
        await put(INFO_FILE_NAME, buildInfoMarkdown(meta, speakers, utterances, id => engineOfSpeaker(utterances, id)));
        await put(MERGED_FILE_NAME, buildMergedMarkdown(meta, utterances, nameOf));
        const used = new Set<string>();
        for (const s of speakers.filter(x => x.status === 'transcribed')) {
            // Deux personnes de même nom : le second fichier porte un suffixe, jamais d'écrasement.
            let name = speakerFileName(s.name);
            for (let n = 2; used.has(name); n++) name = speakerFileName(`${s.name} (${n})`);
            used.add(name);
            await put(name, buildSpeakerMarkdown(meta, s, utterances));
        }
    } catch (e) {
        if (e instanceof LeaseLost) return stopped(e.code);
        throw e;
    }
    if (lostCode()) return stopped(lostCode()!);

    // Les fichiers viennent d'être chiffrés sous la version COURANTE : c'est elle que l'API compare.
    const { version } = await keys.current();
    const done = await api.finalize(ctx.orgId, ctx.threadId, ctx.transcriptId, folderId, version);
    if (!done.ok) return { kind: 'error', code: done.code };
    return { kind: 'done', folderId };
}

class LeaseLost extends Error {
    readonly code: string;
    constructor(code: string) { super(code); this.code = code; }
}

/** Une reprise si la clé du salon a changé pendant l'écriture (l'API rend le même dossier, ses fichiers périmés sont remplacés). */
export async function finalizeTranscript(deps: FinalizerDeps): Promise<FinalizeOutcome> {
    let out = await attempt(deps);
    if (out.kind === 'error' && RETRY_CODES.has(out.code)) {
        try { await deps.keys.refresh(out.code === 'key_rotation_required' ? 'key_rotation_required' : 'key_rotated'); } catch { /* on retente quand même */ }
        out = await attempt(deps);
    }
    return out;
}
