/** Retour de Keycloak vers l'application (fr.silvercore.synco://callback), sur bureau et mobile. */
export type LoginReturn = { code: string } | { error: string };

/**
 * Pourquoi une connexion n'a pas abouti :
 * - `timeout` : le navigateur n'est jamais revenu ;
 * - `denied` : Keycloak est revenu avec une erreur (page de connexion expirée, accès refusé…) ;
 * - `exchange` : le navigateur a connecté l'utilisateur, mais Keycloak refuse de donner la session à
 *   l'application (code périmé, origine de l'application absente des « Web origins » du client…).
 */
export type LoginFailure = 'timeout' | 'denied' | 'exchange';

/**
 * Lit un lien reçu pendant une connexion. `null` : ce lien n'est pas la réponse attendue, il est ignoré.
 *
 * `state` doit être celui de la demande en cours, y compris pour une erreur : un lien
 * fr.silvercore.synco://callback venu d'ailleurs (notification, autre app, lien ouvert par l'utilisateur) ne doit
 * ni injecter un code d'autorisation dans la session (CSRF OAuth, audit FX9), ni interrompre la connexion.
 */
export function parseLoginReturn(url: string, expectedState: string): LoginReturn | null {
    let params: URLSearchParams;
    try {
        params = new URL(url).searchParams;
    } catch {
        return null;
    }
    if (!expectedState || params.get('state') !== expectedState) return null;
    const code = params.get('code');
    if (code) return { code };
    const error = params.get('error');
    return error ? { error } : null;
}
