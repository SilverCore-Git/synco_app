import { deriveSignKeys, extendsBase, fileUidOf, openSignMeta, parseSignLocation, sha256Hex, unwrapDekForSignature, type SignRequestMeta } from '@/assets/utils/signCrypto';
import { FileSubstitutedError, openManifestV3, parseFileKeyV3, type FileManifest } from '@/assets/utils/fileKeyV3';
import { parseFileIv, plainSizeForEncrypted } from '@/assets/utils/chunkedCryptoCore';
import { RangeDownload, type DownloadTicket } from '@/services/transfers/cdnHttp';
import { MemorySink, downloadChunks } from '@/services/transfers/chunkedDownloadCore';
import type { SealCall, SealHash, SignatureRoutes } from './pdfSigning';
import { startsWithBytes, uploadSameKey } from './sameKeyUpload';

/**
 * Signature par lien, côté signataire (page share.synco.one/s/<id>#<S>, E_SIGNATURE_FEATURE.md §4).
 * Sans compte ni Keycloak : la preuve AUTH_sig voyage dans X-Signature-Auth, jamais dans l'URL.
 *
 *   1. S (fragment) → KEK_sig et AUTH_sig ; /open rend la DEK sous KEK_sig et le ticket du CDN ;
 *   2. le PDF est téléchargé, déchiffré et doit commencer par la base préparée par le demandeur
 *      (d'autres signataires ont pu ajouter leurs révisions depuis : multisignature) ;
 *   3. après la signature de SA zone, le PDF signé (qui doit prolonger la version ouverte octet pour
 *      octet) est rechiffré sous la même DEK, avec un nouveau préfixe de nonce ;
 *   4. /upload ouvre le remplacement sur la version ouverte (409 file_changed si quelqu'un a signé
 *      entre-temps : on rouvre et on resigne) ; la finalisation du CDN clôt la demande.
 */

const API_URL = String(import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
const base = (requestId: string) => `${API_URL}/api/public/signatures/${encodeURIComponent(requestId)}`;

/** Demande inconnue, expirée, annulée, déjà signée ou mauvais secret : le serveur ne distingue pas. */
export class SignRequestUnavailableError extends Error {
    constructor() {
        super('Ce lien de signature est invalide, a expiré ou a déjà servi.');
        this.name = 'SignRequestUnavailableError';
    }
}

export class SignRequestApiError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = 'SignRequestApiError';
        this.status = status;
    }
}

interface OpenResponse {
    expiresAt: string;
    organization: { name: string; logo: string | null };
    wrappedDek: string;
    sealedMeta: string;
    encryptedFileKey: string;
    iv: string;
    size: number;
    baseSha256: string;
    baseLength: number;
    seal: { algorithm: SealHash; maxCmsBytes: number };
    blobId: string;
    download: DownloadTicket;
}

export interface OpenedSignRequest {
    requestId: string;
    auth: string;
    /** KEK_sig : de quoi rouvrir la demande sans le secret. */
    kek: CryptoKey;
    meta: SignRequestMeta;
    organization: { name: string; logo: string | null };
    expiresAt: string;
    /** Le PDF à signer, déchiffré : la base, plus les signatures déjà apposées. */
    pdf: Uint8Array;
    /** Version ouverte : l'envoi doit la prolonger. */
    blobId: string;
    baseSha256: string;
    baseLength: number;
    seal: { algorithm: SealHash; maxCmsBytes: number };
    /** De quoi rechiffrer sous la même DEK. */
    file: { dek: CryptoKey; fileUid: Uint8Array; encryptedFileKey: string; manifest: FileManifest };
}

function withAuth(auth: string, init: RequestInit = {}): RequestInit {
    const headers = new Headers(init.headers);
    headers.set('X-Signature-Auth', auth);
    return { ...init, headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };
}

async function call<T>(requestId: string, path: string, auth: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
        res = await fetch(`${base(requestId)}/${path}`, withAuth(auth, {
            method: 'POST',
            ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
        }));
    } catch {
        throw new Error('Serveur injoignable. Vérifiez votre connexion.');
    }
    if (res.status === 404) throw new SignRequestUnavailableError();
    const text = await res.text();
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* corps non JSON */ }
    if (!res.ok) {
        const error = (parsed as { error?: unknown } | null)?.error;
        throw new SignRequestApiError(res.status, typeof error === 'string' ? error : `Erreur du serveur (${res.status}).`);
    }
    return parsed as T;
}

const toB64 = (bytes: Uint8Array) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/** Lit l'adresse de la page ; rend null si elle ne désigne pas une demande. */
export const readSignLocation = (location: Pick<Location, 'pathname' | 'hash'>) => parseSignLocation(location.pathname, location.hash);

/** Ouvre la demande et rend le PDF déchiffré, vérifié contre l'empreinte préparée par le demandeur. */
export async function openSignRequest(requestId: string, secret: Uint8Array, onProgress?: (loaded: number, total: number) => void): Promise<OpenedSignRequest> {
    const { kek, auth } = await deriveSignKeys(requestId, secret);
    return openWithKeys(requestId, kek, auth, onProgress);
}

/**
 * Rouvre la demande sur la version courante (une autre personne a signé entre-temps) : le secret a
 * quitté la mémoire, les clés qui en dérivent suffisent.
 */
