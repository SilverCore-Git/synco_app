import Keycloak from "keycloak-js";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { App as CapApp, type URLOpenListenerEvent } from "@capacitor/app";
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { saveRefreshToken, loadRefreshToken, clearTokens } from './secureTokenStore';
import { lockSecurity } from './utils/crypto';
import { parseLoginReturn, type LoginFailure, type LoginReturn } from './loginReturn';

const KC_URL = import.meta.env.VITE_KEYCLOAK_URL || 'http://localhost:8080/auth';
const KC_REALM = import.meta.env.VITE_KEYCLOAK_REALM || 'SilverTeams';
const KC_CLIENT_ID = import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'silverteams_web_app';

export const keycloak = new Keycloak({
  url: KC_URL,
  realm: KC_REALM,
  clientId: KC_CLIENT_ID,
});

// Migration (audit FC9) : les versions précédentes écrivaient kc_token/
// kc_refreshToken en clair dans localStorage sur Tauri/Capacitor. Purge
// unique et inconditionnelle au chargement du module — contrairement à
// clearTokens() (appelée à la déconnexion), celle-ci ne touche jamais le
// nouveau coffre sécurisé, seulement ces deux anciennes clés en clair.
try {
  localStorage.removeItem('kc_token');
  localStorage.removeItem('kc_refreshToken');
} catch { /* localStorage indisponible (SSR, navigation privée) */ }

function isTauriPlatform(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

const doTokenRefresh = (minValiditySeconds: number) => {
  keycloak.updateToken(minValiditySeconds)
    .then((refreshed) => {
      if (refreshed) {
        // Seul le refresh token est persisté, et uniquement dans le coffre
        // sécurisé de l'OS — le jeton d'accès ne vit plus qu'en mémoire
        // dans cette instance keycloak-js (audit FC9).
        if ((Capacitor.isNativePlatform() || isTauriPlatform()) && keycloak.refreshToken) {
          saveRefreshToken(keycloak.refreshToken).catch((err) => console.error('[Keycloak] Échec de la sauvegarde du refresh token', err));
        }
      }
    })
    .catch((err) => {
      console.error('[Keycloak] Échec du refresh du token', err);
    });
};

// Un seul intervalle pour toute la session (setupTokenRefresh() est rappelé
// après chaque flux d'auth — natif, web, Tauri...) — sans ce garde, chaque
// rappel en empilerait un de plus.
let proactiveRefreshInterval: ReturnType<typeof setInterval> | null = null;

const setupTokenRefresh = () => {
  // keycloak-js programme ce callback via un UNIQUE setTimeout calculé comme
  // (exp - now), sans aucune marge : il ne se déclenche donc qu'à l'instant
  // exact où le jeton expire, jamais avant. Le serveur socket.io revalide
  // chaque connexion toutes les 60s (ws.ts) et la coupe immédiatement si le
  // jeton y est déjà expiré à cet instant précis — sans marge de sécurité
  // côté client, le moindre aller-retour réseau pour le refresh (ou pire,
  // un onglet mis en arrière-plan : les navigateurs limitent fortement la
  // fréquence des setTimeout/setInterval dans cet état, retardant d'autant
  // ce setTimeout précis calculé à l'avance) fait perdre cette course et
  // coupe une connexion par ailleurs parfaitement saine. C'est très
  // probablement la cause des déconnexions "aléatoires" du socket.io
  // observées en prod : rien à voir avec la stabilité du réseau ou du
  // serveur, juste un jeton renouvelé une fraction de seconde trop tard.
  keycloak.onTokenExpired = () => doTokenRefresh(30);

  // Rafraîchissement proactif, avec une marge large (90s), vérifié toutes
  // les 20s — élimine la course ci-dessus au lieu de simplement réduire sa
  // fenêtre : même avec un onglet en arrière-plan (throttling navigateur
  // limitant au pire à ~1 vérification/minute), il reste une marge
  // confortable avant l'expiration réelle.
  if (!proactiveRefreshInterval) {
    proactiveRefreshInterval = setInterval(() => doTokenRefresh(90), 20000);
  }
};

const onTokenRefresh = (callback: () => void): (() => void) => {
  keycloak.onAuthRefreshSuccess = callback;
  return () => {
    if (keycloak.onAuthRefreshSuccess === callback) {
      keycloak.onAuthRefreshSuccess = undefined;
    }
  };
};

function base64UrlEncode(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return base64UrlEncode(array.buffer);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(digest);
}

export interface Pkce { state: string; verifier: string; challenge: string }

export async function newPkce(): Promise<Pkce> {
  const verifier = generateCodeVerifier();
  return { state: crypto.randomUUID(), verifier, challenge: await generateCodeChallenge(verifier) };
}

/** Adresse de connexion Keycloak (code + PKCE) pour un client du realm. */
export function keycloakAuthUrl(clientId: string, redirectUri: string, pkce: Pkce, extra: Record<string, string> = {}): string {
  return `${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/auth?` + new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid', state: pkce.state,
    code_challenge: pkce.challenge, code_challenge_method: 'S256', ...extra,
  }).toString();
}

