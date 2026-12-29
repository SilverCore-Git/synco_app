import { keycloak } from "../keycloak";
import { Capacitor } from "@capacitor/core";
import { reportApiFailure, reportApiSuccess } from "@/composables/useApiHealth";
import { reportRateLimited } from "@/composables/useRateLimit";
import { setBanned } from "@/composables/useBanStatus";
import { shouldShowRateLimitOverlay } from "./rateLimitPolicy";
import { setOrgBanned } from "@/composables/useOrgBanStatus";
import { noteAppRefusal } from "@/composables/useMinAppVersion";

// Un compte banni reçoit un 403 portant ce code sur CHAQUE route de l'API
// (banMiddleware côté synco_api). On le détecte ici, au seul endroit par
// lequel passent toutes les requêtes, plutôt que dans chaque appelant.
//
// Une organisation bannie reçoit le même traitement avec le code
// `ORG_BANNED` (orgBanMiddleware), mais uniquement sur les routes dont l'URL
// porte directement :orgId (ouvrir l'organisation, ses réglages...) : c'est
// par cette route (GET /api/orgs/:orgId à l'ouverture) que le bannissement
// est appris, ce qui suffit à couvrir le cas pratique.
const detectBan = async (response: Response): Promise<boolean> => {
    if (response.status !== 403) return false;
    try {
        // clone() : le corps doit rester intact pour l'appelant, qui fera
        // presque toujours son propre .json() sur cette même réponse.
        const body = await response.clone().json();
        if (body?.code === 'ACCOUNT_BANNED') {
            setBanned({ reason: body.reason ?? null, bannedAt: body.bannedAt ?? null });
            return true;
        }
        if (body?.code === 'ORG_BANNED' && body?.orgId) {
            setOrgBanned(body.orgId, { reason: body.reason ?? null, bannedAt: body.bannedAt ?? null });
            return true;
        }
        return false;
    } catch {
        return false;
    }
};

export default async function sfetch(url: string, arg?: any, retryCount = 0): Promise<Response> {
    // authToken : jeton à utiliser pour CETTE requête à la place de celui de la session (réauthentification récente, R11).
    const { localRateLimit: _localRateLimit, authToken, ...fetchArg } = arg ?? {};
    const headers: Record<string, string> = { ...fetchArg.headers };

    if (keycloak.authenticated && !authToken) {
        try {
            await keycloak.updateToken(60);
        } catch (error) {
            console.error('[sfetch] Failed to refresh token:', error);
            const redirectUri = Capacitor.isNativePlatform()
              ? 'fr.silvercore.synco://callback'
              : window.location.origin;
            keycloak.login({ redirectUri });
        }
    }

    if (typeof authToken === 'string' && authToken !== '') {
        headers['Authorization'] = `Bearer ${authToken}`;
    } else if (keycloak.token) {
        headers['Authorization'] = `Bearer ${keycloak.token}`;
    }

    // Version de l'app : l'API refuse une app trop ancienne (426, D59).
    headers['X-Synco-App-Version'] = __APP_BUILD__.version;

    if (arg?.body instanceof FormData) {
        delete headers['Content-Type'];
    } else {
        if (!headers['Content-Type']) {
            headers['Content-Type'] = 'application/json';
        }
    }

    let response: Response;
    try {
        response = await fetch(`${import.meta.env.VITE_API_URL}${url}`, {
            ...fetchArg,
            method: arg?.method || 'GET',
            headers,
            credentials: 'include'
        });
    } catch (error: any) {
        // Une requête annulée (changement de vue, nouvelle recherche...)
        // n'est pas une coupure serveur — seule une vraie erreur réseau
        // (y compris un 502 sans en-tête CORS, qui ressort côté navigateur
        // comme une TypeError opaque) doit déclencher la bannière.
        if (error?.name !== 'AbortError') {
            reportApiFailure();
        }
        throw error;
    }

    // 502/503/504 = la passerelle ne peut pas joindre le backend, contrairement
    // à un 4xx applicatif qui prouve au contraire que le serveur a bien répondu.
    if (response.status === 502 || response.status === 503 || response.status === 504) {
        reportApiFailure();
    } else {
        reportApiSuccess();
    }

    // App trop ancienne : l'écran de mise à jour remplace l'app, rejouer la requête ne servirait à rien.
    if (response.status === 426 && noteAppRefusal(await response.clone().json().catch(() => null))) {
        return response;
    }

    // 429 : quota de requêtes dépassé côté API. On bloque l'UI avec un
    // décompte plutôt que de laisser les appelants en chargement infini.
    // /pin/unlock est exclu : son 429 est un verrouillage de PIN, déjà géré
    // par l'écran de PIN avec son propre décompte (retryAfterSeconds).
    if (shouldShowRateLimitOverlay(response.status, url, arg)) {
        reportRateLimited(response.headers.get('Retry-After'));
        return response;
    }

    // Vérifié avant le rafraîchissement de jeton ci-dessous : un 403 de
    // bannissement n'est pas un problème de jeton, le rejouer ne ferait que
    // doubler les requêtes — et un échec de refresh renverrait l'utilisateur
    // en boucle sur l'écran de connexion Keycloak au lieu de l'écran de
    // bannissement.
    if (await detectBan(response)) {
        return response;
    }

    if ((response.status === 401 || response.status === 403) && retryCount < 1 && keycloak.authenticated && !authToken) {
        console.log('[sfetch] Token rejected by server. Forcing token refresh...');
        try {
            await keycloak.updateToken(-1);
            return await sfetch(url, arg, retryCount + 1);
        } catch (error) {
            console.error('[sfetch] Failed to force refresh token', error);
        }
    }

    return response;
}