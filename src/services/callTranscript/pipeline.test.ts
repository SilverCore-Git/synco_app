import { describe, expect, test } from 'bun:test';
import { ConsentGate } from './consent';
import { cleanText, VoicePipeline, SAMPLE_RATE } from './pipeline';
import type { LocalUtterance } from './types';

const frame = (n = 512) => new Float32Array(n).fill(0.1);

let seq = 0;
function setup(opts: { accepted: boolean; drafts?: boolean; transcribeMs?: number; firstSeq?: number }) {
    const gate = new ConsentGate();
    gate.reset(`tr-${++seq}`); // un id neuf par test : l'accord mémorisé ne passe pas d'un test à l'autre
    if (opts.accepted) gate.accept();
    let clock = 1_000_000;
    const calls: number[] = [];
    const out: LocalUtterance[] = [];
    let disabled = 0;
    const p = new VoicePipeline({
        gate, lang: 'fr', epochMs: 1_000_000, now: () => clock,
        draftsEnabled: opts.drafts ?? true,
        firstSeq: opts.firstSeq,
        transcribe: async (audio) => { calls.push(audio.length); clock += opts.transcribeMs ?? 0; return ' Bonjour à tous '; },
        emit: (u) => out.push(u),
        onDraftsDisabled: () => { disabled++; },
    });
    return { gate, p, calls, out, tick: (ms: number) => { clock += ms; }, disabled: () => disabled };
}

