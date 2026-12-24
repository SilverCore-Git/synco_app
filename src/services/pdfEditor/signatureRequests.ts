import { unwrapFileKeyV3 } from '@/assets/utils/fileKeyV3';
import { getWorkspaceKey, getWorkspaceKeyAtVersion } from '@/assets/utils/workspaceCrypto';
import {
    buildSignUrl, deriveSignKeys, fileUidOf, newSignRequestId, newSignSecret, sealSignMeta, sha256Hex, signAuthHashOf,
    unwrapSignSecretFromSpace, wrapDekForSignature, wrapSignSecretForSpace,
} from '@/assets/utils/signCrypto';
import { SHARE_BASE_URL } from '@/services/shareLinks/manage';
import { SignatureApiError, signatureApi } from './signatureApi';

/**
 * Demandes de signature par lien public, côté créateur (E_SIGNATURE_FEATURE.md §3.2, §4).
 * Tout ce qui touche à une clé se passe ici : l'API reçoit la DEK sous KEK_sig, le secret sous la
 * clé d'espace et l'empreinte de AUTH_sig.
 */

export interface PreparedPdf {
    /** Le PDF tel qu'il vient d'être enregistré, zones comprises. */
    bytes: Uint8Array;
    blobId: string;
    encryptedFileKey: string;
    keyVersion: number;
    /** KEK qui emballe la DEK de cette version (clé d'espace). */
    kek: CryptoKey;
}

export interface CreateSignatureRequestInput {
    orgId: string;
    fileId: string;
    workspaceId: string;
    fileName: string;
    from: string;
    message: string;
    expiresAt: Date;
    pdf: PreparedPdf;
    /** La zone que ce signataire remplira (une demande = une zone). */
    field: string;
    /** Pour qui la zone est réservée (affiché aux autres signataires). */
    signerLabel?: string;
}

export async function createSignatureRequest(input: CreateSignatureRequestInput): Promise<{ id: string; url: string }> {
    const { key: spaceKey, version } = await getWorkspaceKey(input.workspaceId);
    const fileUid = fileUidOf(input.pdf.encryptedFileKey);
    const baseSha256 = await sha256Hex(input.pdf.bytes);
    const secret = newSignSecret();
    try {
        // Identifiant tiré ici (il entre dans les AAD) : nouveau tirage s'il était déjà pris.
        for (let attempt = 0; ; attempt++) {
            const id = newSignRequestId();
            const { kek, auth } = await deriveSignKeys(id, secret);
            const { raw } = await unwrapFileKeyV3(input.pdf.encryptedFileKey, input.pdf.kek);
            try {
                await signatureApi.create(input.orgId, {
                    id,
                    fileId: input.fileId,
                    keyVersion: version,
                    wrappedSecret: await wrapSignSecretForSpace(spaceKey, id, secret),
                    authHash: await signAuthHashOf(auth),
                    wrappedDek: await wrapDekForSignature(raw, kek, id, fileUid),
                    sealedMeta: await sealSignMeta({
                        fileName: input.fileName, message: input.message, from: input.from, field: input.field,
                        ...(input.signerLabel ? { signerLabel: input.signerLabel } : {}),
                    }, kek, id),
                    expiresAt: input.expiresAt.toISOString(),
                    baseBlobId: input.pdf.blobId,
                    baseSha256,
                    baseLength: input.pdf.bytes.length,
                    fieldName: input.field,
                    ...(input.signerLabel ? { signerLabel: input.signerLabel } : {}),
                });
            } catch (error) {
                if (error instanceof SignatureApiError && error.status === 409 && error.message.startsWith('Identifiant') && attempt < 2) continue;
                throw error;
            }
            return { id, url: buildSignUrl(SHARE_BASE_URL, id, secret) };
        }
    } finally {
        secret.fill(0);
    }
}

/** URL complète d'une demande en attente, rouverte avec la clé d'espace. */
export async function revealSignatureUrl(requestId: string): Promise<string> {
    const { workspaceId, keyVersion, wrappedSecret } = await signatureApi.secret(requestId);
    const spaceKey = await getWorkspaceKeyAtVersion(workspaceId, keyVersion);
    const secret = await unwrapSignSecretFromSpace(wrappedSecret, spaceKey, requestId);
    try {
        return buildSignUrl(SHARE_BASE_URL, requestId, secret);
    } finally {
        secret.fill(0);
    }
}

/** Message lisible pour un refus de l'API. */
export function requestErrorMessage(error: unknown): string {
    if (error instanceof SignatureApiError) {
        if (error.message === 'zone_already_requested') return 'Une demande est déjà en attente pour cette zone : choisissez-en une autre.';
        if (error.message === 'file_locked_for_signature') return 'Le PDF est en cours de signature.';
        if (error.message === 'file_changed') return 'Le PDF a changé entre-temps : réessayez.';
        if (error.status === 503) return "La signature électronique n'est pas disponible sur ce serveur.";
        return error.message;
    }
    return "La demande de signature n'a pas pu être créée.";
}
