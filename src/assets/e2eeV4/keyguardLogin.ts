import { Capacitor } from '@capacitor/core';
import { exchangeKeycloakTokens, isTauriPlatform, keycloak, keycloakAuthUrl, loginClientInSystemBrowser, newPkce, type Pkce } from '../keycloak';
import { createKeyguardAuth, type KeyguardTokens } from './keyguardAuth';

/**
 * Obtention du jeton du client Keycloak `VITE_KEYGUARD_CLIENT_ID` (voir keyguardAuth.ts) :
 * - web : cadre invisible (`prompt=none`), puis petite fenêtre à la demande de l'utilisateur quand le
 *   navigateur bloque les cookies tiers (Firefox, Safari) ;
 * - bureau et mobile : navigateur du système, comme la connexion, et seulement à la demande.
 */

const CLIENT_ID = (import.meta.env.VITE_KEYGUARD_CLIENT_ID as string | undefined)?.trim();
/** Client séparé configuré. Sinon, le jeton de l'application est envoyé (développement, anciens déploiements). */
export const keyguardClientConfigured = !!CLIENT_ID;

const CHANNEL = 'synco-keyguard-login';
const SILENT_TIMEOUT_MS = 8_000;
const WINDOW_TIMEOUT_MS = 5 * 60_000;

const isWeb = () => !isTauriPlatform() && !Capacitor.isNativePlatform();
const redirectUri = () => `${window.location.origin}/keyguard-callback.html`;

/** Attend le retour portant notre `state` ; `null` en cas de refus, d'abandon ou de délai dépassé. */
function awaitCode(state: string, timeoutMs: number, abandoned?: () => boolean): Promise<string | null> {
    return new Promise((resolve) => {
        const channel = new BroadcastChannel(CHANNEL);
        const done = (code: string | null) => {
            clearTimeout(timer);
            clearInterval(poll);
            channel.close();
            resolve(code);
        };
        const timer = setTimeout(() => done(null), timeoutMs);
        let closedSeen = false;
        const poll = setInterval(() => {
            if (!abandoned?.()) return;
            // Un tour de plus : la page de retour se ferme juste après avoir envoyé son message.
            if (closedSeen) done(null);
            closedSeen = true;
        }, 500);
        channel.onmessage = (e: MessageEvent<unknown>) => {
            const params = new URLSearchParams(typeof e.data === 'string' ? e.data : '');
            if (params.get('state') !== state) return;
            done(params.get('code'));
        };
    });
}

const exchange = (code: string, pkce: Pkce) => exchangeKeycloakTokens(CLIENT_ID!, {
    grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: pkce.verifier,
});

async function silent(): Promise<KeyguardTokens | null> {
    if (!isWeb()) return null;
    const pkce = await newPkce();
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Synco';
    const code = awaitCode(pkce.state, SILENT_TIMEOUT_MS);
    frame.src = keycloakAuthUrl(CLIENT_ID!, redirectUri(), pkce, { prompt: 'none' });
    document.body.appendChild(frame);
    try {
        const value = await code;
        return value ? await exchange(value, pkce) : null;
    } finally {
        frame.remove();
    }
}

async function interactive({ forceLogin }: { forceLogin: boolean }): Promise<KeyguardTokens | null> {
    const extra: Record<string, string> = forceLogin ? { prompt: 'login' } : {};
    if (!isWeb()) return loginClientInSystemBrowser(CLIENT_ID!, extra);
    // Ouverte vide tout de suite, pendant le clic : après une attente, le navigateur la bloquerait.
    const popup = window.open('', 'synco-keyguard', 'popup,width=480,height=720');
    if (!popup) return null;
    const pkce = await newPkce();
    const code = awaitCode(pkce.state, WINDOW_TIMEOUT_MS, () => popup.closed);
    popup.location.href = keycloakAuthUrl(CLIENT_ID!, redirectUri(), pkce, extra);
    const value = await code;
    if (!popup.closed) popup.close();
    return value ? exchange(value, pkce) : null;
}

const auth = createKeyguardAuth({
    userId: () => keycloak.tokenParsed?.sub,
    silent,
    interactive,
    refresh: (refreshToken) => exchangeKeycloakTokens(CLIENT_ID!, { grant_type: 'refresh_token', refresh_token: refreshToken }),
});

/** Jeton pour une requête au keyguard (lève KeyguardLoginNeeded s'il faut un geste de l'utilisateur). */
export async function keyguardToken(): Promise<string> {
    if (keyguardClientConfigured) return auth.token();
    await keycloak.updateToken(30).catch(() => {});
    return keycloak.token ?? '';
}

/** Aucune page à ouvrir : jeton déjà obtenu, ou pas de client séparé. */
export const keyguardAccessReady = (): boolean => !keyguardClientConfigured || auth.ready();

/** À appeler dès le clic, avant toute attente : ouvre la page de confirmation si elle est nécessaire. */
export const requestKeyguardAccess = (): Promise<void> => (keyguardClientConfigured ? auth.request() : Promise.resolve());
