import { describe, expect, test } from 'bun:test';
import {
    buildInfoMarkdown, buildMergedMarkdown, buildSpeakerMarkdown, callFolderName, parseTranscriptHeader, safeName, sortUtterances, speakerFileName,
    type CallMeta, type SpeakerInfo, type Utterance,
} from './markdown';

const start = new Date(2026, 11, 15, 10, 42, 0).getTime();
const meta: CallMeta = { transcriptId: 'tr-1', roomName: 'Point/budget: Q4', spaceName: 'Finance', startedAtMs: start, endedAtMs: start + 35 * 60000, startedByName: 'Marie Dupont', endedByName: null };
const u = (speakerUserId: string, seq: number, startMs: number, text: string, extra: Partial<Utterance> = {}): Utterance => ({ v: 1, speakerUserId, seq, startMs, endMs: startMs + 1000, text, lang: 'fr', ...extra });
const names: Record<string, string> = { a: 'Marie Dupont', b: 'Paul *Martin*' };
const list = [u('b', 0, 20_000, 'D’accord.'), u('a', 1, 13_000, 'On valide le budget ?'), u('a', 0, 13_000, 'Bonjour'), u('b', 1, 40_000, '', { gap: true })];

describe('fichiers Markdown de la transcription', () => {
    test('nom du dossier : sans « / » ni « : » (refusés par Synco), durée et horaires', () => {
        const n = callFolderName(meta);
        expect(n).toBe('Transcription de l\'appel — Point budget Q4 — 15-12-2026, 10h42 → 11h17 (35 min)');
        expect(/^[^<>:"/\\|?*]+$/.test(n)).toBe(true);
        expect(n.length).toBeLessThanOrEqual(255);
        expect(callFolderName({ ...meta, roomName: 'x'.repeat(400) }).length).toBeLessThanOrEqual(255);
    });

    test('noms de fichier : préfixe attendu par l\'API, caractères interdits retirés', () => {
        expect(speakerFileName('Marie/Dupont: "MD"')).toBe('Transcription — Marie Dupont MD.md');
        expect(safeName('')).toBe('Sans nom');
    });

    test('fusionnée : ordre début, orateur, numéro ; heure de la réplique ; texte et noms échappés', () => {
        const md = buildMergedMarkdown(meta, list, id => names[id]!);
        const rows = md.split('\n').filter(l => l.startsWith('**') || l.startsWith('*['));
        expect(rows[0]).toBe('**[10:42:13] Marie Dupont** : Bonjour');
        expect(rows[1]).toBe('**[10:42:13] Marie Dupont** : On valide le budget ?');
        expect(rows[2]).toBe('**[10:42:20] Paul \\*Martin\\*** : D’accord.');
        expect(rows[3]).toContain('Trou de transcription');
        expect(sortUtterances(list).map(x => x.seq)).toEqual([0, 1, 0, 1]);
    });

    test('fichier d’une personne : seulement ses répliques', () => {
        const md = buildSpeakerMarkdown(meta, { userId: 'b', name: names.b!, status: 'transcribed' }, list);
        expect(md).toContain('D’accord.');
        expect(md).not.toContain('Bonjour');
    });

    test('informations : statuts, moteur, trous, fin de l’appel', () => {
        const speakers: SpeakerInfo[] = [
            { userId: 'a', name: 'Marie Dupont', status: 'transcribed', joinedAt: new Date(start).toISOString() },
            { userId: 'b', name: 'Paul', status: 'refused' },
            { userId: 'c', name: 'Zoé', status: 'device_unable' },
            { userId: 'd', name: 'Lou', status: 'pending' },
        ];
        const md = buildInfoMarkdown(meta, speakers, list, id => (id === 'a' ? { lang: 'fr', engine: 'Whisper base, WASM' } : null));
        expect(md).toContain("Transcription arrêtée par : fin de l'appel");
        expect(md).toContain('Marie Dupont : transcrit (arrivée 10:42) — Whisper base, WASM, langue fr');
        expect(md).toContain('Paul : a refusé');
        expect(md).toContain('Zoé : appareil incapable');
        expect(md).toContain('Lou : pas de réponse');
        expect(md).toContain('Répliques : 3');
        expect(md).toContain('Trous : 1');
        expect(md).toContain('Durée : 35 min');
    });

    test('l’en-tête YAML se relit', () => {
        const md = buildMergedMarkdown(meta, list, id => names[id]!);
        expect(parseTranscriptHeader(md)).toEqual({ kind: 'merged', transcriptId: 'tr-1' });
        expect(parseTranscriptHeader('# autre')).toBeNull();
    });
});