export function reopenSignRequest(request: OpenedSignRequest, onProgress?: (loaded: number, total: number) => void): Promise<OpenedSignRequest> {
    return openWithKeys(request.requestId, request.kek, request.auth, onProgress);
}

async function openWithKeys(requestId: string, kek: CryptoKey, auth: string, onProgress?: (loaded: number, total: number) => void): Promise<OpenedSignRequest> {
    const opened = await call<OpenResponse>(requestId, 'open', auth);

    const { fileUid } = parseFileKeyV3(opened.encryptedFileKey);
    const raw = await unwrapDekForSignature(opened.wrappedDek, kek, requestId, fileUidOf(opened.encryptedFileKey));
    const dek = await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    raw.fill(0);
    const meta = await openSignMeta(opened.sealedMeta, kek, requestId);

    // Le contenu servi est bien celui que le demandeur a préparé : manifeste, taille, puis empreinte.
    const manifest = await openManifestV3(opened.encryptedFileKey, dek);
    const format = parseFileIv(opened.iv);
    if (!format) throw new Error('Format de fichier non pris en charge.');
    const plainSize = plainSizeForEncrypted(opened.size, format.chunkSize);
    if (manifest.size !== plainSize || plainSize < opened.baseLength) throw new FileSubstitutedError(meta.fileName, manifest.name);

    const sink = new MemorySink(plainSize);
    const cdn = new RangeDownload(opened.download, opened.blobId, async () => {
        const again = await call<OpenResponse>(requestId, 'open', auth);
        return { download: again.download, blobId: again.blobId };
    });
    await downloadChunks({
        cdn, fileKey: dek, fileUid, format, encryptedSize: opened.size, sink,
        signal: new AbortController().signal,
        onProgress: (loaded) => onProgress?.(loaded, plainSize),
    });
    const pdf = sink.bytes;
    const intact = pdf.length === opened.baseLength
        ? (await sha256Hex(pdf)) === opened.baseSha256
        : await extendsBase(pdf, opened.baseSha256, opened.baseLength);
    if (!intact) throw new Error('Le document reçu ne correspond pas à celui qui a été préparé pour la signature.');

    return {
        requestId, auth, kek, meta, pdf,
        blobId: opened.blobId,
        organization: opened.organization,
        expiresAt: opened.expiresAt,
        baseSha256: opened.baseSha256,
        baseLength: opened.baseLength,
        seal: opened.seal,
        file: { dek, fileUid, encryptedFileKey: opened.encryptedFileKey, manifest },
    };
}

/** Routes du moteur de signature (horodatage, révocation), avec la preuve de la demande. */
export function publicSignatureRoutes(request: Pick<OpenedSignRequest, 'requestId' | 'auth'>): SignatureRoutes {
    return {
        timestampUrl: `${base(request.requestId)}/timestamp`,
        revocationUrl: `${base(request.requestId)}/revocation`,
        fetch: (input, init = {}) => fetch(input, withAuth(request.auth, init)),
    };
}

/** Le cachet Synco, pour cette demande : au plus quelques appels, comptés par le serveur. */
export function publicSeal(request: Pick<OpenedSignRequest, 'requestId' | 'auth'>, signerName: () => string): SealCall {
    return async (digest, algorithm) => {
        const { cms } = await call<{ cms: string }>(request.requestId, 'sign', request.auth, { digest: toB64(digest), algorithm, signerName: signerName() });
        return fromB64(cms);
    };
}

/** Le PDF signé a été refusé : une autre signature est passée entre-temps. Rouvrir et resigner. */
export class SignedVersionStaleError extends Error {
    constructor() {
        super('Une autre personne vient de signer ce document : il a été rechargé, signez à nouveau votre zone.');
        this.name = 'SignedVersionStaleError';
    }
}

/**
 * Rechiffre et envoie le PDF signé. Refuse un PDF qui ne prolonge pas exactement la version ouverte :
 * la signature PAdES n'ajoute que des révisions, tout autre changement serait une substitution.
 */
export async function uploadSignedPdf(request: OpenedSignRequest, signed: Uint8Array, onProgress?: (sent: number, total: number) => void): Promise<void> {
    if (signed.length <= request.pdf.length || !startsWithBytes(signed, request.pdf)
        || !(await extendsBase(signed, request.baseSha256, request.baseLength))) {
        throw new Error("Le PDF signé ne prolonge pas le document ouvert : il n'a pas été envoyé.");
    }
    try {
        await uploadSameKey(request.file, signed,
            (body) => call(request.requestId, 'upload', request.auth, { expectedBlobId: request.blobId, ...body }),
            onProgress);
    } catch (error) {
        if (error instanceof SignRequestApiError && error.status === 409 && error.message === 'file_changed') throw new SignedVersionStaleError();
        throw error;
    }
}

/** Message lisible pour une erreur du parcours de signature. */
export function publicSigningErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof SignRequestUnavailableError || error instanceof SignedVersionStaleError) return error.message;
    if (error instanceof SignRequestApiError) {
        if (error.status === 429) return 'Trop de tentatives de signature pour ce document.';
        if (error.status === 409 && error.message === 'file_changed') return 'Une autre personne vient de signer ce document : rechargez la page et signez à nouveau.';
        return error.message;
    }
    if (error instanceof FileSubstitutedError) return error.message;
    return error instanceof Error && error.message ? error.message : fallback;
}