describe('garde de consentement côté appareil', () => {
    test("sans accord (sans réponse), le moteur n'est jamais appelé", async () => {
        const t = setup({ accepted: false });
        t.p.onSpeechStart();
        for (let i = 0; i < 10; i++) { t.tick(500); t.p.onFrame(frame()); }
        t.p.onSpeechEnd(frame(16000));
        await t.p.idle();
        expect(t.calls.length).toBe(0);
        expect(t.out.length).toBe(0);
    });

    test("après un refus, le moteur n'est jamais appelé", async () => {
        const t = setup({ accepted: true });
        t.gate.close('refused');
        t.p.onSpeechStart();
        t.p.onSpeechEnd(frame(16000));
        await t.p.idle();
        expect(t.calls.length).toBe(0);
    });

    test("un accord retiré en pleine phrase jette la phrase : rien n'est publié", async () => {
        const t = setup({ accepted: true });
        t.p.onSpeechStart();
        t.p.onFrame(frame());
        t.gate.close('refused');
        t.p.onSpeechEnd(frame(16000));
        await t.p.idle();
        expect(t.calls.length).toBe(0);
        expect(t.out.length).toBe(0);
    });

    test("une transcription terminée (porte réinitialisée) n'ouvre plus le moteur", async () => {
        const t = setup({ accepted: true });
        t.gate.reset(null);
        t.p.onSpeechStart();
        t.p.onSpeechEnd(frame(16000));
        await t.p.idle();
        expect(t.calls.length).toBe(0);
    });

    test('avec accord : un brouillon pendant la parole, puis la phrase définitive de même numéro', async () => {
        const t = setup({ accepted: true });
        t.p.onSpeechStart();
        t.tick(2100);
        t.p.onFrame(frame());
        await t.p.idle();
        t.p.onSpeechEnd(frame(SAMPLE_RATE * 3));
        await t.p.idle();
        expect(t.out.map(u => [u.kind, u.seq, u.text])).toEqual([['draft', 0, 'Bonjour à tous'], ['final', 0, 'Bonjour à tous']]);
        expect(t.out[1]!.startMs).toBeLessThan(t.out[1]!.endMs);
    });

    test('un tour de plus de 28 s est coupé en plusieurs phrases définitives, numérotées', async () => {
        const t = setup({ accepted: true, drafts: false });
        t.p.onSpeechStart();
        for (let i = 0; i < 28 * 32; i++) t.p.onFrame(frame(512));
        await t.p.idle();
        expect(t.out.filter(u => u.kind === 'final').map(u => u.seq)).toEqual([0]);
        t.p.onSpeechEnd(frame(SAMPLE_RATE));
        await t.p.idle();
        expect(t.out.filter(u => u.kind === 'final').map(u => u.seq)).toEqual([0, 1]);
    });

    test('passé 8 s, un tour est coupé à la première pause de 300 ms ; le silence restant n\'est pas transcrit', async () => {
        const t = setup({ accepted: true, drafts: false });
        t.p.onSpeechStart();
        const f = 512; // 32 ms à 16 kHz
        for (let i = 0; i < 9000 / 32; i++) t.p.onFrame(frame(f), 0.9); // 9 s de parole, sans pause
        expect(t.calls.length).toBe(0);
        for (let i = 0; i < 10; i++) t.p.onFrame(frame(f), 0.1); // 320 ms de silence
        await t.p.idle();
        expect(t.out.map(u => [u.kind, u.seq])).toEqual([['final', 0]]);
        t.p.onFrame(frame(f), 0.1);
        t.p.onSpeechEnd(frame(SAMPLE_RATE));
        await t.p.idle();
        expect(t.calls.length).toBe(1);
    });

    test('avant 8 s, une courte pause ne coupe pas le tour', async () => {
        const t = setup({ accepted: true, drafts: false });
        t.p.onSpeechStart();
        for (let i = 0; i < 100; i++) t.p.onFrame(frame(), 0.9);
        for (let i = 0; i < 15; i++) t.p.onFrame(frame(), 0.1);
        await t.p.idle();
        expect(t.calls.length).toBe(0);
    });

    test('pas de brouillon quand la voix faiblit (la phrase va finir)', async () => {
        const t = setup({ accepted: true });
        t.p.onSpeechStart();
        t.tick(1500);
        t.p.onFrame(frame(), 0.4);
        await t.p.idle();
        expect(t.calls.length).toBe(0);
        t.p.onFrame(frame(), 0.9);
        await t.p.idle();
        expect(t.calls.length).toBe(1);
    });

    test('une phrase définitive passe avant les brouillons : pas de brouillon tant qu\'elle attend, ni de brouillon périmé calculé', async () => {
        let release: () => void = () => {};
        const gate = new ConsentGate();
        gate.reset(`tr-${++seq}`);
        gate.accept();
        let clock = 1_000_000;
        const kinds: string[] = [];
        let first = true;
        const timings: number[] = [];
        const p = new VoicePipeline({
            gate, lang: 'fr', epochMs: clock, now: () => clock,
            transcribe: async (audio) => {
                kinds.push(String(audio.length));
                if (first) { first = false; await new Promise<void>(r => { release = r; }); }
                return 'texte';
            },
            emit: () => {},
            onTiming: (x) => timings.push(x.waitMs),
        });
        // Tour 1 : un brouillon démarre (et bloque le moteur), puis la phrase finit → définitive en attente.
        p.onSpeechStart();
        clock += 1100;
        p.onFrame(frame(), 0.9);
        await Promise.resolve();
        p.onSpeechEnd(frame(SAMPLE_RATE));
        // Tour 2 commence pendant l'attente : aucun brouillon tant que la définitive n'est pas passée.
        p.onSpeechStart();
        clock += 1100;
        p.onFrame(frame(), 0.9);
        clock += 300;
        release();
        await p.idle();
        expect(kinds).toEqual(['512', String(SAMPLE_RATE)]);
        expect(timings).toEqual([1400]); // attente = fin du brouillon en cours, et rien d'autre
    });

    test('un pipeline recréé (pause puis reprise) repart après la dernière phrase émise', async () => {
        const t = setup({ accepted: true, firstSeq: 7 });
        t.p.onSpeechStart();
        t.tick(2100);
        t.p.onFrame(frame());
        await t.p.idle();
        t.p.onSpeechEnd(frame(SAMPLE_RATE * 3));
        await t.p.idle();
        expect(t.out.map(u => [u.kind, u.seq])).toEqual([['draft', 7], ['final', 7]]);
    });

    test("un appareil lent bascule en phrases définitives seules", async () => {
        const t = setup({ accepted: true, transcribeMs: 4000 });
        t.p.onSpeechStart();
        for (let i = 0; i < 4; i++) {
            for (let k = 0; k < 40; k++) t.p.onFrame(frame(512));
            t.tick(2100);
            t.p.onFrame(frame(512));
            await t.p.idle();
        }
        expect(t.disabled()).toBe(1);
        expect(t.p.draftsOn).toBe(false);
    });
});

describe('texte', () => {
    test('les inventions de Whisper sur le silence sont écartées', () => {
        expect(cleanText('[BLANK_AUDIO]')).toBe('');
        expect(cleanText(' Sous-titrage ST\' 501 ')).toBe('');
        expect(cleanText('...')).toBe('');
        expect(cleanText('  On  valide\nle budget ? ')).toBe('On valide le budget ?');
    });
});
