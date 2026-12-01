/**
 * « Mes données » (R6, C2 §8-§10, PC122-PC124) : accès à `/api/me/privacy/*` et petites fonctions pures
 * d'affichage. Rien ici n'est lu depuis l'URL ou le corps : l'API filtre sur l'identité du jeton.
 */
import sfetch from '@/assets/utils/sfetch';

export type Protection = 'clear' | 'server_encrypted' | 'e2ee';

export interface InventoryItem {
    dataTypeId: string;
    label: string;
    purpose: string;
    theme: string;
    protection: readonly Protection[];
    retention: string;
    count: number | null;
    nextDeletionAt?: string | null;
    export: string;
    outside: boolean;
}

export type ExportStatus = 'PENDING' | 'READY' | 'FAILED';

export interface ExportView {
    id: string;
    status: ExportStatus;
    createdAt: string;
    expiresAt: string;
    sizeBytes: number | null;
    errorCode: string | null;
}

export type AccessAction = 'file_opened' | 'file_viewed' | 'export_started' | 'erasure';

export interface AccessLogEntry {
    at: string;
    request: string;
    action: AccessAction;
    reason: string | null;
}

export interface OwnRequest {
    id: string;
    number: string;
    type: string;
    channel: string;
    status: string;
    receivedAt: string;
    dueAt: string;
    extendedDueAt: string | null;
    closedAt: string | null;
    needsConfirmation: boolean;
}

/** Ordre et titres des thèmes du catalogue (même ordre que la page publique). */
export const THEMES: ReadonlyArray<{ id: string; title: string; icon: string }> = [
    { id: 'account', title: 'Compte et sécurité', icon: 'bi bi-person-badge-fill' },
    { id: 'org', title: 'Organisations', icon: 'bi bi-diagram-3-fill' },
    { id: 'content', title: 'Contenus', icon: 'bi bi-chat-square-text-fill' },
    { id: 'notifications', title: 'Notifications', icon: 'bi bi-bell-fill' },
    { id: 'ai', title: 'Synco AI', icon: 'bi bi-stars' },
    { id: 'support', title: 'Aide et conformité', icon: 'bi bi-life-preserver' },
    { id: 'outside', title: 'Gardé ailleurs', icon: 'bi bi-box-arrow-up-right' },
];

export function groupByTheme(items: readonly InventoryItem[]): Array<{ id: string; title: string; icon: string; items: InventoryItem[] }> {
    const known = new Set(THEMES.map((theme) => theme.id));
    const groups = THEMES.map((theme) => ({ ...theme, items: items.filter((item) => item.theme === theme.id) }));
    const rest = items.filter((item) => !known.has(item.theme));
    if (rest.length > 0) groups.push({ id: 'other', title: 'Autres', icon: 'bi bi-three-dots', items: rest });
    return groups.filter((group) => group.items.length > 0);
}

