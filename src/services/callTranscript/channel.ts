/**
 * Canal de données LiveKit `synco-transcript` (§4.4) : brouillons et phrases définitives, chiffrés sous TrK.
 *
 * Le chiffrement est fait ici, sous TrK, sans dépendre de l'option E2EE de LiveKit (avec l'option `e2ee` actuelle, les
 * messages de données partent en clair vers le serveur LiveKit).
 */
import {
    decryptTranscriptMessage, encryptTranscriptMessage, MAX_TRANSCRIPT_WIRE_CHARS,
    type TranscriptContext, type TranscriptKind, type TranscriptMessageMeta, type TranscriptPayload,
} from './crypto';

export const TRANSCRIPT_TOPIC = 'synco-transcript';

/** Enveloppe d'un message de canal : `sp` est l'orateur REVENDIQUÉ ; il doit être l'identité LiveKit de l'émetteur. */
interface Envelope {
    k: 'd' | 'f';
    s: number;
    sp: string;
    kv: number;
    c: string;
}

export async function sealChannelMessage(
    key: CryptoKey,
    keyVersion: number,
    ctx: TranscriptContext,
    speakerUserId: string,
    kind: TranscriptKind,
    seq: number,
    payload: TranscriptPayload,
): Promise<string> {
    const meta: TranscriptMessageMeta = { ...ctx, kind, seq, speakerUserId, keyVersion };
    const c = await encryptTranscriptMessage(key, meta, payload);
    const env: Envelope = { k: kind === 'draft' ? 'd' : 'f', s: seq, sp: speakerUserId, kv: keyVersion, c };
    return JSON.stringify(env);
}

export interface OpenedChannelMessage {
    meta: TranscriptMessageMeta;
    payload: TranscriptPayload;
}

function parseEnvelope(text: string): Envelope | null {
    if (typeof text !== 'string' || text.length > MAX_TRANSCRIPT_WIRE_CHARS * 2) return null;
    let v: unknown;
    try { v = JSON.parse(text); } catch { return null; }
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Record<string, unknown>;
    if ((o.k !== 'd' && o.k !== 'f') || !Number.isSafeInteger(o.s) || (o.s as number) < 0
        || typeof o.sp !== 'string' || !o.sp || !Number.isSafeInteger(o.kv) || (o.kv as number) < 1 || typeof o.c !== 'string') return null;
    return { k: o.k, s: o.s as number, sp: o.sp, kv: o.kv as number, c: o.c };
}

/**
 * Ouvre un message reçu. `null` (message ignoré) si l'enveloppe est mal formée, si l'orateur de l'AAD n'est pas l'identité
 * LiveKit de l'émetteur (usurpation par un autre membre du salon, qui détient aussi TrK), si la clé de cette version est
 * inconnue ou si le déchiffrement échoue.
 */
export async function openChannelMessage(
    ctx: TranscriptContext,
    senderIdentity: string,
    text: string,
    keyFor: (keyVersion: number) => Promise<CryptoKey | null>,
): Promise<OpenedChannelMessage | null> {
    const env = parseEnvelope(text);
    if (!env) return null;
    // Vérification orateur = expéditeur (§4.4) : sans elle, tout membre pourrait écrire des phrases au nom d'un autre.
    if (env.sp !== senderIdentity) return null;
    const meta: TranscriptMessageMeta = { ...ctx, kind: env.k === 'd' ? 'draft' : 'final', seq: env.s, speakerUserId: env.sp, keyVersion: env.kv };
    try {
        const key = await keyFor(env.kv);
        if (!key) return null;
        return { meta, payload: await decryptTranscriptMessage(key, meta, env.c) };
    } catch {
        return null;
    }
}
