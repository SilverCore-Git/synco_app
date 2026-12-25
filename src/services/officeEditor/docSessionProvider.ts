/**
 * Session de document Synco (useDocSession : salle `board:<fileId>`, contenu chiffré de bout en bout,
 * serveur aveugle) présentée aux éditeurs ooxml comme leur `SyncProvider`.
 *
 * ooxml n'ouvre aucune connexion lui-même : tout passe par cette session, qui chiffre les mises à jour
 * Yjs et la présence avant de les confier au relais. La session est « synchronisée » quand le document
 * a une base (état complet d'un pair, ou fichier enregistré quand personne d'autre n'écrit).
 */
import { watch } from 'vue';
import type { ConnectionStatus, ProviderEvents, SyncProvider } from 'ooxml-core/collab';
import type { DocSession } from '@/composables/useDocSession';

type Listeners = { [K in keyof ProviderEvents]: Set<(payload: ProviderEvents[K]) => void> };

export function docSessionProvider(session: DocSession): SyncProvider {
    const listeners: Listeners = { status: new Set(), synced: new Set(), error: new Set() };
    let status: ConnectionStatus = 'disconnected';
    let started = false;
    let destroyed = false;

    function emit<K extends keyof ProviderEvents>(event: K, payload: ProviderEvents[K]) {
        for (const listener of [...listeners[event]]) listener(payload);
    }
    function setStatus(next: ConnectionStatus) {
        if (next === status) return;
        status = next;
        emit('status', next);
    }

    const stopWatch = watch(session.synced, (synced) => {
        if (destroyed) return;
        setStatus(synced ? 'connected' : 'connecting');
        emit('synced', synced);
    });

    return {
        get status() { return status; },
        get synced() { return session.synced.value; },
        connect() {
            if (started || destroyed) return;
            started = true;
            setStatus(session.synced.value ? 'connected' : 'connecting');
            session.start().catch((e: unknown) => {
                setStatus('error');
                emit('error', e instanceof Error ? e : new Error('session'));
            });
        },
        // Quitter la salle (enregistrement compris) revient à l'hôte : `session.leave()`.
        disconnect() {},
        destroy() {
            if (destroyed) return;
            destroyed = true;
            stopWatch();
            session.stop();
            setStatus('disconnected');
            for (const set of Object.values(listeners)) set.clear();
        },
        on(event, listener) {
            listeners[event].add(listener);
            return () => { listeners[event].delete(listener); };
        },
    };
}
