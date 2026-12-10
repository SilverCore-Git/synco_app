/**
 * Branchement du vérificateur d'auteur `rt1:` (12 §4.3, 03 §10 ; L15-rt) sur `setRt1AuthorVerifier` au démarrage de
 * l'app, avec les dépendances réelles du service runtime (créées à la première vérification, jamais à l'import).
 * Le même vérificateur de délégations (mandat + certificat, en cache) sert à `runtimeAuthoredMessages`.
 */
import { setRt1AuthorVerifier, type Rt1AuthorVerifier } from '@/assets/utils/messageAuth';
import { openedOrg } from '@/assets/var';
import type { AiRuntimeDeps } from './ports';
import { createDelegationChecker, createRt1AuthorVerifier, type CheckedDelegation, type Rt1VerifierDeps } from './rt1MessageVerifier';

type Checker = (orgId: string, delegationId: string) => Promise<CheckedDelegation | null>;
const checkers = new WeakMap<AiRuntimeDeps, Checker>();

export function rt1VerifierDeps(deps: AiRuntimeDeps): Rt1VerifierDeps {
    return {
        api: deps.api,
        signTrust: deps.signTrust,
        signKeyOf: (orgId, userId) => deps.directory.signKeyOf(orgId, userId),
        orgOfThread: (threadId) => {
            const org = openedOrg.value?.id;
            return org && deps.directory.hasThread(org, threadId) ? org : null;
        },
        production: import.meta.env.PROD === true,
        allowDevHttp: deps.allowDevHttp,
    };
}

/** Vérificateur de délégations partagé pour ces dépendances (cache commun aux messages et aux plans). */
export function rt1DelegationChecker(deps: AiRuntimeDeps): Checker {
    let c = checkers.get(deps);
    if (!c) {
        c = createDelegationChecker(rt1VerifierDeps(deps));
        checkers.set(deps, c);
    }
    return c;
}

/** À appeler une fois au démarrage (main.ts). */
export function installRt1AuthorVerifier(): void {
    let verifier: Rt1AuthorVerifier | null = null;
    setRt1AuthorVerifier(async (input) => {
        if (!verifier) {
            const { runtimeDeps } = await import('@/services/aiRuntimeUi');
            const deps = runtimeDeps();
            verifier = createRt1AuthorVerifier(rt1VerifierDeps(deps), rt1DelegationChecker(deps));
        }
        return verifier(input);
    });
}
