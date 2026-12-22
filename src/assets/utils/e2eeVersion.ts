/**
 * Version E2EE d'un compte, calculée sans aucun secret (décision D9 de la spécification v5).
 *
 * Pas de format de stockage `v5:` : la version se lit sur le préfixe de `pinSalt` et sur le type
 * des clés publiques servies. Fichier identique dans synco_app (src/assets/utils/e2eeVersion.ts) et
 * synco_api (src/utils/e2eeVersion.ts), avec le même jeu de cas (e2ee-version.json).
 *
 * - `none`   : pas d'E2EE configuré (pas de pinSalt) ;
 * - `legacy` : pinSalt sans préfixe (PBKDF2 historique) ;
 * - `v2`, `v3` : préfixes `v2:` et `v3:` ;
 * - `v4`     : préfixe `v4:` (clé de compte AK, appareils) ;
 * - `v5`     : préfixe `v4:` + clé de chiffrement ML-KEM-1024 + clé de signature ML-DSA-87.
 *
 * Un compte `v4:` dont une seule des deux clés est post-quantique (état qui ne doit pas exister)
 * reste `v4` : seul un compte entièrement post-quantique est `v5`. Volontairement sans dépendance
 * et sans validation des octets : la fonction sert aussi à classer des listes paginées côté API.
 */

export type E2eeVersion = 'none' | 'legacy' | 'v2' | 'v3' | 'v4' | 'v5';

const parse = (key: unknown): Record<string, unknown> | null => {
    if (key && typeof key === 'object' && !Array.isArray(key)) return key as Record<string, unknown>;
    if (typeof key !== 'string' || !key.startsWith('{')) return null;
    try {
        const k = JSON.parse(key);
        return k && typeof k === 'object' && !Array.isArray(k) ? k : null;
    } catch {
        return null;
    }
};

const isAkp = (key: unknown, alg: string): boolean => {
    const k = parse(key);
    return !!k && k.kty === 'AKP' && k.alg === alg && typeof k.pub === 'string';
};

export function e2eeVersionOf(pinSalt: string | null | undefined, publicKey: unknown, publicSignKey: unknown): E2eeVersion {
    if (typeof pinSalt !== 'string' || pinSalt.length === 0) return 'none';
    if (pinSalt.startsWith('v4:')) {
        return isAkp(publicKey, 'ML-KEM-1024') && isAkp(publicSignKey, 'ML-DSA-87') ? 'v5' : 'v4';
    }
    if (pinSalt.startsWith('v3:')) return 'v3';
    if (pinSalt.startsWith('v2:')) return 'v2';
    return 'legacy';
}
