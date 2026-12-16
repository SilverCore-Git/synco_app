import { describe, expect, test } from 'bun:test';
import type { ApiResult, ApiSegment, TranscriptDetail } from './api';
import { deriveTranscriptKey, encryptTranscriptMessage, type TranscriptContext } from './crypto';
import { finalizeTranscript, type FinalizerDeps } from './finalizer';
import type { TranscriptKeyring } from './keys';

const ctx: TranscriptContext & { roomName: string; spaceName: string; selfId: string } = {
    orgId: 'o1', threadId: 't1', transcriptId: 'x1', roomName: 'Point budget', spaceName: 'Finance', selfId: 'a',
};
const start = new Date(2026, 11, 15, 10, 42, 0).getTime();

async function world(opts: { lease?: 'ok' | 'held'; finalizeError?: string } = {}) {
    const trk = await Promise.all([1, 2].map(n => deriveTranscriptKey(Uint8Array.from({ length: 32 }, (_, i) => i + n), ctx.threadId, ctx.transcriptId)));
    const keys: TranscriptKeyring = {
        current: async () => ({ key: trk[1]!, version: 2 }),
        keyFor: async (v) => trk[v - 1] ?? null,
        refresh: async () => {},
        noteRotation: async () => {},
    };
    const seg = async (id: number, speaker: string, seq: number, version: number, text: string, startMs: number, engine = 'Whisper base, WASM'): Promise<ApiSegment> => ({
        id, seq, speakerUserId: speaker, keyVersion: version,
        ciphertext: await encryptTranscriptMessage(trk[version - 1]!, { ...ctx, kind: 'final', seq, speakerUserId: speaker, keyVersion: version }, { v: 1, text, lang: 'fr', startMs, endMs: startMs + 1000, engine }),
    });
    const all = [await seg(1, 'a', 0, 1, 'Bonjour', 1000), await seg(2, 'b', 0, 1, 'Salut', 3000), await seg(3, 'a', 1, 2, 'On commence ?', 6000)];
    const detail: TranscriptDetail = {
        transcriptId: 'x1', status: 'finalizing', startedBy: 'a', startedAtMs: start, endedAtMs: start + 35 * 60000, endedBy: null, folderId: null,
        segmentCount: 3, finalizerUserId: 'a', finalizerLeaseUntilMs: start + 1, participants: [
            { userId: 'a', consent: 'accepted', deviceUnable: false, present: true, firstJoinedAt: null, lastLeftAt: null },
            { userId: 'b', consent: 'accepted', deviceUnable: false, present: true, firstJoinedAt: null, lastLeftAt: null },
            { userId: 'c', consent: 'refused', deviceUnable: false, present: true, firstJoinedAt: null, lastLeftAt: null },
            { userId: 'd', consent: 'pending', deviceUnable: false, present: false, firstJoinedAt: null, lastLeftAt: null },
        ],
    };
    const log: string[] = [];
    const uploaded: Array<{ name: string; content: string; folderId: string }> = [];
    const folders: Array<{ name: string; parent: string | null }> = [];
    const ok = <T>(value: T): ApiResult<T> => ({ ok: true, value });
    const deps: FinalizerDeps = {
        ctx,
        keys,
        nameOf: id => ({ a: 'Marie Dupont', b: 'Paul', c: 'Zoé', d: 'Lou' }[id] ?? id),
        now: () => start + 36 * 60000,
        api: {
            state: async () => ok(detail),
            claimFinalizer: async () => { log.push('claim'); return opts.lease === 'held' ? { ok: false, status: 409, code: 'lease_held' } : ok({ segmentCount: 3 }); },
            segments: async (_o, _t, _i, after) => { log.push(`segments:${after ?? 0}`); return after === undefined ? ok({ segments: all.slice(0, 2), next: 2 }) : ok({ segments: all.slice(2), next: null }); },
            finalize: async (_o, _t, _i, folderId, v) => { log.push(`finalize:${folderId}:v${v}`); return opts.finalizeError ? { ok: false, status: 409, code: opts.finalizeError } : ok(true as const); },
        },
        files: {
            findOrCreateFolder: async (name, parent) => { folders.push({ name, parent }); return `f:${name}`; },
            createFolder: async (name, parent) => { folders.push({ name, parent }); return 'f:call'; },
            uploadText: async (name, content, folderId) => { log.push(`upload:${name}`); uploaded.push({ name, content, folderId }); },
        },
    };
    return { deps, log, uploaded, folders };
}

describe('finalisation du dossier de l’appel', () => {
    test('relit les segments (deux versions de clé), écrit le dossier et les fichiers, puis finalise sous la version courante', async () => {
        const w = await world();
        const out = await finalizeTranscript(w.deps);
        expect(out).toEqual({ kind: 'done', folderId: 'f:call' });
        expect(w.folders.map(f => f.name)).toEqual([
            "Transcriptions d'appels", 'Point budget', "Transcription de l'appel — Point budget — 15-12-2026, 10h42 → 11h17 (35 min)",
        ]);
        expect(w.folders[0]!.parent).toBeNull();
        expect(w.folders[1]!.parent).toBe("f:Transcriptions d'appels");
        // Informations + fusionnée + un fichier par personne TRANSCRITE (pas c qui a refusé, pas d sans réponse).
        expect(w.uploaded.map(u => u.name)).toEqual(["Informations de l'appel.md", 'Transcription complète.md', 'Transcription — Marie Dupont.md', 'Transcription — Paul.md']);
        expect(w.uploaded.every(u => u.folderId === 'f:call')).toBe(true);
        const merged = w.uploaded[1]!.content;
        expect(merged).toContain('**[10:42:01] Marie Dupont** : Bonjour');
        expect(merged).toContain('**[10:42:03] Paul** : Salut');
        expect(merged).toContain('**[10:42:06] Marie Dupont** : On commence ?');
        expect(w.uploaded[3]!.content).not.toContain('Bonjour');
        expect(w.uploaded[0]!.content).toContain('Zoé : a refusé');
        expect(w.uploaded[0]!.content).toContain('Lou : pas de réponse');
        expect(w.uploaded[0]!.content).toContain('Whisper base, WASM');
        // Ordre : bail, lecture (2 pages), écritures, puis finalize avec la version courante (2).
        expect(w.log[0]).toBe('claim');
        expect(w.log.slice(1, 3)).toEqual(['segments:0', 'segments:2']);
        expect(w.log.at(-1)).toBe('finalize:f:call:v2');
        expect(w.log.indexOf('finalize:f:call:v2')).toBeGreaterThan(w.log.lastIndexOf(`upload:Transcription — Paul.md`));
    });

    test('bail tenu par un autre appareil : rien n’est lu ni écrit', async () => {
        const w = await world({ lease: 'held' });
        expect(await finalizeTranscript(w.deps)).toEqual({ kind: 'not_finalizer' });
        expect(w.log).toEqual(['claim']);
        expect(w.uploaded.length).toBe(0);
    });

    test('un refus de finalisation est rendu tel quel', async () => {
        const w = await world({ finalizeError: 'lease_expired' });
        expect(await finalizeTranscript(w.deps)).toEqual({ kind: 'error', code: 'lease_expired' });
    });

    test('deux personnes de même nom : jamais de fichier écrasé', async () => {
        const w = await world();
        w.deps.nameOf = id => (id === 'c' || id === 'd' ? id : 'Paul');
        await finalizeTranscript(w.deps);
        const names = w.uploaded.map(u => u.name).filter(n => n.startsWith('Transcription — '));
        expect(new Set(names).size).toBe(names.length);
    });
});
