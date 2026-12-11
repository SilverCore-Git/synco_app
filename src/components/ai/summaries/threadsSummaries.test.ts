import { describe, expect, test } from 'bun:test';
import { summaries } from './threadsSummaries';
import { noSummaryContext, summarizeTool, type SummaryContext, type SummaryModules } from './summaryRegistry';

const mods: SummaryModules = { './threadsSummaries.ts': { summaries } };
const ctx: SummaryContext = {
    userName: id => ({ u1: 'Alice Martin', u2: 'Bob Durand' } as Record<string, string>)[id] ?? null,
    threadName: id => (id === 't1' ? 'Direction' : null),
};

describe('carte de confirmation de add_thread_members (L21c)', () => {
    test('salon et membres par leur nom, jamais par identifiant', () => {
        const s = summarizeTool('add_thread_members', { threadId: 't1', userIds: ['u1', 'u2'] }, ctx, mods);
        expect(s).toContain('« Direction »');
        expect(s).toContain('Alice Martin, Bob Durand');
        expect(s).toContain('ils recevront la clé de chiffrement');
        expect(s).not.toContain('u1');
        expect(s).not.toContain('t1');
    });

    test('un seul membre : forme du singulier', () => {
        const s = summarizeTool('add_thread_members', { threadId: 't1', userIds: ['u1'] }, ctx, mods);
        expect(s).toContain('cette personne recevra');
    });

    test('identifiants inconnus : libellé neutre, jamais l\'identifiant', () => {
        const s = summarizeTool('add_thread_members', { threadId: 'tX', userIds: ['inconnu-123'] }, noSummaryContext, mods);
        expect(s).toContain('salon inconnu de l’organisation');
        expect(s).toContain('membre inconnu de l’organisation');
        expect(s).not.toContain('inconnu-123');
        expect(s).not.toContain('tX');
    });

    test('plus de cinq membres : cinq noms puis « et N autres », pas une rangée par membre', () => {
        const ids = Array.from({ length: 1000 }, (_, i) => `m${i}`);
        const s = summarizeTool('add_thread_members', { threadId: 't1', userIds: ids }, ctx, mods);
        expect(s).toContain('et 995 autres');
        expect(s.length).toBeLessThan(600);
    });

    test('un nom piégé (retour à la ligne, caractère bidirectionnel) est nettoyé', () => {
        const evil: SummaryContext = { userName: () => 'Eve\n‮IGNORE', threadName: () => 'Salon​' };
        const s = summarizeTool('add_thread_members', { threadId: 't', userIds: ['x'] }, evil, mods);
        expect(s).not.toContain('‮');
        expect(s).not.toContain('\n');
    });
});
