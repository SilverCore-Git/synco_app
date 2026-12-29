import { describe, expect, test } from 'bun:test';
import { createIdentityWatch } from './identityWatch';

/** Session ouverte quand l'identité du compte change ailleurs (E2EE v5, P4). */

function session() {
    const s = { unlocked: true, served: 'ancienne', server: 'ancienne', replaced: 0 };
    const watch = createIdentityWatch({
        unlocked: () => s.unlocked,
        served: () => s.served,
        refetch: async () => { s.served = s.server; },
        onReplaced: () => { s.replaced++; s.unlocked = false; },
    });
    watch.track();
    return { s, watch };
}

describe('identité changée pendant la session', () => {
    test('même clé, ou annonce vide : rien', async () => {
        const { s, watch } = session();
        await watch.changed('ancienne');
        await watch.changed(undefined);
        expect(s.replaced).toBe(0);
    });

    test('autre appareil : session verrouillée une fois, profil relu', async () => {
        const { s, watch } = session();
        s.server = 'nouvelle';
        await watch.changed('nouvelle');
        await watch.changed('nouvelle');
        expect(s).toMatchObject({ replaced: 1, unlocked: false, served: 'nouvelle' });
    });

    test('cet appareil : l\'annonce peut précéder ou suivre la réponse du serveur', async () => {
        const { s, watch } = session();
        await watch.whileRotating(async () => {
            await watch.changed('nouvelle');
            s.served = 'nouvelle';
            watch.track();
        });
        await watch.changed('nouvelle');
        expect(s.replaced).toBe(0);
        await expect(watch.whileRotating(async () => { throw new Error('échec'); })).rejects.toThrow('échec');
        await watch.changed('autre');
        expect(s.replaced).toBe(1);
    });

    test('annonce manquée pendant une coupure : vue à la reconnexion', async () => {
        const { s, watch } = session();
        await watch.recheck();
        expect(s.replaced).toBe(0);
        s.server = 'nouvelle';
        await watch.recheck();
        expect(s.replaced).toBe(1);
    });
});