/** Échange un code ou un jeton de renouvellement auprès de Keycloak ; `null` en cas de refus. */
export async function exchangeKeycloakTokens(clientId: string, params: Record<string, string>): Promise<{ token: string; refreshToken?: string } | null> {
  const res = await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });
  if (!res.ok) {
    console.error('[Keycloak] Échange de jeton refusé', res.status);
    return null;
  }
  const tokens = await res.json();
  return { token: tokens.access_token, refreshToken: tokens.refresh_token };
}

const LOGIN_FLOW_TIMEOUT_MS = 5 * 60 * 1000;

interface LoginTokens { token?: string; refreshToken?: string; failure?: LoginFailure }

async function nativeLogin(clientId = KC_CLIENT_ID, extraAuthParams?: Record<string, string>): Promise<LoginTokens> {
  const redirectUri = 'fr.silvercore.synco://callback';
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = crypto.randomUUID();

  let resolveDeepLink!: (back: LoginReturn) => void;
  const deepLinkArrived = new Promise<LoginReturn>((resolve) => {
    resolveDeepLink = resolve;
  });

  const listenerHandle = await CapApp.addListener('appUrlOpen', async (data: URLOpenListenerEvent) => {
    // Un lien qui ne répond pas à cette demande est ignoré, pas rejeté : la vraie réponse peut encore arriver.
    const back = parseLoginReturn(data.url, state);
    if (!back) return;
    // Android : le deep link ramène déjà l'app au premier plan, et
    // Browser.close() de @capacitor/browser y recrée BrowserControllerActivity,
    // qui rejoue le dernier open() : l'URL de login se rouvrait dans le
    // navigateur par-dessus l'app, page blanche. Sur iOS, le
    // SFSafariViewController doit bien être fermé.
    if (Capacitor.getPlatform() === 'ios') await Browser.close().catch(() => {});
    resolveDeepLink(back);
  });

  const authUrl = `${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/auth`
    + `?client_id=${encodeURIComponent(clientId)}`
    + `&redirect_uri=${encodeURIComponent(redirectUri)}`
    + `&response_type=code&scope=openid&state=${state}`
    + `&code_challenge=${codeChallenge}&code_challenge_method=S256`
    + Object.entries(extraAuthParams ?? {}).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('');

  await Browser.open({ url: authUrl });
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), LOGIN_FLOW_TIMEOUT_MS));
  const back = await Promise.race([deepLinkArrived, timeout]);
  await listenerHandle.remove();
  if (!back) return { failure: 'timeout' };
  if ('error' in back) {
    console.error('[Keycloak] Connexion refusée:', back.error);
    return { failure: 'denied' };
  }
  const { code } = back;

  const tokenRes = await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    console.error('[Keycloak] Échange code échoué:', await tokenRes.text());
    return { failure: 'exchange' };
  }
  const tokens = await tokenRes.json();
  return { token: tokens.access_token, refreshToken: tokens.refresh_token };
}

