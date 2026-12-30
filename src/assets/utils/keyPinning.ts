import { get, set } from 'idb-keyval';
import { user } from '@/assets/var';

/**
 * Épinglage des clés symétriques (salon, espace, DM, session IA) par
 * contexte et version — audit FC4 §1.
 *
 * Un scellé (RSA-OAEP ou `pq1`) garantit la confidentialité, pas l'origine : n'importe
 * qui connaissant notre clé publique peut nous sceller une clé de son choix,
 * et le client basculait en silence sur toute nouvelle clé servie (ThreadView
 * redéchiffrait l'historique avec). Désormais la première clé vue pour un
 * (contexte, version) est épinglée ; une clé différente ensuite est refusée
 * (KeyChangedError) et ne sert ni à lire ni à écrire, jusqu'à une décision
 * explicite de l'utilisateur (repinKey).
 *
 * Limite assumée : une clé fausse servie dès le tout premier accès est
 * épinglée (TOFU). Seule une signature de l'émetteur (FC4 §2) la détecterait.
 */

// `support:<ticketId>:public|internal` : clés des deux canaux d'un ticket de
// support (SUPPORT_FEATURE.md §2.2), épinglées et signées comme les autres.
// `aiconv:<sessionId>` : clé de conversation `CK` du mode runtime
// (synco_ai_runtime/docs/plan/03-delegation.md §6.2).
// `aimem:<orgId>:<userId>` : clé de mémoire `MK` de l'agent (15 §4.4), liée à l'org ET à l'utilisateur.
// `wb:<orgId>:<userId>` : clé `WK` des tableaux blancs personnels, liée à l'org ET à l'utilisateur.
export type KeyContext = `space:${string}` | `thread:${string}` | `dm:${string}` | `ai:${string}` | `support:${string}` | `aiconv:${string}` | `aimem:${string}` | `wb:${string}`;

export class KeyChangedError extends Error {
    readonly context: KeyContext;
    readonly version: number;
    constructor(context: KeyContext, version: number) {
        super("La clé de chiffrement de cette conversation a été remplacée de manière inattendue. Par sécurité, elle n'est pas utilisée.");
        this.name = 'KeyChangedError';
        this.context = context;
        this.version = version;
    }
}

const slot = (ctx: KeyContext, version: number) => `key-pin:${user.value?.id ?? 'anon'}:${ctx}:v${version}`;

async function rawOf(key: CryptoKey | ArrayBuffer): Promise<ArrayBuffer> {
    return key instanceof ArrayBuffer ? key : crypto.subtle.exportKey('raw', key);
}

/** Engagement sur la clé, lié à son contexte : SHA-256("synco-key-commit-v1|ctx|v|" ‖ clé). */
export async function keyCommitment(key: CryptoKey | ArrayBuffer, ctx: KeyContext, version: number): Promise<string> {
    const raw = new Uint8Array(await rawOf(key));
    const label = new TextEncoder().encode(`synco-key-commit-v1|${ctx}|${version}|`);
    const buf = new Uint8Array(label.length + raw.length);
    buf.set(label, 0);
    buf.set(raw, label.length);
    const h = await crypto.subtle.digest('SHA-256', buf);
    buf.fill(0);
    return btoa(String.fromCharCode(...new Uint8Array(h)));
}

/** Premier usage : épingle. Ensuite : toute clé différente pour (ctx, version) lève KeyChangedError. */
export async function pinOrCheckKey(key: CryptoKey | ArrayBuffer, ctx: KeyContext, version: number): Promise<void> {
    const commit = await keyCommitment(key, ctx, version);
    const pinned = await get<string>(slot(ctx, version));
    if (!pinned) {
        await set(slot(ctx, version), commit);
        return;
    }
    if (pinned !== commit) throw new KeyChangedError(ctx, version);
}

