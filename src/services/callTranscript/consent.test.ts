import { describe, expect, test } from 'bun:test';
import { ConsentGate } from './consent';

let seq = 0;
const fresh = () => `consent-test-${++seq}`;

describe('garde de consentement de l’appareil', () => {
    test('une valeur « accepté » venue du serveur n’ouvre jamais la porte', () => {
        const g = new ConsentGate();
        g.reset(fresh());
        g.applyServer('accepted');
        expect(g.isOpen()).toBe(false);
    });

    test('le clic sur Accepter ouvre ; le serveur peut ensuite la fermer, pas la rouvrir', () => {
        const g = new ConsentGate();
        const id = fresh();
        g.reset(id);
        g.accept();
        expect(g.isOpen()).toBe(true);
        g.applyServer('accepted');
        expect(g.isOpen()).toBe(true);
        g.applyServer('refused');
        expect(g.isOpen()).toBe(false);
        g.applyServer('accepted');
        expect(g.isOpen()).toBe(false);
        // Le retrait a aussi effacé l'accord mémorisé : une reconnexion ne le ressuscite pas.
        g.reset(id);
        expect(g.isOpen()).toBe(false);
    });

    test('une reconnexion à la même transcription retrouve l’accord donné ici, pas un autre appel', () => {
        const g = new ConsentGate();
        const id = fresh();
        g.reset(id);
        g.accept();
        g.reset(null);
        expect(g.isOpen()).toBe(false);
        g.reset(id);
        expect(g.isOpen()).toBe(true);
        g.reset(fresh());
        expect(g.isOpen()).toBe(false);
    });

    test('sans transcription, accept() ne fait rien', () => {
        const g = new ConsentGate();
        g.reset(null);
        g.accept();
        expect(g.isOpen()).toBe(false);
    });
});
