import { keycloak } from '@/assets/keycloak';
import sfetch from '@/assets/utils/sfetch';
import type { SealHash, SignatureRoutes } from './pdfSigning';

/**
 * Routes de signature de synco_api pour l'app (E_SIGNATURE_FEATURE.md §6.1). Le PDF ne passe
 * jamais par ici : empreintes, requêtes d'horodatage et chiffrés seulement.
 */

const API_URL = String(import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

export class SignatureApiError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
        this.name = 'SignatureApiError';
    }
}

async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await sfetch(path, init);
    const text = await res.text();
    const body: unknown = text ? JSON.parse(text) : null;
    if (!res.ok) {
        const error = (body as { error?: unknown } | null)?.error;
        throw new SignatureApiError(res.status, typeof error === 'string' ? error : `Erreur du serveur (${res.status}).`);
    }
    return body as T;
}

/**
 * `fetch` des relais d'horodatage et de révocation : jeton Keycloak à jour, en-têtes de l'appelant
 * gardés tels quels (`application/timestamp-query`).
 */
export const authenticatedFetch: typeof globalThis.fetch = async (input, init = {}) => {
    if (keycloak.authenticated) await keycloak.updateToken(60).catch(() => undefined);
    const headers = new Headers(init.headers);
    if (keycloak.token) headers.set('Authorization', `Bearer ${keycloak.token}`);
    return fetch(input, { ...init, headers, credentials: 'omit' });
};

export const appSignatureRoutes = (): SignatureRoutes => ({
    timestampUrl: `${API_URL}/api/signatures/timestamp`,
    revocationUrl: `${API_URL}/api/signatures/revocation`,
    fetch: authenticatedFetch,
});

const toB64 = (bytes: Uint8Array) => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
};
const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export type SignatureRequestStatus = 'PENDING' | 'SIGNED' | 'CANCELLED' | 'SUSPENDED' | 'EXPIRED';

export interface SignatureRequestSummary {
    id: string;
    status: SignatureRequestStatus;
    expiresAt: string;
    createdAt: string;
    signedAt: string | null;
    cancelledAt: string | null;
    signerName: string | null;
    createdBy: { id: string; name: string };
    canManage: boolean;
}

export interface FileSignatures {
    locked: boolean;
    requests: SignatureRequestSummary[];
    selfSignatures: { id: string; signedAt: string; userId: string | null; name: string | null }[];
}

export interface CreateSignatureRequestBody {
    id: string;
    fileId: string;
    keyVersion: number;
    wrappedSecret: string;
    authHash: string;
    wrappedDek: string;
    sealedMeta: string;
    expiresAt: string;
    baseBlobId: string;
    baseSha256: string;
    baseLength: number;
}

export const signatureApi = {
    seal: () => json<{ algorithm: SealHash; maxCmsBytes: number }>('/api/signatures/seal'),

    selfSign: async (fileId: string, digest: Uint8Array, algorithm: SealHash): Promise<Uint8Array> => {
        const { cms } = await json<{ cms: string }>('/api/signatures/self/sign', {
            method: 'POST',
            body: JSON.stringify({ fileId, digest: toB64(digest), algorithm }),
        });
        return fromB64(cms);
    },

    list: (orgId: string, fileId: string) =>
        json<FileSignatures>(`/api/orgs/${encodeURIComponent(orgId)}/signatures?fileId=${encodeURIComponent(fileId)}`),

    create: (orgId: string, body: CreateSignatureRequestBody) =>
        json<{ id: string }>(`/api/orgs/${encodeURIComponent(orgId)}/signatures`, { method: 'POST', body: JSON.stringify(body) }),

    secret: (id: string) =>
        json<{ id: string; workspaceId: string; keyVersion: number; wrappedSecret: string }>(`/api/signatures/${encodeURIComponent(id)}/secret`),

    cancel: (id: string) => json<{ id: string }>(`/api/signatures/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
};
