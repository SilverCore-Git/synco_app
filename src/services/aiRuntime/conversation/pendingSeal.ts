/**
 * Attente scellée et décision authentifiée (synco_ai_runtime/docs/plan/05 §6.2, revue L20 SR1).
 *
 * - Le worker écrit `pendingToolCall.args` scellé sous `CK` : `gcm1:`, AAD `sessionId:<toolCallId>:pending_tool_call`,
 *   clair `{ v: 2, id, name, args, nonce, guard, accepted }`. `id` est lié par l'AAD, `name` recopié : le serveur ne
 *   peut ni renommer l'appel, ni présenter les arguments d'un autre, ni retirer la garde web (`guard`).
 * - Le snapshot (chiffré sous `CK` en entier) porte la même attente en clair, avec `nonce` et `guard`.
 * - La décision `confirm` porte `value` : `gcm1:` sous `CK`, AAD `sessionId:<toolCallId>:confirm:<nonce>`, clair
 *   `{ v: 1, decision }`. Le worker refuse toute autre décision : le serveur ne peut plus confirmer à la place de
 *   l'utilisateur, ni rejouer la décision d'une autre attente.
 *
 * L'ancien format (`args` sous `__pending__`, `guard` à part) n'a pas d'aléa : il n'est jamais confirmable ; le worker
 * le réécrit au nouveau format dès qu'une décision arrive (`stale_decision`).
 */
import { decryptAiFieldStrict, encryptAiFieldStrict } from '@/assets/utils/aiActionPlan';
import { isValidId } from '@/assets/utils/runtimeCert';

export const PENDING_TOOL_CALL_FIELD = 'pending_tool_call';
export const PENDING_SEAL_VERSION = 2;
export const CONFIRM_VERSION = 1;
export const confirmField = (nonce: string): string => `confirm:${nonce}`;

export type ConfirmDecision = 'accept' | 'reject';

/** Ce que l'app tient de l'attente authentifiée : jamais d'un champ en clair servi par l'API. */
export interface PendingSeal {
    id: string;
    name: string;
    nonce: string;
    /** Clair de la garde web `{ v: 1, reasons, spans }`, ou `null`. */
    guard: string | null;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Attente du snapshot (déjà déchiffré sous `CK`) : authentique, `nonce` requis. */
export function snapshotPendingSeal(pending: unknown, toolCallId: string): PendingSeal | null {
    if (!isRec(pending) || pending.id !== toolCallId || typeof pending.name !== 'string') return null;
    if (typeof pending.nonce !== 'string' || !isValidId(pending.nonce)) return null;
    return { id: toolCallId, name: pending.name, nonce: pending.nonce, guard: typeof pending.guard === 'string' ? pending.guard : null };
}

/** Attente servie par l'API (chiffrée) : ouverte sous l'AAD de l'appel ; `null` si ancien format, forgée ou autre appel. */
export async function openPendingSeal(ck: CryptoKey | Uint8Array, sessionId: string, pending: unknown, toolCallId: string): Promise<PendingSeal | null> {
    if (!isRec(pending) || pending.id !== toolCallId || typeof pending.name !== 'string' || typeof pending.args !== 'string') return null;
    if (!isValidId(toolCallId)) return null;
    let v: unknown;
    try {
        v = JSON.parse(await decryptAiFieldStrict(ck, sessionId, toolCallId, PENDING_TOOL_CALL_FIELD, pending.args));
    } catch {
        return null;
    }
    if (!isRec(v) || v.v !== PENDING_SEAL_VERSION || v.id !== toolCallId || v.name !== pending.name) return null;
    if (typeof v.nonce !== 'string' || !isValidId(v.nonce)) return null;
    return { id: toolCallId, name: v.name, nonce: v.nonce, guard: typeof v.guard === 'string' ? v.guard : null };
}

export interface PendingSealSources {
    /** `pendingToolCall` du dernier snapshot (clair, authentifié par `CK`). */
    snapshotPending(): unknown;
    /** `pendingToolCall` relu par l'API (chiffré). */
    fetchPending(): Promise<unknown>;
    openKey(): Promise<CryptoKey | Uint8Array>;
}

/** Attente authentifiée de l'appel `toolCallId` : le snapshot d'abord, sinon l'API ouverte sous `CK`. */
export async function resolvePendingSeal(src: PendingSealSources, sessionId: string, toolCallId: string): Promise<PendingSeal | null> {
    const fromSnapshot = snapshotPendingSeal(src.snapshotPending(), toolCallId);
    if (fromSnapshot) return fromSnapshot;
    return openPendingSeal(await src.openKey(), sessionId, await src.fetchPending(), toolCallId);
}

/** Valeur de la trame `confirm` pour l'attente (`toolCallId`, `nonce`). */
export function sealConfirm(ck: CryptoKey | Uint8Array, sessionId: string, toolCallId: string, nonce: string, decision: ConfirmDecision): Promise<string> {
    if (!isValidId(nonce)) throw new Error('pending_unverified');
    return encryptAiFieldStrict(ck, sessionId, toolCallId, confirmField(nonce), JSON.stringify({ v: CONFIRM_VERSION, decision }));
}
