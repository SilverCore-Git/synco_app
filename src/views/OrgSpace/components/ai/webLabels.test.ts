import { describe, expect, test } from 'bun:test';
import { toolLabel } from './agentTypes';

describe('libellés des outils web (L15z)', () => {
    test('web_search et web_fetch ont leur libellé et leur icône', () => {
        expect(toolLabel('web_search')).toEqual({ label: 'Recherche sur internet', icon: 'bi-globe2' });
        expect(toolLabel('web_fetch').label).toBe('Lecture d’une page web');
    });
});
