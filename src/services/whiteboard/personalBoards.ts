/**
 * Tableaux blancs personnels côté appareil : appels à `/api/orgs/:orgId/whiteboards` (synco_api `routes/whiteboards.ts`),
 * clé `WK` et chiffrement. L'API ne voit que des `gcm1:` ; titres et scènes sont déchiffrés ici, dans la fenêtre
 * principale seulement (la seule qui a la clé privée, après le PIN).
 *
 * `WK` : tirée ici à la première utilisation, scellée pour soi (RSA-OAEP, `wrapAiSessionKeyForMember`), déposée par
 * `POST /key`, puis gardée en mémoire en `CryptoKey` non extractable. Épinglée sur l'appareil (`wb:<orgId>:<userId>`) :
 * si l'API servait plus tard une autre clé sous la même version, elle serait refusée (KeyChangedError).
 */
import sfetch from '@/assets/utils/sfetch';
import { user } from '@/assets/var';
import { privateKey, E2EEUnloked, unwrapAiSessionKey, verifiedOwnPublicKey, wrapAiSessionKeyForMember } from '@/assets/utils/crypto';
import { pinOrCheckKey } from '@/assets/utils/keyPinning';
import { registerKeyCache } from '@/assets/utils/keyCaches';
import { emptyBoardJson, encodeBoard } from './boardFile';
import { importWhiteboardKey, newWhiteboardKeyBytes, openBoardField, sealBoardField, whiteboardContext, type FieldIds } from './personalBoardCrypto';

export type PersonalBoardErrorCode =
    | 'locked'
    | 'key_changed'
    | 'not_found'
    | 'board_changed'
    | 'too_many_boards'
    | 'too_large'
    | 'network'
    | 'decrypt'
    | 'module_disabled';

export class PersonalBoardError extends Error {
    readonly code: PersonalBoardErrorCode;
    /** `board_changed` : révision actuellement enregistrée. */
    readonly revision?: number;
    constructor(code: PersonalBoardErrorCode, revision?: number) {
        super(PERSONAL_BOARD_MESSAGES[code]);
        this.name = 'PersonalBoardError';
        this.code = code;
        if (revision !== undefined) this.revision = revision;
    }
}

export const PERSONAL_BOARD_MESSAGES: Record<PersonalBoardErrorCode, string> = {
    locked: 'Déverrouillez Synco avec votre code PIN pour ouvrir vos tableaux blancs.',
    key_changed: 'La clé de vos tableaux blancs a changé de manière inattendue : par sécurité, elle n’est pas utilisée.',
    not_found: 'Ce tableau blanc n’existe plus.',
    board_changed: 'Ce tableau a été modifié ailleurs.',
    too_many_boards: 'Vous avez atteint le nombre maximal de tableaux blancs. Supprimez-en un pour en créer un nouveau.',
    too_large: 'Le tableau dépasse la taille maximale (20 Mo). Retirez des images.',
    network: 'Le serveur ne répond pas. Vos modifications seront enregistrées dès que possible.',
    decrypt: 'Ce tableau n’a pas pu être déchiffré.',
    module_disabled: 'Le module Tableau blanc n’est pas activé pour cette organisation.',
};

export interface BoardSummary {
    id: string;
    title: string;
    revision: number;
    sceneBytes: number;
    createdAt: string;
    updatedAt: string;
}

export interface OpenedBoard extends BoardSummary {
    /** JSON Excalidraw (format `serializeAsJSON`), à repasser par `restore` avant usage. */
    json: string;
}

interface RemoteSummary {
    id: string;
    wkVersion: number;
    title: string;
    sceneBytes: number;
    revision: number;
    createdAt: string;
    updatedAt: string;
}

