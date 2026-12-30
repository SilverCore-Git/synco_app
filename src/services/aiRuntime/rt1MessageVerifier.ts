/**
 * Auteur `rt1:<delegationId>` d'un message de salon `m3` écrit par le runtime en mode autonome
 * (synco_ai_runtime/docs/plan/12 §4.3 ; 03 §10, étapes 1 à 3 ; L15-rt). Branché sur `setRt1AuthorVerifier`
 * (messageAuth.ts) : SANS lui, tout `m3` `rt1:` reste `invalid` (masqué).
 *
 * Contrôles, dans l'ordre (tout écart : `invalid`) :
 *   1. mandat de la délégation servi par `GET …/ai/runtime/delegations/:d/mandate` : forme stricte,
 *      `delegationId` = celui de l'auteur, `userId` = expéditeur du message, `orgId` = org du salon ;
 *   2. certificat du runtime du mandat (01 §6.3 étapes 1 et 3, hors ligne) : forme, même org, même runtime, signé
 *      par une clé de l'admin signataire au résultat `trusted` ; empreinte `fprHex` RECALCULÉE depuis ses clés ;
 *   3. mandat vérifié avec les clés de signature de l'expéditeur (`verifyWithSignKeys`, `trusted`), en reconstruisant
 *      les octets v1, v2 ou v3 (E2EE v5, D41) avec `fprHex` et le `wrapHash` servi ;
 *   4. signature du message vérifiée avec la `csk` du certificat sur les octets `synco-sig-v2|thread|…|td` (la
 *      déclaration du texte est couverte : l'ôter casse la signature) ;
 *   5. règle de `rt1Policy` (12 §10.2) : v2 `auto` → `verified` ; v2 `plan` → `invalid` ; v1 → `unsigned` hors
 *      production seulement (avertissement), `invalid` en production.
 * Un mandat expiré ou révoqué depuis reste valable pour un message écrit pendant sa validité (aucune date contrôlée).
 * Limite assumée : la vérification est HORS LIGNE ; le statut ACTUEL d'admin du signataire du certificat (01 §6.3
 * étape 2, parole de l'API) n'est pas recontrôlé.
 */
import type { Rt1AuthorVerifier } from '@/assets/utils/messageAuth';
import { isRt1Author, parseM3Iv, threadSignedV3 } from '@/assets/utils/agentMessage';
import { cskVerify, fromB64, isValidId, RT_MESSAGE_DOMAIN, runtimeCertBytes, runtimeFingerprint, toHex, verifyRuntimeCertificate, type RuntimeCertificate } from '@/assets/utils/runtimeCert';
import { rt1Verdict, verifyMandateVersionedOfflineFromWrapHash, type DelegationContext, type VerifiedMandate } from '@/assets/utils/runtimeDelegation';
import type { SignatureTrust } from '@/assets/utils/keyTrust';
import type { ApiPort, SignTrustPort } from './ports';
import { readCertificate } from './runtimeTrust';

export interface Rt1VerifierDeps {
    api: ApiPort;
    signTrust: SignTrustPort;
    /** Clé publique de signature servie pour ce membre de l'org (annuaire local), `null` si inconnu. */
    signKeyOf(orgId: string, userId: string): string | null;
    /** Org d'un salon d'après l'annuaire local, quand le lecteur ne la fournit pas. */
    orgOfThread?(threadId: string): string | null;
    /** Build de production : un mandat v1 n'est jamais admis (12 §10.2). */
    production: boolean;
    allowDevHttp?: boolean;
}

