// Formes des réponses de /api/admin/privacy/* (R3/R4), portées de synco_admin (R5).

export type DataTheme = 'account' | 'org' | 'content' | 'notifications' | 'ai' | 'support' | 'outside';
export type Protection = 'clear' | 'server_encrypted' | 'e2ee';
export type LegalBasis = 'contract' | 'legitimate_interest' | 'consent' | 'legal_obligation';
export type PersonalData = 'direct' | 'pseudonymous' | 'none';
export type PurgeStatus = 'running' | 'not_scheduled' | 'missing' | 'planned' | 'cascade' | 'on_event' | 'outside';

export interface AccessInfo {
    referent: boolean;
    superAdmin: boolean;
}

export interface CatalogRetention {
    kind: 'fixed' | 'decided' | 'lifetime';
    days?: number;
    minDays?: number;
    maxDays?: number;
    orgOverridable: boolean;
    decision?: string;
    summary: string;
}

export interface CatalogDataType {
    id: string;
    label: string;
    purpose: string;
    theme: DataTheme;
    personal: PersonalData;
    protection: Protection[];
    legalBasis: LegalBasis;
    legalReviewed: boolean;
    retention: CatalogRetention;
    purgeStatus: PurgeStatus;
    purgeJob?: string;
    processors: string[];
}

export interface CatalogProcessor {
    id: string;
    name: string;
}

export interface CatalogPayload {
    format: 'catalog';
    count: { total: number; inDatabase: number; outside: number };
    themes: Record<DataTheme, string>;
    processors: CatalogProcessor[];
    dataTypes: CatalogDataType[];
}

export interface OverviewItem {
    dataTypeId: string;
    label: string;
    theme: string;
    protection: string[];
    purgeStatus: string;
    purgeJob: string | null;
    retention: string;
    effectiveDays: number | null;
    rows: number | null;
    estimatedBytes: number | null;
    measuredAt: string | null;
    nextDeletionAt: string | null;
    orgRows?: number | null;
    orgEstimatedBytes?: number | null;
    preciseRows?: number;
    preciseBytes?: number;
    preciseExact?: boolean;
}

export interface Overview {
    orgId: string | null;
    measuredAt: string | null;
    totals: { estimatedBytes: number; fileBytes: number };
    study: { id: string; finishedAt: string } | null;
    items: OverviewItem[];
}

export interface OrgSearchResult {
    items: Array<{ id: string; name: string }>;
    nextCursor: string | null;
}

export interface JobStatus {
    jobId: string;
    dataTypeId: string | null;
    intervalMs: number;
    lastStartedAt: string | null;
    lastSuccessAt: string | null;
    lastDeleted: number;
    lastErrorCode: string | null;
    consecutiveFailures: number;
    backlog: number;
    running: boolean;
}

export type AlertCode = 'no_success' | 'consecutive_failures' | 'backlog_growing' | 'request_late' | 'request_due_2d' | 'request_due_7d';

export interface PrivacyAlert {
    level: 'red' | 'orange';
    code: AlertCode;
    jobId?: string;
    request?: string;
    dueAt?: string;
}

export interface AdminLogRow {
    id: string;
    at: string;
    actorId: string;
    action: string;
    dataTypeId: string | null;
    orgId: string | null;
    subjectRef: string | null;
    reason: string | null;
    count: number | null;
}

export interface Page<T> {
    items: T[];
    nextCursor: string | null;
}

export interface PurgePreview {
    count: number;
    estimatedBytes: number | null;
    cutoff: string;
    previewToken: string;
    expiresAt: string;
}

export interface PurgeExecution {
    deleted: number;
    remaining: number;
}

export interface RetentionView {
    dataTypeId: string;
    label: string;
    orgOverridable: boolean;
    catalogDays: number | null;
    minDays: number | null;
    maxDays: number | null;
    effectiveDays: number | null;
    global: { days: number; setAt: string; reason: string } | null;
    orgs: Array<{ orgId: string; days: number; setAt: string }>;
    nextCursor: string | null;
}

export interface OrgRetentionView {
    dataTypeId: string;
    orgId: string;
    effectiveDays: number | null;
    override: { days: number; setAt: string; reason: string } | null;
}

export interface RetentionPreviewRequired {
    status: 'preview_required';
    count: number;
    previewToken: string;
    expiresAt: string;
    currentDays: number;
    newDays: number;
}

export type SetRetentionResult = { status: 'saved'; days: number } | RetentionPreviewRequired;
export type ResetRetentionResult = { status: 'reset'; removed: number } | RetentionPreviewRequired;

export interface StudyView {
    id: string;
    status: 'RUNNING' | 'DONE' | 'CANCELED' | 'FAILED';
    startedAt: string;
    finishedAt: string | null;
    cancelRequested: boolean;
    currentType: string | null;
    typesDone: number;
    typesTotal: number;
    rowsMeasured: number;
    bytesMeasured: number;
    errorCode: string | null;
}

export const REQUEST_TYPES = ['ACCESS', 'PORTABILITY', 'ERASURE', 'RECTIFICATION', 'OPPOSITION', 'RESTRICTION'] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];
export type RequestStatus = 'RECEIVED' | 'IDENTITY_PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'DONE' | 'REFUSED';
export const STATUS_CODES = ['org_owner', 'identity_unconfirmed', 'legal_hold', 'manifestly_unfounded', 'excessive', 'erase_incomplete', 'other'] as const;
export const EXTENSION_REASONS = ['complexity', 'volume'] as const;

export interface RequestView {
    id: string;
    number: string;
    type: RequestType;
    channel: 'APP' | 'EMAIL' | 'MAIL';
    status: RequestStatus;
    statusCode: string | null;
    hasAccount: boolean;
    receivedAt: string;
    dueAt: string;
    extendedDueAt: string | null;
    extensionReason: string | null;
    closedAt: string | null;
    handledById: string | null;
    subjectFileOpenUntil: string | null;
}

export interface SubjectItem {
    dataTypeId: string;
    label: string;
    purpose: string;
    theme: string;
    protection: string[];
    retention: string;
    count: number | null;
    export: string;
    outside: boolean;
}

export interface SubjectFile {
    request: RequestView;
    types: SubjectItem[];
}

export interface CreateRequestInput {
    type: RequestType;
    channel: 'EMAIL' | 'MAIL';
    subjectUserId?: string;
    subjectEmail?: string;
    receivedAt?: string;
}

const OPEN_STATUSES: readonly RequestStatus[] = ['RECEIVED', 'IDENTITY_PENDING', 'IN_PROGRESS', 'BLOCKED'];
export const isOpenRequest = (request: RequestView): boolean => OPEN_STATUSES.includes(request.status);
export const effectiveDue = (request: RequestView): string => request.extendedDueAt ?? request.dueAt;

/** Changements de statut permis depuis chaque statut (miroir de l'affichage ; le serveur tranche). */
export const TRANSITIONS: Readonly<Record<RequestStatus, readonly RequestStatus[]>> = {
    RECEIVED: ['IDENTITY_PENDING', 'IN_PROGRESS', 'REFUSED'],
    IDENTITY_PENDING: ['IN_PROGRESS', 'REFUSED'],
    IN_PROGRESS: ['BLOCKED', 'DONE', 'REFUSED'],
    BLOCKED: ['IN_PROGRESS', 'DONE', 'REFUSED'],
    DONE: [],
    REFUSED: [],
};
export const eraseConfirmPhrase = (request: Pick<RequestView, 'number'>): string => `EFFACER ${request.number}`;
