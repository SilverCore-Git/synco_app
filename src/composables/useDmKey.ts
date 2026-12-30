import { computed, ref, watch } from 'vue';
import { E2EEUnloked } from '@/assets/utils/crypto';
import { dmKeyNews, DmKeyUnusableError, peekDMConversationKey, renewDMConversationKey } from '@/assets/utils/dmCrypto';
import { writesV5 } from '@/assets/utils/messageAuth';

/**
 * Ce que cet appareil peut faire de la clé d'une conversation privée ouverte.
 *  - `ready` : rien à signaler (clé prouvée, ou pas encore créée) ;
 *  - `unproven` : elle sert à lire, son origine n'est pas prouvée ici ;
 *  - `unusable` : elle ne s'ouvre pas ici (compte réinitialisé).
 * Une panne ou une clé refusée ne change pas l'état : l'envoi la signale lui-même.
 */
export type DmKeyState = 'ready' | 'unproven' | 'unusable';

export function useDmKey(peerId: () => string | null | undefined) {
    const state = ref<DmKeyState>('ready');
    const renewing = ref(false);

    const check = async () => {
        const id = peerId();
        if (!id || !E2EEUnloked.value) return;
        let next: DmKeyState | null;
        try {
            const key = await peekDMConversationKey(id);
            next = !key || key.writable ? 'ready' : 'unproven';
        } catch (e) {
            next = e instanceof DmKeyUnusableError ? 'unusable' : null;
        }
        if (next && peerId() === id) state.value = next;
    };

    watch([peerId, E2EEUnloked], ([id], [before]) => {
        if (id !== before) state.value = 'ready';
        void check();
    }, { immediate: true });
    watch(dmKeyNews, (news) => { if (news && news.peerId === peerId()) void check(); });

    /** Nouvelle clé pour les deux participants. Lève si elle n'a pas pu être créée. */
    const renew = async () => {
        const id = peerId();
        if (!id || renewing.value) return;
        renewing.value = true;
        try {
            await renewDMConversationKey(id);
        } finally {
            renewing.value = false;
            await check();
        }
    };

    return {
        state,
        renewing,
        check,
        renew,
        /** Les messages d'un compte v5 dépendent de cette clé ; ceux d'un compte v4, non : seules ses pièces jointes attendent. */
        textBlocked: computed(() => state.value !== 'ready' && writesV5()),
        filesBlocked: computed(() => state.value !== 'ready'),
    };
}