/** `signal` : l'utilisateur abandonne depuis l'écran de connexion ; le retour du navigateur sera alors ignoré. */
async function tauriLogin(signal?: AbortSignal, extraAuthParams?: Record<string, string>, clientId = KC_CLIENT_ID): Promise<LoginTokens> {
  if (signal?.aborted) return {};
  const redirectUri = 'fr.silvercore.synco://callback';
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = await generateCodeChallenge(codeVerifier);
  const state = crypto.randomUUID();

  let resolveDeepLink!: (back: LoginReturn) => void;
  const deepLinkArrived = new Promise<LoginReturn>((resolve) => {
    resolveDeepLink = resolve;
  });

  const unlistenOpenUrl = await onOpenUrl((urls: string[]) => {
    const url = urls[0];
    const back = url ? parseLoginReturn(url, state) : null;
    if (back) resolveDeepLink(back);
  });

  const unlistenSingleInstance = await listen('single-instance', (event: any) => {
    const args = event.payload as string[];
    const urlArg = args.find((a: string) => a.startsWith(redirectUri));
    const back = urlArg ? parseLoginReturn(urlArg, state) : null;
    if (back) resolveDeepLink(back);
  });

  const authUrl = `${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/auth`
    + `?client_id=${encodeURIComponent(clientId)}`
    + `&redirect_uri=${encodeURIComponent(redirectUri)}`
    + `&response_type=code&scope=openid&state=${state}`
    + `&code_challenge=${codeChallenge}&code_challenge_method=S256`
    + Object.entries(extraAuthParams ?? {}).map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('');

  await invoke('open_external_url', { url: authUrl });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LOGIN_FLOW_TIMEOUT_MS); });
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<null>((resolve) => { onAbort = () => resolve(null); signal?.addEventListener('abort', onAbort, { once: true }); });
  const back = await Promise.race([deepLinkArrived, timeout, aborted]);
  clearTimeout(timer);
  if (onAbort) signal?.removeEventListener('abort', onAbort);
  // Après annulation, un retour tardif du navigateur ne trouve plus personne à l'écoute : il est ignoré.
  unlistenSingleInstance();
  unlistenOpenUrl();
  if (signal?.aborted) return {};
  if (!back) return { failure: 'timeout' };
  if ('error' in back) {
    console.error('[Keycloak] Connexion refusée:', back.error);
    return { failure: 'denied' };
  }
  const { code } = back;

  // fetch de la WebView : il faut KC_URL dans connect-src (CSP de tauri.conf.json) ET l'origine de l'app
  // (tauri://localhost, http://tauri.localhost sous Windows) dans les « Web origins » du client Keycloak.
  // Sans elle, Keycloak répond 403 « Invalid origin » alors que la connexion a réussi dans le navigateur.
  const tokenRes = await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
  });

  if (!tokenRes.ok) {
    console.error('[Keycloak] Échange code Tauri échoué:', tokenRes.status, await tokenRes.text());
    return { failure: 'exchange' };
  }
  const tokens = await tokenRes.json();
  return { token: tokens.access_token, refreshToken: tokens.refresh_token };
}

// keycloak-js#init() ne fait quoi que ce soit que si `token` ET
// `refreshToken` sont tous deux fournis (sinon la branche entière est
// sautée, authenticated reste faux) — passer seulement un refreshToken ne
// suffit donc pas à restaurer une session. On échange nous-mêmes le refresh
// token contre un jeton d'accès frais, comme tauriLogin()/nativeLogin() le
// font déjà pour le code d'autorisation (audit FC9 : seul le refresh token
// est désormais relu depuis le stockage persistant, jamais le jeton d'accès).
async function exchangeRefreshToken(refreshToken: string): Promise<{ token?: string; refreshToken?: string }> {
  try {
    const tokenRes = await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: KC_CLIENT_ID,
        refresh_token: refreshToken,
      }),
    });
    if (!tokenRes.ok) return {};
    const tokens = await tokenRes.json();
    return { token: tokens.access_token, refreshToken: tokens.refresh_token };
  } catch (error) {
    console.error('[Keycloak] Échec du renouvellement du refresh token', error);
    return {};
  }
}

/**
 * Ouvre le navigateur système pour se connecter à Keycloak, puis termine
 * l'initialisation du client keycloak-js avec les tokens obtenus.
 * Doit être déclenché depuis une interaction utilisateur (clic bouton) —
 * on ne veut pas ouvrir un onglet de navigateur sans action explicite.
 * `null` : connecté, ou abandonné par `signal` (l'appelant le sait). Sinon, la raison de l'échec.
 */
