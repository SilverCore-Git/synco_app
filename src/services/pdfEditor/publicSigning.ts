import { deriveSignKeys, extendsBase, fileUidOf, openSignMeta, parseSignLocation, sha256Hex, unwrapDekForSignature, type SignRequestMeta } from '@/assets/utils/signCrypto';
import { FileSubstitutedError, openManifestV3, parseFileKeyV3, type FileManifest } from '@/assets/utils/fileKeyV3';
import {
    E2EE_V2_CHUNK_SIZE, GCM_TAG_LENGTH, NONCE_PREFIX_LENGTH, chunkCountForPlain, encryptChunk, encryptedSizeForPlain,
    formatFileIv, parseFileIv, plainChunkRange, plainSizeForEncrypted,
} from '@/assets/utils/chunkedCryptoCore';
import { RangeDownload, cdnFetch, readError, type DownloadTicket } from '@/services/transfers/cdnHttp';
import { MemorySink, downloadChunks } from '@/services/transfers/chunkedDownloadCore';
import type { SealCall, SealHash, SignatureRoutes } from './pdfSigning';

/**
 * Signature par lien, côté signataire (page share.synco.one/s/<id>#<S>, E_SIGNATURE_FEATURE.md §4).
 * Sans compte ni Keycloak : la preuve AUTH_sig voyage dans X-Signature-Auth, jamais dans l'URL.
 *
 *   1. S (fragment) → KEK_sig et AUTH_sig ; /open rend la DEK sous KEK_sig et le ticket du CDN ;
 *   2. le PDF est téléchargé, déchiffré et comparé à l'empreinte préparée par le demandeur ;
 *   3. après la signature, le PDF signé (qui doit prolonger la base octet pour octet) est rechiffré
 *      sous la même DEK, avec un nouveau préfixe de nonce, et son manifeste rescellé ;
 *   4. /upload ouvre le remplacement ; la finalisation du CDN remplace le fichier et clôt la demande.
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

interface UploadTicketResponse {
    tid: string;
    cdnUrl: string;
    ticket: string;
    partSize: number;
    partCount: number;
}

export interface OpenedSignRequest {
    requestId: string;
    auth: string;
    meta: SignRequestMeta;
    organization: { name: string; logo: string | null };
    expiresAt: string;
    /** Le PDF à signer, déchiffré. */
    pdf: Uint8Array;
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
    if (manifest.size !== plainSize || plainSize !== opened.baseLength) throw new FileSubstitutedError(meta.fileName, manifest.name);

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
    if ((await sha256Hex(pdf)) !== opened.baseSha256) throw new Error('Le document reçu ne correspond pas à celui qui a été préparé pour la signature.');

    return {
        requestId, auth, meta, pdf,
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

async function sealManifest(dek: CryptoKey, fileUid: Uint8Array, manifest: FileManifest): Promise<Uint8Array> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode(`synco-manifest-v3|${toB64(fileUid)}`);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, dek, new TextEncoder().encode(JSON.stringify(manifest))));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv, 0);
    out.set(ct, iv.length);
    return out;
}

/**
 * Rechiffre et envoie le PDF signé. Refuse un PDF qui ne prolonge pas exactement la base : la
 * signature PAdES n'ajoute que des révisions, tout autre changement serait une substitution.
 */
export async function uploadSignedPdf(request: OpenedSignRequest, signed: Uint8Array, onProgress?: (sent: number, total: number) => void): Promise<void> {
    if (!(await extendsBase(signed, request.baseSha256, request.baseLength))) {
        throw new Error("Le PDF signé ne prolonge pas le document préparé : il n'a pas été envoyé.");
    }
    const { dek, fileUid, encryptedFileKey, manifest } = request.file;

    // Même fileUid et même DEK emballée (le serveur le vérifie) ; seul le manifeste change (taille).
    const sealed = await sealManifest(dek, fileUid, { ...manifest, size: signed.length });
    const nextKey = `${encryptedFileKey.slice(0, encryptedFileKey.lastIndexOf(':') + 1)}${toB64(sealed)}`;

    // Nouveau préfixe de nonce : jamais deux chiffrés sous la même DEK avec les mêmes nonces.
    const chunkSize = E2EE_V2_CHUNK_SIZE;
    const noncePrefix = crypto.getRandomValues(new Uint8Array(NONCE_PREFIX_LENGTH));
    const size = encryptedSizeForPlain(signed.length, chunkSize);
    const ticket = await call<UploadTicketResponse>(request.requestId, 'upload', request.auth, {
        size,
        partSize: chunkSize + GCM_TAG_LENGTH,
        encryptedFileKey: nextKey,
        iv: formatFileIv({ chunkSize, noncePrefix }),
    });

    const cdn = async (method: string, path: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${ticket.ticket}`);
        const res = await cdnFetch(`${ticket.cdnUrl}${path}`, { ...init, method, headers });
        if (!res.ok) throw readError(res.status, await res.text().catch(() => ''));
        return res;
    };

    await cdn('POST', '/v1/uploads');
    const count = chunkCountForPlain(signed.length, chunkSize);
    let sent = 0;
    for (let index = 0; index < count; index++) {
        const { start, end } = plainChunkRange(index, signed.length, chunkSize);
        const cipher = await encryptChunk(dek, noncePrefix, index, index === count - 1, signed.slice(start, end), fileUid);
        await cdn('PUT', `/v1/uploads/${ticket.tid}/part`, {
            headers: { 'X-Part-Index': String(index), 'Content-Type': 'application/octet-stream' },
            body: cipher,
        });
        sent += cipher.byteLength;
        onProgress?.(sent, size);
    }
    await cdn('POST', `/v1/uploads/${ticket.tid}/complete`);
}

/** Message lisible pour une erreur du parcours de signature. */
export function publicSigningErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof SignRequestUnavailableError) return error.message;
    if (error instanceof SignRequestApiError) {
        if (error.status === 429) return 'Trop de tentatives de signature pour ce document.';
        if (error.status === 409 && error.message === 'file_changed') return 'Le document a été modifié entre-temps : demandez un nouveau lien.';
        return error.message;
    }
    if (error instanceof FileSubstitutedError) return error.message;
    return error instanceof Error && error.message ? error.message : fallback;
}
