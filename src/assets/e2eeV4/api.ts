import sfetch from '../utils/sfetch';
import { V4ApiError, type V4Api } from './session';

/**
 * Routes /api/e2ee/v4 de synco_api (src/routes/e2eeV4.ts). Ne transportent que des clés publiques,
 * des certificats et des enveloppes chiffrées.
 */

const BASE = '/api/e2ee/v4';

async function call<T>(method: string, path: string, body?: unknown, base = BASE): Promise<T> {
    const res = await sfetch(`${base}${path}`, {
        method,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new V4ApiError(res.status, (data as { error?: string })?.error || `Erreur ${res.status}`, data as Record<string, unknown>);
    return data as T;
}

const orNull = async <T>(p: Promise<T>): Promise<T | null> => {
    try {
        return await p;
    } catch (e) {
        if (e instanceof V4ApiError && e.status === 404) return null;
        throw e;
    }
};

export const httpV4Api: V4Api = {
    init: (body) => call('POST', '/init', body),
    reset: (body) => call('POST', '/reset', body),
    listDevices: () => call('GET', '/devices'),
    getEnvelope: (id) => call('GET', `/devices/${encodeURIComponent(id)}/envelope`),
    renameDevice: (id, name) => call('PATCH', `/devices/${encodeURIComponent(id)}`, { name }),
    addDevice: (body) => call('POST', '/devices', body),
    rotate: (body) => call<{ pinRecoveryDisabled?: boolean }>('POST', '/rotate', body),
    rotateIdentity: (body) => call<{ pinRecoveryDisabled?: boolean }>('POST', '/rotate-identity', body),
    getIdentityArchive: async () => (await call<{ identityArchive: string | null }>('GET', '/identity/archive')).identityArchive,
    getTransitions: (userId) => call('GET', `/users/${encodeURIComponent(userId)}/transitions`),
    putPredecessors: (list) => call('PUT', '/identity/predecessors', list),
    getRecovery: async () => (await orNull(call<{ recoveryEnvelope: string }>('GET', '/recovery')))?.recoveryEnvelope ?? null,
    putRecovery: (recoveryEnvelope, proof) => call('PUT', '/recovery', { recoveryEnvelope, proof }),
    deleteRecovery: (proof) => call('DELETE', '/recovery', { proof }),
    createLink: (body) => call('POST', '/link', body),
    pendingLinks: () => call('GET', '/link/pending'),
    answerLink: (id, body) => call('POST', `/link/${encodeURIComponent(id)}/answer`, body),
    getLink: (id) => orNull(call('GET', `/link/${encodeURIComponent(id)}`)),
    cancelLink: (id) => call('DELETE', `/link/${encodeURIComponent(id)}`),
    // E2EE v5 (synco_api src/routes/e2eeV5.ts).
    migration: () => call('GET', '/migration', undefined, '/api/e2ee/v5'),
    publishPreparedKey: async (id, body) => { await call('PUT', `/devices/${encodeURIComponent(id)}/prepared-key`, body, '/api/e2ee/v5'); },
    personalKeys: ({ all, cursor }) => {
        const q = new URLSearchParams({ ...(all ? { all: '1' } : {}), ...(cursor ? { cursor } : {}) }).toString();
        return call('GET', `/personal-keys${q ? `?${q}` : ''}`, undefined, '/api/e2ee/v5');
    },
    resealPersonalKeys: async (body) => { await call('POST', '/personal-keys/reseal', body, '/api/e2ee/v5'); },
    v5Status: () => call('GET', '/status', undefined, '/api/e2ee/v5'),
    publishMessageKey: async (body) => { await call('POST', '/message-keys', body, '/api/e2ee/v5'); },
};