const base = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/whiteboards`;

async function request(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    let res: Response;
    try {
        res = await sfetch(path, body === undefined ? { method } : { method, body: JSON.stringify(body) });
    } catch {
        throw new PersonalBoardError('network');
    }
    let parsed: any = null;
    try { parsed = await res.json(); } catch { /* corps vide */ }
    return { status: res.status, body: parsed };
}

const fail = (status: number, body: any): never => {
    const code = typeof body?.error === 'string' ? body.error : '';
    // Garde checkWhiteboardEnabled de l'API : pas une panne, inutile de réessayer.
    if (status === 403 && body?.code === 'module_disabled') throw new PersonalBoardError('module_disabled');
    if (code === 'board_changed') throw new PersonalBoardError('board_changed', typeof body.revision === 'number' ? body.revision : undefined);
    if (code === 'too_many_boards') throw new PersonalBoardError('too_many_boards');
    if (code === 'too_large' || status === 413) throw new PersonalBoardError('too_large');
    if (status === 404) throw new PersonalBoardError('not_found');
    throw new PersonalBoardError('network');
};

// --- clé WK ---------------------------------------------------------------------------------------------------------

interface LoadedKey { wkVersion: number; key: CryptoKey }
const keys = new Map<string, Promise<LoadedKey>>();

registerKeyCache(() => keys.clear());

const currentUserId = (): string => {
    const id = user.value?.id;
    if (!id || !E2EEUnloked.value) throw new PersonalBoardError('locked');
    return id;
};

async function loadKey(orgId: string, userId: string): Promise<LoadedKey> {
    // v4 : clé RSA ; v5 : identité dans le Worker (priv vaut null, le scellé pq1 s'ouvre par le Worker).
    if (!E2EEUnloked.value) throw new PersonalBoardError('locked');
    const priv = privateKey.value;
    const ctx = whiteboardContext(orgId, userId);

    const open = async (wkVersion: number, raw: ArrayBuffer | Uint8Array): Promise<LoadedKey> => {
        try {
            await pinOrCheckKey(raw instanceof Uint8Array ? raw.slice().buffer : raw, ctx, wkVersion);
        } catch {
            throw new PersonalBoardError('key_changed');
        }
        return { wkVersion, key: await importWhiteboardKey(raw) };
    };

    for (let attempt = 0; attempt < 2; attempt++) {
        const got = await request('GET', `${base(orgId)}/key`);
        if (got.status === 200) {
            let raw: ArrayBuffer;
            try {
                raw = await unwrapAiSessionKey(String(got.body.encryptedKey), priv, { ctx, version: Number(got.body.wkVersion) });
            } catch {
                throw new PersonalBoardError('decrypt');
            }
            try {
                if (raw.byteLength !== 32) throw new PersonalBoardError('decrypt');
                return await open(Number(got.body.wkVersion), raw);
            } finally {
                new Uint8Array(raw).fill(0);
            }
        }
        if (got.status !== 404) fail(got.status, got.body);

        // Première fois dans cette org : la clé est tirée ici et scellée pour soi.
        const pub = await verifiedOwnPublicKey(user.value?.publicKey);
        if (!pub) throw new PersonalBoardError('locked');
        const raw = newWhiteboardKeyBytes();
        try {
            const encryptedKey = await wrapAiSessionKeyForMember(raw.slice().buffer, pub, { ctx, version: 1 });
            const posted = await request('POST', `${base(orgId)}/key`, { wkVersion: 1, encryptedKey });
            if (posted.status === 201) return await open(1, raw);
            // Un autre appareil vient de la créer : on relit la sienne.
            if (posted.status !== 409) fail(posted.status, posted.body);
        } finally {
            raw.fill(0);
        }
    }
    throw new PersonalBoardError('network');
}

async function keyFor(orgId: string): Promise<{ userId: string; k: LoadedKey }> {
    const userId = currentUserId();
    const slot = `${userId}:${orgId}`;
    let p = keys.get(slot);
    if (!p) {
        p = loadKey(orgId, userId);
        keys.set(slot, p);
        p.catch(() => keys.delete(slot));
    }
    return { userId, k: await p };
}

// --- tableaux -------------------------------------------------------------------------------------------------------

const ids = (orgId: string, userId: string, boardId: string): FieldIds => ({ orgId, userId, boardId });

async function openSummary(orgId: string, userId: string, key: CryptoKey, r: RemoteSummary): Promise<BoardSummary> {
    let title: string;
    try {
        title = await openBoardField(key, ids(orgId, userId, r.id), 'title', r.title);
    } catch {
        title = 'Tableau illisible';
    }
    return { id: r.id, title, revision: r.revision, sceneBytes: r.sceneBytes, createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** Tous ses tableaux de l'org (500 au plus), du plus récemment modifié au plus ancien. */
export async function listPersonalBoards(orgId: string): Promise<BoardSummary[]> {
    const { userId, k } = await keyFor(orgId);
    const out: BoardSummary[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
        const r = await request('GET', `${base(orgId)}/${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
        if (r.status !== 200) fail(r.status, r.body);
        for (const b of r.body.boards as RemoteSummary[]) out.push(await openSummary(orgId, userId, k.key, b));
        cursor = r.body.next;
        if (!cursor) break;
    }
    return out;
}

