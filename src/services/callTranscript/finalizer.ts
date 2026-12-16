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
    /** Nouveau dossier (toujours créé). */
    createFolder(name: string, parentId: string): Promise<string>;
    /** Dépose un fichier texte, chiffré sous la ThreadKey du salon (la clé du salon prime sur celle de l'espace). */
    uploadText(name: string, content: string, folderId: string): Promise<void>;
}

export interface FinalizerDeps {
    api: Pick<CallTranscriptApi, 'state' | 'segments' | 'claimFinalizer' | 'finalize'>;
    keys: TranscriptKeyring;
    files: FinalizerFiles;
    ctx: TranscriptContext & { roomName: string; spaceName: string; selfId: string };
    nameOf: (userId: string) => string;
    now?: () => number;
}

export type FinalizeOutcome =
    | { kind: 'done'; folderId: string }
    | { kind: 'not_finalizer' }
    | { kind: 'error'; code: string };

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

async function attempt(deps: FinalizerDeps): Promise<FinalizeOutcome> {
    const { ctx, api, keys, files } = deps;
    const now = deps.now ?? Date.now;

    const state = await api.state(ctx.orgId, ctx.threadId, ctx.transcriptId);
    if (!state.ok) return { kind: 'error', code: state.code };
    const detail = state.value;
    if (detail.status === 'done' && detail.folderId) return { kind: 'done', folderId: detail.folderId };
    if (detail.status !== 'finalizing') return { kind: 'error', code: 'transcription_not_finalizing' };

    // Bail : un seul appareil finalise. Un autre appareil le tient encore : on lui laisse la main.
    const lease = await api.claimFinalizer(ctx.orgId, ctx.threadId, ctx.transcriptId);
    if (!lease.ok) return lease.code === 'lease_held' ? { kind: 'not_finalizer' } : { kind: 'error', code: lease.code };

    const read = await readAll(deps);
    if (!read.ok) return { kind: 'error', code: read.code };
    const { utterances } = read.value;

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

    // Dossiers : `Transcriptions d'appels` / `<salon>` (ordinaires, créés au besoin) puis le dossier de l'appel (neuf).
    const root = await files.findOrCreateFolder(ROOT_FOLDER_NAME, null);
    const room = await files.findOrCreateFolder(safeName(ctx.roomName), root);
    const folderId = await files.createFolder(callFolderName(meta), room);

    const nameOf = deps.nameOf;
    await files.uploadText(INFO_FILE_NAME, buildInfoMarkdown(meta, speakers, utterances, id => engineOfSpeaker(utterances, id)), folderId);
    await files.uploadText(MERGED_FILE_NAME, buildMergedMarkdown(meta, utterances, nameOf), folderId);
    const used = new Set<string>();
    for (const s of speakers.filter(x => x.status === 'transcribed')) {
        // Deux personnes de même nom : le second fichier porte un suffixe, jamais d'écrasement.
        let name = speakerFileName(s.name);
        for (let n = 2; used.has(name); n++) name = speakerFileName(`${s.name} (${n})`);
        used.add(name);
        await files.uploadText(name, buildSpeakerMarkdown(meta, s, utterances), folderId);
    }

    // Les fichiers viennent d'être chiffrés sous la version COURANTE : c'est elle que l'API compare.
    const { version } = await keys.current();
    const done = await api.finalize(ctx.orgId, ctx.threadId, ctx.transcriptId, folderId, version);
    if (!done.ok) return { kind: 'error', code: done.code };
    return { kind: 'done', folderId };
}

/** Une reprise si la clé du salon a changé pendant l'écriture (le dossier abandonné reste, vide de droits). */
export async function finalizeTranscript(deps: FinalizerDeps): Promise<FinalizeOutcome> {
    let out = await attempt(deps);
    if (out.kind === 'error' && RETRY_CODES.has(out.code)) {
        try { await deps.keys.refresh(out.code === 'key_rotation_required' ? 'key_rotation_required' : 'key_rotated'); } catch { /* on retente quand même */ }
        out = await attempt(deps);
    }
    return out;
}
