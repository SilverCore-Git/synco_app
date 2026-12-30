/**
 * Jeton Keycloak destiné au keyguard (récupération par PIN), distinct de celui de l'application.
 *
 * L'application envoie son jeton ordinaire à synco_api à chaque requête. S'il ouvrait aussi le keyguard,
 * synco_api pourrait s'y faire passer pour l'utilisateur : le keyguard n'accepte donc que les jetons d'un
 * client Keycloak séparé. Ce jeton-là reste en mémoire, dans ce module, et ne part que vers le keyguard.
 */

export interface KeyguardTokens {
    token: string;
    refreshToken?: string;
}

export interface KeyguardAuthPorts {
    /** Compte ouvert dans l'application (sub Keycloak). */
    userId(): string | undefined;
    /** Obtention sans rien afficher ; `null` si ce n'est pas possible ici. */
    silent(): Promise<KeyguardTokens | null>;
    /** Obtention par une page Keycloak ouverte à la demande de l'utilisateur ; `null` si abandonnée. */
    interactive(opts: { forceLogin: boolean }): Promise<KeyguardTokens | null>;
    refresh(refreshToken: string): Promise<KeyguardTokens | null>;
    now?(): number;
}

/** Le keyguard demande une confirmation d'identité que seul un geste de l'utilisateur peut lancer. */
export class KeyguardLoginNeeded extends Error {
    constructor() {
        super("Confirmez votre identité pour utiliser le code PIN de récupération.");
        this.name = 'KeyguardLoginNeeded';
    }
}

/** La confirmation n'a pas abouti ; `message` est affichable. */
export class KeyguardAccessError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'KeyguardAccessError';
    }
}

const MARGIN_S = 30;

function claims(token: string): { sub?: string; exp?: number } {
    try {
        const part = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
        return JSON.parse(atob(part)) as { sub?: string; exp?: number };
    } catch {
        return {};
    }
}

export function createKeyguardAuth(ports: KeyguardAuthPorts) {
    const now = ports.now ?? Date.now;
    let current: KeyguardTokens | null = null;
    let silentTried = false;
    let forceLogin = false;
    let pending: Promise<string | null> | null = null;

    const usable = (t: KeyguardTokens | null): boolean => {
        if (!t) return false;
        const { sub, exp } = claims(t.token);
        return !!sub && sub === ports.userId() && typeof exp === 'number' && exp * 1000 > now() + MARGIN_S * 1000;
    };

    async function quiet(): Promise<string | null> {
        if (current && usable(current)) return current.token;
        const refreshToken = current?.refreshToken;
        // Jeton d'un autre compte : son jeton de renouvellement ne sert pas non plus.
        const sameUser = !!current && claims(current.token).sub === ports.userId();
        current = null;
        if (refreshToken && sameUser) {
            const next = await ports.refresh(refreshToken).catch(() => null);
            if (next && usable(next)) { current = next; return next.token; }
        }
        if (silentTried) return null;
        silentTried = true;
        const next = await ports.silent().catch(() => null);
        if (!next || !usable(next)) return null;
        silentTried = false;
        current = next;
        return next.token;
    }

    return {
        /** Un jeton valable est déjà là : `request` n'ouvrira rien. */
        ready: (): boolean => usable(current),

        /** Jeton pour une requête au keyguard, sans rien afficher. */
        async token(): Promise<string> {
            pending ??= quiet().finally(() => { pending = null; });
            const token = await pending;
            if (!token) throw new KeyguardLoginNeeded();
            return token;
        },

        /**
         * À appeler depuis un clic : ouvre la page Keycloak s'il le faut. Aucune attente avant cette
         * ouverture, sinon le navigateur la bloquerait.
         */
        async request(): Promise<void> {
            if (usable(current)) return;
            const next = await ports.interactive({ forceLogin });
            if (!next) throw new KeyguardAccessError("Confirmation d'identité abandonnée ou expirée.");
            if (claims(next.token).sub !== ports.userId()) {
                // Une autre session est ouverte dans ce navigateur : on redemandera la connexion.
                forceLogin = true;
                throw new KeyguardAccessError("Le navigateur est connecté à un autre compte. Réessayez avec le compte ouvert dans Synco.");
            }
            if (!usable(next)) throw new KeyguardAccessError("La confirmation d'identité a échoué. Vérifiez l'heure de cet appareil.");
            forceLogin = false;
            current = next;
        },
    };
}