/** Délégation dont le mandat et le certificat sont vérifiés (hors `csk` du message). */
export interface CheckedDelegation {
    delegationId: string;
    userId: string;
    orgId: string;
    runtimeId: string;
    mandate: VerifiedMandate;
    /** `csk` du certificat (JWK canonique). */
    csk: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const CACHE_MAX = 200;

/** Issue d'une vérification : `cache` seulement pour un verdict porté sur des données LUES (relecture I3). */
interface CheckOutcome { value: CheckedDelegation | null; cache: boolean }
const verdict = (value: CheckedDelegation | null): CheckOutcome => ({ value, cache: true });
/** Échec de transport, statut autre que 200/404, clé de signature indisponible : rien n'est retenu, on relira. */
const TRANSIENT: CheckOutcome = { value: null, cache: false };
/** Confiance d'une signature : `trusted`, verdict de refus sur données lues, ou indisponible (transitoire). */
type TrustRead = 'trusted' | 'refused' | 'unavailable';
const readTrust = (t: SignatureTrust): TrustRead => (t === 'trusted' ? 'trusted' : t === 'unknown' ? 'unavailable' : 'refused');

/**
 * Étapes 1 à 3 pour la délégation `delegationId` de l'org `orgId` ; `null` au moindre écart. Seuls les verdicts portés
 * sur des données LUES sont mis en cache (un mandat ne change pas ; un rechargement de l'app vide le cache) : mandat
 * `200` mal formé ou dont une signature est fausse, `404`. Jamais un échec de transport, un autre statut (`401`,
 * `5xx`…) ni une clé de signature indisponible : la vérification suivante relit (relecture I3).
 */
export function createDelegationChecker(deps: Rt1VerifierDeps): (orgId: string, delegationId: string) => Promise<CheckedDelegation | null> {
    const cache = new Map<string, Promise<CheckedDelegation | null>>();
    const check = async (orgId: string, delegationId: string): Promise<CheckOutcome> => {
        let res: Awaited<ReturnType<ApiPort['request']>>;
        try {
            res = await deps.api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}/ai/runtime/delegations/${encodeURIComponent(delegationId)}/mandate`);
        } catch {
            return TRANSIENT;
        }
        if (res.status === 404) return verdict(null);
        if (res.status !== 200) return TRANSIENT;
        const m = res.body;
        if (!isObj(m)) return verdict(null);
        if (m.delegationId !== delegationId || m.orgId !== orgId || typeof m.userId !== 'string' || !isValidId(m.userId)
            || typeof m.runtimeId !== 'string' || !isValidId(m.runtimeId) || m.scope !== 'org' || typeof m.iat !== 'number'
            || typeof m.exp !== 'number' || typeof m.wrapHash !== 'string' || typeof m.signature !== 'string') return verdict(null);
        // 2. Certificat du runtime du mandat, signé par l'admin (clé `trusted`), empreinte recalculée.
        const parsed = readCertificate(m.certificate);
        if (!parsed) return verdict(null);
        const cert: RuntimeCertificate = parsed.cert;
        if (cert.orgId !== orgId || cert.runtimeId !== m.runtimeId) return verdict(null);
        try {
            runtimeCertBytes(cert, { allowDevHttp: deps.allowDevHttp });
        } catch {
            return verdict(null);
        }
        let certTrust: TrustRead;
        try {
            certTrust = readTrust(await deps.signTrust.verify(cert.adminId, deps.signKeyOf(orgId, cert.adminId), jwk =>
                verifyRuntimeCertificate(jwk, cert, parsed.signature, { allowDevHttp: deps.allowDevHttp })));
        } catch {
            return TRANSIENT;
        }
        if (certTrust === 'unavailable') return TRANSIENT;
        if (certTrust !== 'trusted') return verdict(null);
        const fprHex = toHex(await runtimeFingerprint(cert.runtimeId, cert.keys));
        // 3. Mandat signé par l'utilisateur de la délégation (octets v1 ou v2 reconstruits).
        const userId = m.userId;
        const ctx: DelegationContext = { userId, orgId, runtimeId: m.runtimeId, delegationId, scope: 'org', iat: m.iat, exp: m.exp };
        const served = {
            mandateVersion: typeof m.version === 'number' ? m.version : undefined,
            mode: typeof m.mode === 'string' ? m.mode : undefined,
            ownerRsaSpkiHex: typeof m.ownerRsaSpkiHex === 'string' ? m.ownerRsaSpkiHex : undefined,
            ownerEncKeyFp: typeof m.ownerEncKeyFp === 'string' ? m.ownerEncKeyFp : undefined,
        };
        const out: { verified: VerifiedMandate | null } = { verified: null };
        const wrapHash = m.wrapHash;
        const signature = m.signature;
        let trust: TrustRead;
        try {
            trust = readTrust(await deps.signTrust.verify(userId, deps.signKeyOf(orgId, userId), async jwk => {
                try {
                    out.verified = await verifyMandateVersionedOfflineFromWrapHash(jwk, ctx, fprHex, wrapHash, signature, served);
                    return true;
                } catch {
                    return false;
                }
            }));
        } catch {
            return TRANSIENT;
        }
        if (trust === 'unavailable') return TRANSIENT;
        if (trust !== 'trusted' || !out.verified) return verdict(null);
        return verdict({ delegationId, userId, orgId, runtimeId: m.runtimeId, mandate: out.verified, csk: cert.keys.csk });
    };
    return (orgId, delegationId) => {
        const key = `${orgId}|${delegationId}`;
        let p = cache.get(key);
        if (!p) {
            if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
            const run = check(orgId, delegationId).catch((): CheckOutcome => TRANSIENT);
            const value = run.then(o => o.value);
            p = value;
            cache.set(key, value);
            // Appels simultanés partagés ; un résultat transitoire est oublié dès qu'il est rendu.
            void run.then(o => {
                if (!o.cache && cache.get(key) === value) cache.delete(key);
            });
        }
        return p;
    };
}

const dec = new TextDecoder('utf-8', { fatal: true });

/** Vérificateur de l'auteur `rt1:` à brancher sur `setRt1AuthorVerifier`. */
export function createRt1AuthorVerifier(deps: Rt1VerifierDeps, checker = createDelegationChecker(deps)): Rt1AuthorVerifier {
    return async ({ delegationId, senderId, threadId, signed, signature, orgId }) => {
        const org = orgId ?? deps.orgOfThread?.(threadId) ?? null;
        if (!org || !isValidId(delegationId)) return 'invalid';
        const d = await checker(org, delegationId);
        if (!d || d.userId !== senderId) return 'invalid';
        let bytes: string;
        try {
            bytes = dec.decode(signed);
        } catch {
            return 'invalid';
        }
        // csk EC (runtime v1) : ECDSA sans domaine ; csk ML-DSA-87 (runtime v2) : domaine `synco-e5-rt-message` (D44).
        const cskValid = await cskVerify(d.csk, bytes, signature, RT_MESSAGE_DOMAIN);
        const verdict = rt1Verdict(d.mandate, cskValid, deps.production);
        return verdict === 'verified' ? 'verified' : verdict === 'tofu_warning' ? 'unsigned' : 'invalid';
    };
}

/** Message visé tel que servi par `GET /api/messages/message/:id` (chiffré, jamais déchiffré ici). */
export interface ServedThreadMessage { threadId: string | null; senderId: string | null; content: string | null; iv: string | null }

/**
 * `runtimeAuthoredMessages` (12 §4.2) : messages visés par un `message.edit` dont l'en-tête `iv` signé est un `m3`
 * d'auteur `rt1:<d>`, `d` une délégation (mandat vérifié par la clé de l'utilisateur) du MÊME utilisateur vers CE
 * runtime dans CETTE org. Même règle que le worker (`authoredByRuntime` de l'API) et que le `409 not_agent_message`.
 * Le message passe par le vérificateur COMPLET (relecture M2) : mandat, certificat ET signature `csk` du message sur
 * ses octets `synco-sig-v2|thread|…|td` (verdict `verified` exigé) ; un en-tête `rt1:` recopié par le serveur sur un
 * autre chiffré n'en fait pas partie. Toute erreur de lecture : le message n'en fait pas partie (l'édition reste à
 * l'appareil).
 */
export async function resolveRuntimeAuthoredMessages(
    input: {
        orgId: string;
        userId: string;
        runtimeId: string | null;
        messageIds: readonly string[];
        fetchMessage(id: string): Promise<ServedThreadMessage | null>;
    },
    checker: (orgId: string, delegationId: string) => Promise<CheckedDelegation | null>,
    verify: Rt1AuthorVerifier,
): Promise<Set<string>> {
    const out = new Set<string>();
    if (!input.runtimeId) return out;
    for (const id of new Set(input.messageIds)) {
        try {
            const m = await input.fetchMessage(id);
            if (!m || m.senderId !== input.userId || !m.iv || !m.threadId || !m.content) continue;
            const p = parseM3Iv(m.iv);
            if (!isRt1Author(p.author) || !p.signature) continue;
            const delegationId = p.author.slice('rt1:'.length);
            const signed = threadSignedV3(m.threadId, m.senderId, p.clientMsgId, p.author, p.iv, m.content, p.rev, p.td);
            const auth = await verify({
                delegationId, senderId: m.senderId, threadId: m.threadId, orgId: input.orgId,
                signed: new TextEncoder().encode(signed), signature: fromB64(p.signature),
            });
            if (auth !== 'verified') continue;
            const d = await checker(input.orgId, delegationId);
            if (d && d.userId === input.userId && d.runtimeId === input.runtimeId) out.add(id);
        } catch {
            /* message illisible : appareil */
        }
    }
    return out;
}
