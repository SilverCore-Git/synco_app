import { describe, expect, it } from 'bun:test';
import { announcePresence } from './presence';

const noWait = async () => {};

describe('announcePresence (I2)', () => {
    it('réessaie tant que LiveKit ne voit pas encore la personne, puis réussit', async () => {
        const answers = [{ ok: false as const, code: 'not_in_call' }, { ok: false as const, code: 'not_in_call' }, { ok: true as const }];
        let calls = 0;
        const ok = await announcePresence(async () => answers[calls++]!, { stillWanted: () => true, wait: noWait });
        expect(ok).toBe(true);
        expect(calls).toBe(3);
    });

    it("s'arrête sur une autre erreur, sans réessayer", async () => {
        let calls = 0;
        const ok = await announcePresence(async () => { calls++; return { ok: false, code: 'transcription_not_active' }; }, { stillWanted: () => true, wait: noWait });
        expect(ok).toBe(false);
        expect(calls).toBe(1);
    });

    it('borne le nombre de tentatives', async () => {
        let calls = 0;
        const ok = await announcePresence(async () => { calls++; return { ok: false, code: 'not_in_call' }; }, { stillWanted: () => true, wait: noWait, tries: 4 });
        expect(ok).toBe(false);
        expect(calls).toBe(4);
    });

    it("abandonne si la transcription n'est plus celle-ci", async () => {
        let calls = 0;
        let wanted = true;
        const ok = await announcePresence(async () => { calls++; wanted = false; return { ok: false, code: 'not_in_call' }; }, { stillWanted: () => wanted, wait: noWait });
        expect(ok).toBe(false);
        expect(calls).toBe(1);
    });
});
