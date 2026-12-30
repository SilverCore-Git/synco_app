/**
 * Surveille l'identité du compte pendant une session déverrouillée (E2EE v5, P4) : si elle change ailleurs, les clés
 * en mémoire ne sont plus celles du compte, et la session se verrouille. Sans dépendance à l'application.
 */
export interface IdentityWatchDeps {
    unlocked: () => boolean;
    /** Clé publique de signature servie pour ce compte (dernier profil lu). */
    served: () => string | null | undefined;
    refetch: () => Promise<unknown>;
    /** Verrouille la session et prévient l'utilisateur. */
    onReplaced: () => void;
}

export function createIdentityWatch(deps: IdentityWatchDeps) {
    /** Clé de signature de la session ouverte. */
    let current: string | null = null;
    /** Rotation en cours sur cet appareil : l'évènement du serveur peut arriver avant la réponse HTTP. */
    let rotating = false;

    async function changed(publicSignKey: string | null | undefined): Promise<void> {
        if (rotating || !deps.unlocked() || !current || !publicSignKey || publicSignKey === current) return;
        deps.onReplaced();
        await deps.refetch().catch(() => {});
    }

    return {
        /** Session déverrouillée, ou nouvelles clés mises en service. */
        track() { current = deps.served() ?? null; },
        forget() { current = null; },
        async whileRotating<T>(run: () => Promise<T>): Promise<T> {
            rotating = true;
            try { return await run(); } finally { rotating = false; }
        },
        changed,
        /** Reconnexion : l'évènement a pu être manqué. */
        async recheck(): Promise<void> {
            if (rotating || !deps.unlocked() || !current) return;
            await deps.refetch().catch(() => {});
            await changed(deps.served());
        },
    };
}
