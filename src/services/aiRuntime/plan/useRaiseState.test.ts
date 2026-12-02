import { describe, expect, test } from 'bun:test';
import { nextTick, ref } from 'vue';
import type { ConfigRights } from '../planKinds/orgConfigArgs';
import type { RaiseState } from './powerRaise';
import { useRaiseState } from './useRaiseState';

/** Chargeurs contrôlés : chaque appel attend qu'on le résolve à la main. */
function controlled() {
    const calls: Array<{ orgId: string; resolve: (s: RaiseState) => void }> = [];
    return {
        calls,
        loaders: {
            state: (orgId: string) => new Promise<RaiseState>(resolve => calls.push({ orgId, resolve })),
            rights: async (): Promise<ConfigRights | null> => null,
        },
    };
}
const flush = async () => { for (let i = 0; i < 4; i++) await nextTick(); };

describe('section rouge : état de l’org de la conversation (relecture m6)', () => {
    test('relit l’org passée (jamais une autre), et « chargement » tient jusqu’à la réponse', async () => {
        const { calls, loaders } = controlled();
        const r = useRaiseState(() => ({ planId: 'p1', has: true, orgId: 'org-conv' }), loaders);
        expect(r.loading.value).toBe(true);
        expect(calls.map(c => c.orgId)).toEqual(['org-conv']);
        calls[0]!.resolve({ modules: { agenda: true } });
        await flush();
        expect(r.loading.value).toBe(false);
        expect(r.state.value).toEqual({ modules: { agenda: true } });
    });

    test('l’org change : relue, la réponse tardive de l’ancienne org est jetée — échoue sans le jeton', async () => {
        const { calls, loaders } = controlled();
        const org = ref('org-a');
        const r = useRaiseState(() => ({ planId: 'p1', has: true, orgId: org.value }), loaders);
        org.value = 'org-b';
        await flush();
        expect(calls.map(c => c.orgId)).toEqual(['org-a', 'org-b']);
        calls[1]!.resolve({ modules: { agenda: false } });
        await flush();
        calls[0]!.resolve({ modules: { agenda: true } });
        await flush();
        expect(r.state.value).toEqual({ modules: { agenda: false } });
        expect(r.loading.value).toBe(false);
    });

    test('pendant la relecture d’une nouvelle org, l’ancien état est effacé et « chargement » est vrai', async () => {
        const { calls, loaders } = controlled();
        const org = ref('org-a');
        const r = useRaiseState(() => ({ planId: 'p1', has: true, orgId: org.value }), loaders);
        calls[0]!.resolve({ modules: { agenda: true } });
        await flush();
        org.value = 'org-b';
        await flush();
        expect(r.loading.value).toBe(true);
        expect(r.state.value).toEqual({});
    });

    test('plan sans action de configuration : rien n’est relu', async () => {
        const { calls, loaders } = controlled();
        const r = useRaiseState(() => ({ planId: 'p1', has: false, orgId: 'o' }), loaders);
        expect(calls).toHaveLength(0);
        expect(r.loading.value).toBe(false);
    });
});