/** Ce qui est illisible pour Synco (E2EE) ou chiffré au repos : deux niveaux seulement, le plus protecteur d'abord. */
export function protectionLabel(protection: readonly Protection[]): { icon: string; text: string; tone: 'e2ee' | 'server' | 'clear' } {
    if (protection.includes('e2ee')) return { icon: 'bi bi-lock-fill', text: 'Illisible pour Synco', tone: 'e2ee' };
    if (protection.includes('server_encrypted')) return { icon: 'bi bi-key-fill', text: 'Chiffré au repos', tone: 'server' };
    return { icon: 'bi bi-eye-fill', text: 'Lisible par Synco', tone: 'clear' };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** « 6 jours », « moins d'un jour » ; `null` si la date est passée ou invalide. */
export function remainingText(iso: string, now: number): string | null {
    const target = Date.parse(iso);
    if (Number.isNaN(target) || target <= now) return null;
    const days = Math.floor((target - now) / DAY_MS);
    if (days < 1) return "moins d'un jour";
    return days === 1 ? '1 jour' : `${days} jours`;
}

export function sizeText(bytes: number | null): string {
    if (bytes === null) return '';
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
    return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}

export const ACCESS_ACTION_TEXT: Readonly<Record<AccessAction, string>> = {
    file_opened: 'Fiche ouverte par l’équipe Synco',
    file_viewed: 'Fiche consultée par l’équipe Synco',
    export_started: 'Export de vos données lancé pour vous',
    erasure: 'Effacement de vos données exécuté',
};

export const REQUEST_STATUS_TEXT: Readonly<Record<string, string>> = {
    RECEIVED: 'Reçue',
    IDENTITY_PENDING: 'Identité à confirmer',
    IN_PROGRESS: 'En cours',
    BLOCKED: 'Bloquée',
    DONE: 'Faite',
    REFUSED: 'Refusée',
};

export function accessActionText(action: string): string {
    return (ACCESS_ACTION_TEXT as Readonly<Record<string, string>>)[action] ?? 'Accès à votre fiche';
}

/** Le premier export prêt (liste triée du plus récent au plus ancien) : celui qu'on propose de télécharger. */
export function readyExport(exports: readonly ExportView[]): ExportView | null {
    return exports.find((entry) => entry.status === 'READY') ?? null;
}

export function pendingExport(exports: readonly ExportView[]): ExportView | null {
    return exports.find((entry) => entry.status === 'PENDING') ?? null;
}

export const EXPORT_ERRORS: Readonly<Record<string, string>> = {
    already_running: 'Un export est déjà en préparation.',
    too_many: 'Trois exports par jour au plus : réessayez demain.',
    too_large: 'Cet export dépasse 40 Mo : une nouvelle tentative échouerait. Faites plutôt une demande d’accès.',
    not_found: 'Cet export n’existe plus.',
    expired: 'Cet export a expiré : demandez-en un nouveau.',
};

export function errorText(code: string | undefined, fallback: string): string {
    return (code && EXPORT_ERRORS[code]) || fallback;
}

/**
 * Un compte banni ne voit que « Mes données » (PC123) : l'API ne laisse passer que `/api/me/privacy`, et
 * l'app n'affiche, à la place de l'écran de bannissement, que cette route.
 */
export const MY_DATA_ROUTE_NAME = 'MyData';
export const MY_DATA_PATH = '/mes-donnees';

export function bannedMayShowRoute(routeName: unknown): boolean {
    return routeName === MY_DATA_ROUTE_NAME;
}

async function readError(response: Response): Promise<string | undefined> {
    const body: unknown = await response.json().catch(() => null);
    if (typeof body === 'object' && body !== null && 'error' in body && typeof (body as { error: unknown }).error === 'string') {
        return (body as { error: string }).error;
    }
    return undefined;
}

export class MyDataError extends Error {
    readonly status: number;
    readonly code: string | undefined;
    constructor(status: number, code: string | undefined) {
        super(code ?? `http_${status}`);
        this.name = 'MyDataError';
        this.status = status;
        this.code = code;
    }
}

async function getJson<T>(path: string): Promise<T> {
    const response = await sfetch(`/api/me/privacy${path}`);
    if (!response.ok) throw new MyDataError(response.status, await readError(response));
    return (await response.json()) as T;
}

/** `localRateLimit` : le 429 est traité par l'appelant, sans le décompte plein écran global de sfetch. */
export function postInit(body: unknown, localRateLimit: boolean): { method: 'POST'; localRateLimit?: true; body?: string } {
    return { method: 'POST', ...(localRateLimit ? { localRateLimit: true as const } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
}

async function postJson<T>(path: string, body?: unknown, localRateLimit = false): Promise<T> {
    const response = await sfetch(`/api/me/privacy${path}`, postInit(body, localRateLimit));
    if (!response.ok) throw new MyDataError(response.status, await readError(response));
    return (await response.json()) as T;
}

export const fetchInventory = async (): Promise<InventoryItem[]> => (await getJson<{ types: InventoryItem[] }>('/')).types;
export const fetchExports = async (): Promise<ExportView[]> => (await getJson<{ exports: ExportView[] }>('/export')).exports;
export const fetchAccessLog = async (): Promise<AccessLogEntry[]> => (await getJson<{ entries: AccessLogEntry[] }>('/access-log')).entries;
export const fetchRequests = async (): Promise<OwnRequest[]> => (await getJson<{ requests: OwnRequest[] }>('/requests')).requests;
/** 429 `too_many` (3 exports par jour) : message local, pas de RateLimitOverlay global. */
export const startExport = (): Promise<{ id: string; status: ExportStatus }> => postJson('/export', undefined, true);
export const requestAccess = (): Promise<OwnRequest> => postJson('/requests', { type: 'ACCESS' });
export const requestErasure = (): Promise<OwnRequest> => postJson('/requests', { type: 'ERASURE' });
export const confirmRequest = (id: string): Promise<OwnRequest> => postJson(`/requests/${encodeURIComponent(id)}/confirm`);

/** Télécharge l'archive : l'expiration est contrôlée par l'API à ce moment-là (410 → « expiré »). */
export async function downloadExport(id: string): Promise<Blob> {
    const response = await sfetch(`/api/me/privacy/export/${encodeURIComponent(id)}?download=1`);
    if (!response.ok) throw new MyDataError(response.status, await readError(response));
    return await response.blob();
}
