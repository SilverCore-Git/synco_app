/**
 * Branchement du vérificateur d'auteur `rt1:` (12 §4.3, 03 §10 ; L15-rt) sur `setRt1AuthorVerifier` au démarrage de
 * l'app, avec les dépendances réelles du service runtime (créées à la première vérification, jamais à l'import).
 * Le même vérificateur de délégations (mandat + certificat, en cache) sert à `runtimeAuthoredMessages`.
 */
import { setRt1AuthorVerifier, type Rt1AuthorVerifier } from '@/assets/utils/messageAuth';
import { setRt1EnvelopeVerifier, type Rt1EnvelopeVerifier } from '@/assets/utils/keyVersions';
import { rt1Verdict, verifyRt1Envelope, type Rt1KeyContext } from '@/assets/utils/runtimeDelegation';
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

/**
 * Enveloppe d'une clé de salon créée par le runtime : délégation d'un MEMBRE du salon, mandat et certificat vérifiés
 * (étapes 1 à 3 de rt1MessageVerifier.ts), enveloppe signée par la `csk` du certificat, politique `rt1` respectée.
 */
export function createRt1EnvelopeVerifier(checker: Checker, orgId: () => string | null, production: boolean): Rt1EnvelopeVerifier {
    return async ({ delegationId, ctx, version, rawKey, commitment, signature, memberIds }) => {
        const org = orgId();
        if (!org || !ctx.startsWith('thread:')) return false;
        const d = await checker(org, delegationId);
        if (!d || !memberIds.includes(d.userId)) return false;
        if (rt1Verdict(d.mandate, true, production) !== 'verified') return false;
        await verifyRt1Envelope(d.csk, rawKey, { ctx: ctx as Rt1KeyContext, version, commitment, signature }, delegationId);
        return true;
    };
}

/** À appeler une fois au démarrage (main.ts). */
export function installRt1EnvelopeVerifier(): void {
    let verifier: Rt1EnvelopeVerifier | null = null;
    setRt1EnvelopeVerifier(async (input) => {
        if (!verifier) {
            const { runtimeDeps } = await import('@/services/aiRuntimeUi');
            verifier = createRt1EnvelopeVerifier(rt1DelegationChecker(runtimeDeps()), () => openedOrg.value?.id ?? null, import.meta.env.PROD === true);
        }
        return verifier(input);
    });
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
