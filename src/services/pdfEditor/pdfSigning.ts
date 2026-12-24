import {
    httpRevocationSource, httpTimestampAuthority, remoteSigner, signaturePlugin,
    type CmsSigner, type FormFieldRef, type SignatureCapability, type SignFieldResult,
} from '@embedpdf/vue/signature';
import { signatureTrust } from './signatureTrust';

/**
 * Signature électronique d'un PDF dans le navigateur (synco_api vibe/features/E_SIGNATURE_FEATURE.md).
 * Commun à l'éditeur de l'app (signature directe) et à la page share.synco.one (signature par lien).
 *
 *   1. toutes les zones à signer sauf une reçoivent le dessin (apparence seule) ;
 *   2. la dernière est signée en PAdES : le moteur calcule l'empreinte, le cachet Synco la signe
 *      côté API (`seal`), le jeton d'horodatage d'une TSA européenne est vérifié contre les ancres
 *      épinglées, puis données de validation (DSS) et horodatage de document : PAdES-B-LTA ;
 *   3. le PDF signé (une révision de plus) est enregistré par l'appelant.
 *
 * Le serveur ne reçoit que l'empreinte. Le CMS qu'il rend est contrôlé contre ce qui a été préparé
 * avant d'entrer dans le document.
 */

export type SealHash = 'sha256' | 'sha384' | 'sha512';

/** L'API qui scelle une empreinte : rend le CMS. */
export type SealCall = (digest: Uint8Array, algorithm: SealHash) => Promise<Uint8Array>;

export interface SignatureRoutes {
    /** Relais RFC 3161 de l'API. */
    timestampUrl: string;
    /** Relais OCSP/CRL de l'API. */
    revocationUrl: string;
    /** `fetch` qui porte l'authentification (jeton Keycloak, ou preuve de la demande). */
    fetch: typeof globalThis.fetch;
}

/** Réglages du plugin de signature : horodatage, long terme, ancres. La clé est donnée à chaque signature. */
export function syncoSignaturePlugin(routes: SignatureRoutes) {
    return signaturePlugin({
        mode: 'ask',
        signingKey: null,
        timestampAuthority: httpTimestampAuthority({ url: routes.timestampUrl, fetch: routes.fetch, timeoutMs: 20_000 }),
        revocation: httpRevocationSource({ url: routes.revocationUrl, fetch: routes.fetch }),
        documentTimestamp: true,
        trust: signatureTrust(),
        allowCertify: true,
    });
}

/** La clé : le cachet Synco, derrière l'API. */
export function sealSigner(seal: SealCall, maxCmsBytes: number): CmsSigner {
    return remoteSigner({
        maxCmsBytes,
        sign: async ({ digest, algorithm, subFilter }) => {
            // PAdES seulement : jamais d'horodatage par cette clé, jamais de PKCS#7 « adbe ».
            if (subFilter !== 'ETSI.CAdES.detached') throw new Error('Signature PAdES attendue.');
            return seal(digest, algorithm);
        },
    });
}

export interface SignFieldsInput {
    /** Zones à signer, dans l'ordre du document. La dernière porte la signature cryptographique. */
    fields: readonly FormFieldRef[];
    /** Le dessin du signataire, en PNG. */
    mark: Uint8Array;
    signerName: string;
    reason: string;
    signingKey: CmsSigner;
    /**
     * Première signature d'un document : certification DocMDP P=2 (remplir des formulaires et
     * signer restent permis, rien d'autre).
     */
    certify: boolean;
}

export async function signFields(signature: SignatureCapability, input: SignFieldsInput): Promise<SignFieldResult> {
    const last = input.fields[input.fields.length - 1];
    if (!last) throw new Error('Aucune zone de signature.');
    const mark = { source: { data: input.mark, mimeType: 'image/png' } };
    for (const field of input.fields.slice(0, -1)) await signature.fillField(field, mark);
    return signature.sign({
        field: last,
        mark,
        signingKey: input.signingKey,
        signer: { name: input.signerName, reason: input.reason },
        ...(input.certify ? { certify: { permission: 2 as const } } : {}),
    });
}

/** Message lisible pour une signature refusée par le moteur, la TSA ou l'API. */
export function signingErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error ?? '');
    if (/authority|timestamp|horodat/i.test(message)) return "L'horodatage n'a pas pu être obtenu : réessayez dans un instant.";
    if (/whole-revision|revision|chain/i.test(message)) return "Ce PDF ne peut pas être signé : sa structure est irrégulière. Réenregistrez-le depuis son logiciel d'origine.";
    if (/429|tentatives/i.test(message)) return 'Trop de tentatives de signature pour ce document.';
    return "La signature n'a pas pu être faite.";
}
