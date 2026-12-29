import { openManifestV3, unwrapFileKeyV3 } from '@/assets/utils/fileKeyV3';
import { SignatureApiError, signatureApi } from './signatureApi';
import { uploadSameKey } from './sameKeyUpload';

/**
 * Enregistre un PDF que l'on vient de signer dans l'app (E_SIGNATURE_FEATURE.md §12) : même DEK, même
 * fileUid, et la version courante prolongée. Permis même quand des demandes de signature sont en
 * attente : leurs liens (DEK sous KEK_sig) restent valides, et les autres signataires prolongeront
 * cette version-ci.
 */

/** Erreur reconnue par l'éditeur PDF : la version a changé depuis la lecture. */
export class FileChangedError extends Error {
    readonly code = 'file_changed';

    constructor() {
        super('Le PDF a changé entre-temps.');
        this.name = 'FileChangedError';
    }
}

export interface SelfSignedTarget {
    fileId: string;
    /** Version lue (celle que le PDF signé prolonge). */
    blobId: string;
    encryptedFileKey: string;
    /** KEK qui emballe la DEK de cette version (clé d'espace ou de salon). */
    kek: CryptoKey;
}

export async function uploadSelfSignedPdf(target: SelfSignedTarget, signed: Uint8Array): Promise<void> {
    const { raw, fileUid } = await unwrapFileKeyV3(target.encryptedFileKey, target.kek);
    const dek = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    try {
        const manifest = await openManifestV3(target.encryptedFileKey, dek);
        await uploadSameKey({ dek, fileUid, encryptedFileKey: target.encryptedFileKey, manifest }, signed,
            (body) => signatureApi.selfUpload(target.fileId, { expectedBlobId: target.blobId, ...body }));
    } catch (error) {
        if (error instanceof SignatureApiError && error.status === 409 && error.message === 'file_changed') throw new FileChangedError();
        throw error;
    } finally {
        new Uint8Array(raw).fill(0);
    }
}