async function loginWithSystemBrowser(signal?: AbortSignal): Promise<LoginFailure | null> {
  try {
    const redirectUri = 'fr.silvercore.synco://callback';
    const fresh = await tauriLogin(signal);
    if (signal?.aborted) return null;
    if (!fresh.token) return fresh.failure ?? 'exchange';

    const authenticated = await keycloak.init({
      checkLoginIframe: false,
      redirectUri,
      responseMode: 'query',
      token: fresh.token,
      refreshToken: fresh.refreshToken,
    });

    if (authenticated) {
      if (keycloak.refreshToken) await saveRefreshToken(keycloak.refreshToken);
      const userInfo: any = await keycloak.loadUserInfo();
      localStorage.setItem('userId', userInfo.sub);
      setupTokenRefresh();
    }
    return authenticated ? null : 'exchange';
  } catch (error) {
    console.error("[Keycloak] Échec de la connexion via le navigateur système", error);
    return 'exchange';
  }
}

/**
 * Reconnexion Keycloak forcée (`prompt=login`) pour une action sensible (R11, PC167) : renvoie un jeton d'accès
 * FRAIS (auth_time récent), à utiliser pour cette seule requête. La session de l'app n'est pas modifiée.
 * Seulement l'app de bureau (flux navigateur système) : c'est la seule plateforme au coffre sans interaction
 * (trousseau du système). Ailleurs, `null` : l'appelant refuse l'action.
 */
async function reauthenticateForAction(signal?: AbortSignal): Promise<string | null> {
  if (!isTauriPlatform()) return null;
  const fresh = await tauriLogin(signal, { prompt: 'login' });
  return fresh.token ?? null;
}

/** Bureau et mobile : jetons d'un AUTRE client du realm, par le navigateur du système. La session de l'app ne change pas. */
export async function loginClientInSystemBrowser(clientId: string, extra: Record<string, string>): Promise<{ token: string; refreshToken?: string } | null> {
  const fresh = isTauriPlatform() ? await tauriLogin(undefined, extra, clientId) : await nativeLogin(clientId, extra);
  return fresh.token ? { token: fresh.token, refreshToken: fresh.refreshToken } : null;
}

// Clés propres à l'utilisateur : tout ce qui révèle son activité ou permet
// de reprendre sa session. Les préférences purement visuelles (thème...)
// peuvent rester pour la prochaine personne sur ce poste.
const USER_SCOPED_PREFIXES = ['kc_', 'lastRead_', 'agenda-hidden-', 'task-filters', 'draft_'];
const USER_SCOPED_KEYS = ['userId', 'lastOpenedOrgId', 'fcm-device-id', 'pinrec-proof-refused'];

/**
 * Déconnexion complète : révoque la session côté Keycloak SANS afficher le
 * moindre écran Keycloak (POST back-channel avec le refresh token — règle
 * projet « zéro parcours Keycloak visible »), puis purge tout le stockage
 * local qui permettrait de reprendre la session.
 *
 * `keycloak.logout()` seul laissait kc_token/kc_refreshToken en clair dans
 * localStorage sur Tauri/Capacitor (et depuis FC9, aurait laissé le refresh
 * token dans le coffre sécurisé) : la session suivante sur le même poste la
 * reprenait silencieusement (audit FX3).
 */
