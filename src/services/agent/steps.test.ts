import { describe, expect, test } from 'bun:test';
import { currentTurnSteps, latestSteps, parseSteps, progressLabel, progressOf } from './steps';

const three = { steps: [{ id: 's1', title: 'Lire', state: 'done' }, { id: 's2', title: 'Croiser', state: 'in_progress' }, { id: 's3', title: 'Proposer', state: 'pending' }] };

describe('étapes visibles', () => {
    test('lit un objet ou une chaîne JSON, ignore les entrées mal formées', () => {
        expect(parseSteps(three)).toHaveLength(3);
        expect(parseSteps(JSON.stringify(three))).toHaveLength(3);
        expect(parseSteps({ steps: [{ id: 1, title: 'x', state: 'done' }, { id: 'a', title: 'y', state: 'bof' }, null, { id: 'b', title: 'ok', state: 'skipped' }] })).toEqual([{ id: 'b', title: 'ok', state: 'skipped' }]);
        expect(parseSteps('pas du json')).toEqual([]);
        expect(parseSteps({ steps: 'x' })).toEqual([]);
        expect(parseSteps(null)).toEqual([]);
    });
    test('borne le nombre et la longueur (le texte vient du modèle)', () => {
        const many = { steps: Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, title: 'é'.repeat(300), state: 'pending' })) };
        const got = parseSteps(many);
        expect(got).toHaveLength(20);
        expect(got[0]!.title).toHaveLength(120);
    });
    test('avancement : closes = faites ou écartées ; libellé « étape 3/7 »', () => {
        expect(progressOf(parseSteps(three))).toEqual({ done: 1, total: 3 });
        expect(progressLabel({ done: 2, total: 7 })).toBe('étape 3/7');
        expect(progressLabel({ done: 7, total: 7 })).toBe('7/7 étapes');
        expect(progressLabel({ done: 0, total: 0 })).toBe('');
        expect(progressLabel(undefined)).toBe('');
    });
    test('la dernière liste réussie l\'emporte ; un appel refusé ou en attente est ignoré', () => {
        const msgs = [
            { parts: [{ type: 'tool', tool: { name: 'update_steps', status: 'done', args: three } }] },
            { parts: [{ type: 'tool', tool: { name: 'update_steps', status: 'error', args: { steps: [] } } }, { type: 'text' }] },
        ];
        expect(latestSteps(msgs)).toHaveLength(3);
        expect(latestSteps([])).toEqual([]);
    });
    test('une étape au titre piégé (bidi, invisible, retour à la ligne, plage tag) est ignorée (PC111)', () => {
        const mk = (title: string) => ({ steps: [{ id: 'a', title, state: 'done' }, { id: 'b', title: 'ok', state: 'done' }] });
        for (const bad of ['x\u202Ey', 'x\u200By', 'ligne\nsuivante', 'x\u{E0041}y']) expect(parseSteps(mk(bad)).map(s => s.id)).toEqual(['b']);
    });
    test('currentTurnSteps : seules les étapes du tour en cours comptent, pas celles d\'une demande passée', () => {
        const old = { role: 'assistant', parts: [{ type: 'tool', tool: { name: 'update_steps', status: 'done', args: three } }] };
        expect(currentTurnSteps([{ role: 'user' }, old, { role: 'user' }, { role: 'assistant', parts: [] }])).toEqual([]);
        expect(currentTurnSteps([{ role: 'user' }, old])).toHaveLength(3);
    });
});