export function defaultBoardTitle(now = new Date()): string {
    const when = now.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `Tableau du ${when}`;
}

export async function createPersonalBoard(orgId: string, title = defaultBoardTitle()): Promise<OpenedBoard> {
    const { userId, k } = await keyFor(orgId);
    const id = crypto.randomUUID();
    const json = emptyBoardJson();
    const f = ids(orgId, userId, id);
    const r = await request('POST', `${base(orgId)}/`, {
        id,
        wkVersion: k.wkVersion,
        title: await sealBoardField(k.key, f, 'title', title),
        scene: await sealBoardField(k.key, f, 'scene', json),
    });
    if (r.status !== 201) fail(r.status, r.body);
    return { ...(await openSummary(orgId, userId, k.key, r.body as RemoteSummary)), title, json };
}

export async function openPersonalBoard(orgId: string, boardId: string): Promise<OpenedBoard> {
    const { userId, k } = await keyFor(orgId);
    const r = await request('GET', `${base(orgId)}/${encodeURIComponent(boardId)}`);
    if (r.status !== 200) fail(r.status, r.body);
    const summary = await openSummary(orgId, userId, k.key, r.body as RemoteSummary);
    let json: string;
    try {
        json = await openBoardField(k.key, ids(orgId, userId, boardId), 'scene', String(r.body.scene));
    } catch {
        throw new PersonalBoardError('decrypt');
    }
    return { ...summary, json };
}

/** Enregistre la scène si personne ne l'a fait depuis `expectedRevision` ; sinon `board_changed` (à fusionner). */
export async function savePersonalBoard(orgId: string, boardId: string, json: string, expectedRevision: number): Promise<{ revision: number; updatedAt: string }> {
    try {
        encodeBoard(json, (JSON.parse(json) as { files?: Record<string, { dataURL?: unknown }> }).files ?? {});
    } catch {
        throw new PersonalBoardError('too_large');
    }
    const { userId, k } = await keyFor(orgId);
    const scene = await sealBoardField(k.key, ids(orgId, userId, boardId), 'scene', json);
    const r = await request('PUT', `${base(orgId)}/${encodeURIComponent(boardId)}`, { wkVersion: k.wkVersion, scene, expectedRevision });
    if (r.status !== 200) fail(r.status, r.body);
    return { revision: Number(r.body.revision), updatedAt: String(r.body.updatedAt) };
}

export async function renamePersonalBoard(orgId: string, boardId: string, title: string): Promise<void> {
    const { userId, k } = await keyFor(orgId);
    const clean = title.trim().slice(0, 200) || defaultBoardTitle();
    const r = await request('PATCH', `${base(orgId)}/${encodeURIComponent(boardId)}`, {
        wkVersion: k.wkVersion,
        title: await sealBoardField(k.key, ids(orgId, userId, boardId), 'title', clean),
    });
    if (r.status !== 200) fail(r.status, r.body);
}

export async function deletePersonalBoard(orgId: string, boardId: string): Promise<void> {
    const r = await request('DELETE', `${base(orgId)}/${encodeURIComponent(boardId)}`);
    if (r.status !== 204) fail(r.status, r.body);
}

// --- dernier tableau ouvert (par appareil) --------------------------------------------------------------------------

const lastSlot = (orgId: string) => `synco:whiteboard:last:${user.value?.id ?? 'anon'}:${orgId}`;
export function lastBoardId(orgId: string): string | null {
    try { return localStorage.getItem(lastSlot(orgId)); } catch { return null; }
}
export function rememberLastBoard(orgId: string, boardId: string | null): void {
    try {
        if (boardId) localStorage.setItem(lastSlot(orgId), boardId);
        else localStorage.removeItem(lastSlot(orgId));
    } catch { /* stockage indisponible */ }
}