async function logoutEverywhere(): Promise<void> {
  // Avant toute purge : la suppression du token push sur synco_api a encore besoin de la session.
  await import('./nativePush').then((m) => m.stopNativePush()).catch(() => {});

  const refreshToken = keycloak.refreshToken ?? (await loadRefreshToken().catch(() => undefined));
  if (refreshToken) {
    await fetch(`${KC_URL}/realms/${KC_REALM}/protocol/openid-connect/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: KC_CLIENT_ID, refresh_token: refreshToken }),
    }).catch(() => {});
  }

  await clearTokens();

  try {
    for (const key of Object.keys(localStorage)) {
      if (USER_SCOPED_KEYS.includes(key) || USER_SCOPED_PREFIXES.some((p) => key.startsWith(p))) {
        localStorage.removeItem(key);
      }
    }
  } catch { /* localStorage indisponible */ }

  try { sessionStorage.clear(); } catch { /* indisponible */ }

  // idb-keyval porte l'épinglage TOFU des clés publiques des correspondants
  // (keyTrust.ts) : le purger impose une nouvelle vérification au prochain
  // login, ce qui est le comportement attendu sur un appareil partagé.
  try {
    const { clear } = await import('idb-keyval');
    await clear();
  } catch { /* idb-keyval indisponible ou vide */ }

  // Vide aussi la clé privée et tous les caches de clés de salon/espace/DM/
  // session IA en mémoire (audit FC10) — sans ça, une session restaurée par
  // erreur sur ce même onglet retrouverait des clés déjà déverrouillées.
  lockSecurity();

  keycloak.clearToken();
  window.location.replace('/');
}

const initKC = async () => {
  try {
    if (isTauriPlatform()) {
      const redirectUri = 'fr.silvercore.synco://callback';
      // Plus de jeton d'accès persisté : seul le refresh token est relu
      // depuis le coffre sécurisé (keyring, via secure_store_get), puis
      // échangé contre un jeton d'accès frais avant d'initialiser
      // keycloak-js avec les deux (audit FC9).
      const cachedRefreshToken = await loadRefreshToken();
      if (!cachedRefreshToken) {
        // Pas de session valide en cache : on laisse l'UI proposer à
        // l'utilisateur de se connecter (bouton -> loginWithSystemBrowser),
        // plutôt que d'ouvrir un onglet de navigateur sans action de sa part.
        return false;
      }

      const fresh = await exchangeRefreshToken(cachedRefreshToken);
      if (!fresh.token || !fresh.refreshToken) {
        // Refresh token expiré/révoqué côté Keycloak (session SSO terminée) :
        // on purge le coffre plutôt que de laisser une valeur morte dessus.
        await clearTokens();
        return false;
      }

      const authenticated = await keycloak.init({
        checkLoginIframe: false,
        redirectUri,
        responseMode: 'query',
        token: fresh.token,
        refreshToken: fresh.refreshToken,
      });

      if (authenticated) {
        if (keycloak.refreshToken) await saveRefreshToken(keycloak.refreshToken);
        const userInfo: any = await keycloak.loadUserInfo();
        localStorage.setItem('userId', userInfo.sub);
        setupTokenRefresh();
      }
      return authenticated;
    }

    if (Capacitor.isNativePlatform()) {
      const redirectUri = 'fr.silvercore.synco://callback';
      // Plus de jeton d'accès persisté (audit FC9) : on tente d'abord un
      // échange silencieux du refresh token gardé dans le Keychain/Android
      // Keystore, et on ne retombe sur l'ouverture interactive du navigateur
      // (nativeLogin) que si aucun refresh token n'est disponible ou qu'il a
      // été révoqué/a expiré côté Keycloak.
      const cachedRefreshToken = await loadRefreshToken();
      let token: string | undefined;
      let refreshToken: string | undefined;
      if (cachedRefreshToken) {
        const fresh = await exchangeRefreshToken(cachedRefreshToken);
        token = fresh.token;
        refreshToken = fresh.refreshToken;
        if (!token) await clearTokens();
      }

      if (!token) {
        const fresh = await nativeLogin();
        token = fresh.token;
        refreshToken = fresh.refreshToken;
      }

      const authenticated = await keycloak.init({
        checkLoginIframe: false,
        redirectUri,
        responseMode: 'query',
        token,
        refreshToken,
      });

      if (authenticated) {
        if (keycloak.refreshToken) await saveRefreshToken(keycloak.refreshToken);
        const userInfo: any = await keycloak.loadUserInfo();
        localStorage.setItem('userId', userInfo.sub);
        setupTokenRefresh();
      }
      return authenticated;
    }

    // --- web ---
    const authenticated = await keycloak.init({
      onLoad: 'login-required',
      silentCheckSsoRedirectUri: window.location.origin + '/silent-check-sso.html',
      pkceMethod: 'S256',
      checkLoginIframe: false,
    });

    if (authenticated) {
      const userInfo: any = await keycloak.loadUserInfo();
      window.localStorage.setItem('userId', userInfo.sub);
      setupTokenRefresh();
    }
    return authenticated;
  } catch (error) {
    console.error("[Keycloak] Erreur d'initialisation Keycloak", error);
    return false;
  }
};

export { initKC, reauthenticateForAction, setupTokenRefresh, onTokenRefresh, isTauriPlatform, loginWithSystemBrowser, logoutEverywhere };