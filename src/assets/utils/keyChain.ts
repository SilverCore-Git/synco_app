/**
 * Maillon de chaîne de clés `skc1` (synco_ai_runtime/docs/plan/14 §3.2) : `K_{n-1}` chiffrée sous `K_n`.
 *
 *   aad   = "synco-key-chain-v1|" ctx "|" n                  ctx = thread:<id> | space:<id> | dm:<idA>:<idB> (triés), n ≥ 2
 *   chain = "skc1." b64u(iv(12) ‖ AES-256-GCM(K_n, iv, K_{n-1}, aad))      (85 caractères exactement)
 *
 * L'AAD lie le maillon à son contexte et à sa version : il ne se déplace ni d'un salon à un autre, ni d'un salon à un
 * espace, ni d'une version à une autre. L'API ne peut ni l'ouvrir ni le vérifier. Tout refus de l'ouverture est
 * `ChainInvalidError` (code interne, jamais transmis).
 */

export type ChainContext = `thread:${string}` | `space:${string}` | `dm:${string}:${string}`;

export const CHAIN_PREFIX = 'skc1.';
export const CHAIN_LENGTH = 85;
const IV_BYTES = 12;
const KEY_BYTES = 32;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class ChainInvalidError extends Error {
    constructor() {
        super('chain_invalid');
        this.name = 'ChainInvalidError';
    }
}

const b64u = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Décodage `b64u` strict : alphabet URL, sans remplissage, forme canonique. */
function fromB64u(text: string): Uint8Array {
    if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new ChainInvalidError();
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
    const out = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    if (b64u(out) !== text) throw new ChainInvalidError();
    return out;
}

function aadOf(ctx: ChainContext, version: number): Uint8Array {
    const [kind, ...ids] = ctx.split(':');
    const count = kind === 'dm' ? 2 : kind === 'thread' || kind === 'space' ? 1 : 0;
    if (!count || ids.length !== count || !ids.every((id) => ID_PATTERN.test(id)) || !Number.isSafeInteger(version) || version < 2) throw new ChainInvalidError();
    return new TextEncoder().encode(`synco-key-chain-v1|${ctx}|${version}`);
}

async function aesKey(key: CryptoKey | ArrayBuffer, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
    if (key instanceof ArrayBuffer) return crypto.subtle.importKey('raw', key, { name: 'AES-GCM', length: 256 }, false, [usage]);
    return key;
}

/** Scelle `K_{n-1}` sous `K_n`. `iv` : seulement pour les vecteurs (jamais en production). */
export async function sealKeyChainLink(
    keyN: CryptoKey | ArrayBuffer,
    previousRaw: ArrayBuffer,
    ctx: ChainContext,
    version: number,
    iv: Uint8Array = crypto.getRandomValues(new Uint8Array(IV_BYTES)),
): Promise<string> {
    if (previousRaw.byteLength !== KEY_BYTES || iv.length !== IV_BYTES) throw new ChainInvalidError();
    const sealed = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aadOf(ctx, version) as BufferSource },
        await aesKey(keyN, 'encrypt'),
        previousRaw,
    ));
    const out = new Uint8Array(IV_BYTES + sealed.length);
    out.set(iv, 0);
    out.set(sealed, IV_BYTES);
    return `${CHAIN_PREFIX}${b64u(out)}`;
}

/** Ouvre le maillon de la version `version` avec `K_n` et rend `K_{n-1}` brute (32 octets). */
export async function openKeyChainLink(
    keyN: CryptoKey | ArrayBuffer,
    ctx: ChainContext,
    version: number,
    chain: string,
): Promise<ArrayBuffer> {
    const aad = aadOf(ctx, version);
    // Longueur exacte (85) contrôlée explicitement (revue L21c), et clair de 32 octets contrôlé après GCM (défense en profondeur).
    if (typeof chain !== 'string' || !chain.startsWith(CHAIN_PREFIX) || chain.length !== 85) throw new ChainInvalidError();
    const blob = fromB64u(chain.slice(CHAIN_PREFIX.length));
    try {
        const plain = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: blob.slice(0, IV_BYTES) as BufferSource, additionalData: aad as BufferSource },
            await aesKey(keyN, 'decrypt'),
            blob.slice(IV_BYTES) as BufferSource,
        );
        if (plain.byteLength !== KEY_BYTES) throw new ChainInvalidError();
        return plain;
    } catch (e) {
        throw e instanceof ChainInvalidError ? e : new ChainInvalidError();
    }
}

/** Forme seule d'un maillon (comme l'API) : préfixe, longueur, alphabet. */
export const isChainShape = (chain: unknown): boolean => typeof chain === 'string' && /^skc1\.[A-Za-z0-9_-]{80}$/.test(chain);
