import type { FileManifest } from '@/assets/utils/fileKeyV3';
import {
    E2EE_V2_CHUNK_SIZE, GCM_TAG_LENGTH, NONCE_PREFIX_LENGTH, chunkCountForPlain, encryptChunk, encryptedSizeForPlain,
    formatFileIv, plainChunkRange,
} from '@/assets/utils/chunkedCryptoCore';
import { cdnFetch, readError } from '@/services/transfers/cdnHttp';

/**
 * Envoi d'une version signée sous la même DEK (E_SIGNATURE_FEATURE.md §4, §12) : partagé par la page
 * publique de signature et par la signature dans l'app. Seul le manifeste (taille) change ; chaque
 * envoi tire un nouveau préfixe de nonce, jamais deux chiffrés avec les mêmes nonces sous une DEK.
 */

export interface SameKeyFile {
    dek: CryptoKey;
    fileUid: Uint8Array;
    /** La clé v3 de la version courante : DEK emballée gardée telle quelle, manifeste rescellé. */
    encryptedFileKey: string;
    manifest: FileManifest;
}

export interface SameKeyUploadBody {
    size: number;
    partSize: number;
    encryptedFileKey: string;
    iv: string;
}

export interface SameKeyUploadTicket {
    tid: string;
    cdnUrl: string;
    ticket: string;
}

const toB64 = (bytes: Uint8Array) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};

async function sealManifest(dek: CryptoKey, fileUid: Uint8Array, manifest: FileManifest): Promise<Uint8Array> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode(`synco-manifest-v3|${toB64(fileUid)}`);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, dek, new TextEncoder().encode(JSON.stringify(manifest))));
    const out = new Uint8Array(iv.length + ct.length);
    out.set(iv, 0);
    out.set(ct, iv.length);
    return out;
}

/** Vrai si `next` commence exactement par `prefix` (une signature PAdES n'ajoute qu'une révision). */
export function startsWithBytes(next: Uint8Array, prefix: Uint8Array): boolean {
    if (next.length < prefix.length) return false;
    for (let i = 0; i < prefix.length; i++) if (next[i] !== prefix[i]) return false;
    return true;
}

/**
 * Rechiffre `signed` sous la DEK du fichier et l'envoie au CDN. `open` demande le ticket au serveur
 * (route publique ou route membre) ; la clé rendue est celle de la nouvelle version.
 */
export async function uploadSameKey(
    file: SameKeyFile,
    signed: Uint8Array,
    open: (body: SameKeyUploadBody) => Promise<SameKeyUploadTicket>,
    onProgress?: (sent: number, total: number) => void,
): Promise<{ encryptedFileKey: string; manifest: FileManifest }> {
    const { dek, fileUid, encryptedFileKey } = file;
    const manifest: FileManifest = { ...file.manifest, size: signed.length };
    const sealed = await sealManifest(dek, fileUid, manifest);
    const nextKey = `${encryptedFileKey.slice(0, encryptedFileKey.lastIndexOf(':') + 1)}${toB64(sealed)}`;

    const chunkSize = E2EE_V2_CHUNK_SIZE;
    const noncePrefix = crypto.getRandomValues(new Uint8Array(NONCE_PREFIX_LENGTH));
    const size = encryptedSizeForPlain(signed.length, chunkSize);
    const ticket = await open({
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
    return { encryptedFileKey: nextKey, manifest };
}