// ── Plus haute version vue ────────────────────────────────────────────
// Une clé COURANTE servie dans une version plus ancienne que celle déjà utilisée ici est un retour en arrière : le
// serveur ferait écrire avec une clé qu'un membre retiré détient encore, ou qu'il a choisie.

// Import à la demande : les tests qui remplacent `idb-keyval` par { get, set } n'ont pas `keys` ; ils passent leur liste.
const storedKeys = async (): Promise<readonly unknown[]> => {
    const { keys } = await import('idb-keyval');
    return typeof keys === 'function' ? keys() : [];
};

const topSlot = (ctx: KeyContext) => `key-top:${user.value?.id ?? 'anon'}:${ctx}`;

/** Plus haute version épinglée d'un contexte (appareil d'avant ce contrôle : les épingles font foi). */
async function highestPinnedVersion(ctx: KeyContext, list: typeof storedKeys): Promise<number> {
    const prefix = `key-pin:${user.value?.id ?? 'anon'}:${ctx}:v`;
    let top = 0;
    for (const k of await list()) {
        if (typeof k !== 'string' || !k.startsWith(prefix)) continue;
        const version = Number(k.slice(prefix.length));
        if (Number.isSafeInteger(version) && version > top) top = version;
    }
    return top;
}

/** Plus haute version acceptée comme clé courante sur cet appareil (0 : aucune). */
export async function highestSeenVersion(ctx: KeyContext, list = storedKeys): Promise<number> {
    return (await get<number>(topSlot(ctx))) ?? highestPinnedVersion(ctx, list);
}

/** À appeler APRÈS la vérification et l'épinglage : jamais pour une version seulement annoncée par le serveur. */
export async function noteCurrentVersion(ctx: KeyContext, version: number): Promise<void> {
    const stored = await get<number>(topSlot(ctx));
    if (stored !== undefined && stored >= version) return;
    await set(topSlot(ctx), Math.max(version, await highestSeenVersion(ctx)));
}

/**
 * Cet appareil utilise-t-il déjà cette clé ? Ne mémorise rien. Une AUTRE clé épinglée pour (ctx, version) lève
 * KeyChangedError, comme pinOrCheckKey.
 */
export async function isPinnedKey(key: CryptoKey | ArrayBuffer, ctx: KeyContext, version: number): Promise<boolean> {
    const pinned = await get<string>(slot(ctx, version));
    if (!pinned) return false;
    if (pinned !== await keyCommitment(key, ctx, version)) throw new KeyChangedError(ctx, version);
    return true;
}

const acceptedSlot = (ctx: KeyContext, version: number) => `key-accepted:${user.value?.id ?? 'anon'}:${ctx}:v${version}`;

/** Accepte explicitement une nouvelle clé (décision de l'utilisateur, après vérification). */
export async function repinKey(key: CryptoKey | ArrayBuffer, ctx: KeyContext, version: number): Promise<void> {
    await set(slot(ctx, version), await keyCommitment(key, ctx, version));
    await set(acceptedSlot(ctx, version), true);
}

/** Clé acceptée à la main : utilisable ici, jamais garantie aux autres par cet appareil (keyAttestation.ts). */
export const wasAcceptedByHand = async (ctx: KeyContext, version: number): Promise<boolean> =>
    (await get<boolean>(acceptedSlot(ctx, version))) === true;

/**
 * Oublie toutes les épingles d'un contexte, toutes versions confondues (mémoire de l'agent : départ de l'org, clé
 * disparue côté API). Le préfixe se termine par `:v` : `aimem:o:u` n'emporte pas `aimem:o:u2`.
 */
export async function forgetKeyPins(ctx: KeyContext, list = storedKeys): Promise<void> {
    const { del } = await import('idb-keyval');
    const prefix = `key-pin:${user.value?.id ?? 'anon'}:${ctx}:v`;
    for (const k of await list()) {
        if (typeof k === 'string' && k.startsWith(prefix) && /^\d+$/.test(k.slice(prefix.length))) await del(k);
    }
    await del(topSlot(ctx));
}
