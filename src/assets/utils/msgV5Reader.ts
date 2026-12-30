import sfetch from './sfetch';
import { registerKeyCache } from './keyCaches';
import { lookupCreatorSignKey, predatesIdentity, readPinnedSignKey, verifyWithSignKeys, type SignatureTrust } from './keyTrust';
import { messageKeyValidAt, verifyMessageSignature, verifyMkc1, type MessageKeyCert } from './msgV5';

/**
 * Lecture des messages v5 (`m4` / `d4`, D26-D28) : certificat `mkc1` cité par `mkid`, servi par
 * `/api/e2ee/v5/message-keys`, vérifié contre l'identité ML-DSA-87 de l'expéditeur (épinglée,
 * chaîne de transitions comprise), puis signature ML-DSA-44 du message par la clé certifiée.
 *
 * Un message v5 porte toujours une signature et un certificat : un certificat absent, faux, d'un
 * autre compte ou révoqué avant le message rend le message `invalid` (masqué). Le serveur ne peut
 * donc pas faire passer un message v5 pour « non vérifiable » en retenant le certificat.
 */

export type V5AuthState = 'verified' | 'unsigned' | 'invalid';

/** Même échelle que messageAuth.AUTH_BY_TRUST, sauf « aucune clé connue » : invalide en v5. */
const AUTH_BY_TRUST: Record<SignatureTrust, V5AuthState> = {
    trusted: 'verified',
    history: 'unsigned',
    unknown: 'invalid',
    none: 'invalid',
};

// ── Certificats : cache court et requêtes groupées ───────────────────────────
//
// Un salon déchiffre ses messages en parallèle : les mkid demandés dans le même tour de boucle
// partent en une seule requête `lookup` (200 au plus par requête, borne de l'API). Le certificat
// est public ; le cache est court pour qu'une révocation (`revokedAt`) soit vue rapidement.

const CERT_TTL_MS = 5 * 60_000;
const LOOKUP_MAX = 200;
const cache = new Map<string, { at: number; cert: Promise<MessageKeyCert | null> }>();
let pending = new Map<string, { resolve: (c: MessageKeyCert | null) => void; reject: (e: unknown) => void }>();
let flushScheduled = false;

function parseWire(raw: unknown): MessageKeyCert | null {
    const c = raw as Record<string, unknown> | null;
    if (!c || typeof c !== 'object') return null;
    const { mkid, userId, deviceId, publicKey, issuedAt, certificate, revokedAt } = c;
    if (typeof mkid !== 'string' || typeof userId !== 'string' || typeof deviceId !== 'string'
        || typeof publicKey !== 'string' || typeof certificate !== 'string' || typeof issuedAt !== 'number') return null;
    if (revokedAt != null && typeof revokedAt !== 'number') return null;
    return { mkid, userId, deviceId, publicKey, issuedAt, certificate, revokedAt: (revokedAt as number | null | undefined) ?? null };
}

/** Requête `lookup` de l'API ; remplaçable dans les tests (setMessageKeyLookup). */
type CertLookup = (mkids: string[]) => Promise<unknown>;
const apiLookup: CertLookup = async (mkids) => {
    const res = await sfetch('/api/e2ee/v5/message-keys/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mkids }),
    });
    if (!res.ok) throw new Error(`message-keys HTTP ${res.status}`);
    return res.json();
};
let lookup: CertLookup = apiLookup;

/** Tests : source des certificats (null : l'API). Vide le cache. */
export function setMessageKeyLookup(f: CertLookup | null): void {
    lookup = f ?? apiLookup;
    cache.clear();
}

async function flush(): Promise<void> {
    flushScheduled = false;
    const batch = pending;
    pending = new Map();
    const mkids = [...batch.keys()];
    for (let i = 0; i < mkids.length; i += LOOKUP_MAX) {
        const chunk = mkids.slice(i, i + LOOKUP_MAX);
        try {
            const body = await lookup(chunk);
            const found = new Map<string, MessageKeyCert>();
            for (const raw of Array.isArray(body) ? body : []) {
                const cert = parseWire(raw);
                if (cert && chunk.includes(cert.mkid)) found.set(cert.mkid, cert);
            }
            for (const mkid of chunk) batch.get(mkid)!.resolve(found.get(mkid) ?? null);
        } catch (e) {
            for (const mkid of chunk) batch.get(mkid)!.reject(e);
        }
    }
}

/** Certificat `mkc1` de `mkid` tel que servi (non vérifié) ; `null` si le serveur ne le connaît pas. */
export function fetchMessageKeyCert(mkid: string): Promise<MessageKeyCert | null> {
    const hit = cache.get(mkid);
    if (hit && Date.now() - hit.at < CERT_TTL_MS) return hit.cert;
    const cert = new Promise<MessageKeyCert | null>((resolve, reject) => {
        pending.set(mkid, { resolve, reject });
        if (!flushScheduled) {
            flushScheduled = true;
            setTimeout(() => { void flush(); }, 0);
        }
    });
    cache.set(mkid, { at: Date.now(), cert });
    // Erreur réseau : rien n'est mis en cache, le prochain chargement réessaie.
    cert.catch(() => { if (cache.get(mkid)?.cert === cert) cache.delete(mkid); });
    return cert;
}

/** Vide le cache (tests, verrouillage, changement de compte). */
export function clearMessageKeyCerts(): void {
    cache.clear();
}
registerKeyCache(clearMessageKeyCerts);

/**
 * Authenticité d'un message v5 : `signed` (octets m4Signed / d4Signed), signature ML-DSA-44 `signatureB64`
 * de la clé `mkid`, message daté `createdAt` par le serveur (D28).
 */
export async function verifyV5Message(
    senderId: string,
    mkid: string,
    signatureB64: string,
    signed: Uint8Array,
    createdAt: string | number | Date | undefined,
): Promise<V5AuthState> {
    let cert: MessageKeyCert | null;
    try {
        cert = await fetchMessageKeyCert(mkid);
    } catch {
        return 'invalid';
    }
    if (!cert || cert.mkid !== mkid || cert.userId !== senderId) return 'invalid';
    const createdAtMs = createdAt === undefined ? NaN : new Date(createdAt).getTime();
    if (!messageKeyValidAt(cert, createdAtMs)) return 'invalid';
    if (!verifyMessageSignature(cert.publicKey, signatureB64, signed)) return 'invalid';

    const served = lookupCreatorSignKey(senderId);
    if (!served && !(await readPinnedSignKey(senderId))) return 'invalid';
    try {
        const trust = await verifyWithSignKeys(senderId, served, (jwk) => verifyMkc1(cert, jwk));
        // Compte réinitialisé depuis : son ancienne identité n'est plus vérifiable ici, le message reste affiché sans l'être.
        return trust === 'none' && predatesIdentity(senderId, createdAt) ? 'unsigned' : AUTH_BY_TRUST[trust];
    } catch {
        return 'invalid';
    }
}
