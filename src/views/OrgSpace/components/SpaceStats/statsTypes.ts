// Miroir de synco_api/src/services/spaceStats/types.ts : garder les deux alignés.
export type Granularity = 'day' | 'week' | 'month';

export interface StatsUser {
    id: string;
    name: string;
    avatarUrl: string | null;
}

export interface StatsTag {
    id: string;
    name: string;
    color: string;
}

export interface StatsPeriodInfo {
    from: string;
    to: string;
    timezone: string;
    granularity: Granularity;
    buckets: string[];
}

export interface DurationStats {
    medianHours: number | null;
    p90Hours: number | null;
    sample: number;
}

export type StatsScopeKind = 'org' | 'space';

export interface StatsSpaceRef {
    id: string;
    name: string;
    logo: string | null;
}

/** Portées que l'utilisateur peut consulter (Paramètres > Statistiques). */
export interface StatsScopesResponse {
    org: boolean;
    spaces: StatsSpaceRef[];
}

export interface TaskStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    /** Premier évènement d'historique de l'espace : avant, temps de cycle et réouvertures sont inconnus. */
    historySince: string | null;
    canSeeMembers: boolean;
    kpis: {
        total: number;
        todo: number;
        inProgress: number;
        done: number;
        archived: number;
        overdue: number;
        dueSoon: number;
        unassigned: number;
        noDueDate: number;
        created: number;
        completed: number;
        reopened: number;
        previous: { created: number; completed: number };
        leadTime: DurationStats;
        cycleTime: DurationStats;
        onTime: { onTime: number; late: number; rate: number | null };
        withFiles: number;
        subtasks: { total: number; done: number };
    };
    flow: Array<{ bucket: string; created: number; completed: number; open: number }>;
    age: Array<{ label: string; count: number }>;
    stuck: Array<{ id: string; title: string; spaceId: string | null; since: string; assigneeIds: string[] }>;
    overdueTasks: Array<{ id: string; title: string; spaceId: string | null; dueDate: string; assigneeIds: string[] }>;
    members: Array<{
        userId: string;
        open: number;
        inProgress: number;
        completed: number;
        overdue: number;
        created: number;
        leadTimeMedianHours: number | null;
    }>;
    /** tagId null = tâches sans tag. */
    tags: Array<{ tagId: string | null; total: number; open: number; completed: number; overdue: number }>;
    lists: Array<{ id: string; title: string; total: number; done: number }>;
    /** Portée organisation seulement : une ligne par space (spaceId null = tâches hors space). */
    spaces: Array<{ spaceId: string | null; total: number; open: number; completed: number; overdue: number }>;
    /** [jour 0 = lundi][heure 0-23] */
    heatmap: { created: number[][]; completed: number[][] };
    users: StatsUser[];
    tagsMeta: StatsTag[];
    spacesMeta: StatsSpaceRef[];
}

export type FileFamily = 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'archive' | 'text' | 'other';

export interface FileStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    canSeeMembers: boolean;
    kpis: {
        files: number;
        bytes: number;
        folders: number;
        added: number;
        addedBytes: number;
        previous: { added: number; addedBytes: number };
        dormant: { files: number; bytes: number };
    };
    /** Réservé à ORG_STORAGE (même règle que Paramètres > Stockage). */
    quota: { orgUsed: number; orgMax: number } | null;
    series: Array<{ bucket: string; uploads: number; bytes: number; cumulativeBytes: number }>;
    types: Array<{ family: FileFamily; files: number; bytes: number }>;
    members: Array<{ userId: string; files: number; bytes: number; added: number; lastAt: string | null }>;
    /** Dossiers de premier niveau, totaux sous-dossiers compris ; id null = racine de l'espace. */
    folders: Array<{ id: string | null; name: string; color: string | null; files: number; bytes: number }>;
    largest: Array<{ id: string; name: string; mimeType: string; size: number; ownerId: string; spaceId: string | null; folderId: string | null; createdAt: string }>;
    origin: Record<'space' | 'messages' | 'tasks', { files: number; bytes: number }>;
    /** Portée organisation seulement : une ligne par space (spaceId null = hors space : DM, dossiers d'organisation…). */
    spaces: Array<{ spaceId: string | null; files: number; bytes: number }>;
    tasks: { filesLinkedToTasks: number; tasksWithFiles: number; tasksTotal: number };
    tags: Array<{ tagId: string; files: number; bytes: number }>;
    users: StatsUser[];
    tagsMeta: StatsTag[];
    spacesMeta: StatsSpaceRef[];
}

// ── Pages ajoutées (synco_api d0d6d30, services/spaceStats/moduleStats.ts) ──

/** [jour 0 = lundi][heure 0-23] */
export type HourGrid = number[][];

export interface OverviewStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    activeMembers: number;
    previousActiveMembers: number;
    memberCount: number;
    series: Array<{ bucket: string; active: number }>;
    spaces: Array<{ spaceId: string; actions: number }>;
    spacesMeta: StatsSpaceRef[];
    truncated: boolean;
}

export interface MessageStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    canSeeMembers: boolean;
    kpis: { messages: number; previous: number; authors: number; reactions: number; replies: number; webhookMessages: number; pinned: number; activeChannels: number };
    series: Array<{ bucket: string; messages: number }>;
    heatmap: HourGrid;
    /** `name` null : salon privé dont l'utilisateur n'est pas membre. */
    channels: Array<{ threadId: string; messages: number; name: string | null; spaceId: string | null }>;
    members: Array<{ userId: string; messages: number }>;
    channelCount: number;
    memberCount: number;
    truncated: boolean;
    users: StatsUser[];
    spacesMeta: StatsSpaceRef[];
}

export interface AgendaStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    canSeeMembers: boolean;
    kpis: { events: number; previous: number; meetingHours: number; invitations: number; accepted: number; declined: number; tentative: number; pending: number };
    series: Array<{ bucket: string; events: number; hours: number }>;
    heatmap: HourGrid;
    organizers: Array<{ userId: string; events: number; hours: number }>;
    pendingUpcoming: Array<{ id: string; startAt: string; pending: number; title: string | null }>;
    connections: { total: number; byProvider: Record<string, number> };
    memberCount: number;
    users: StatsUser[];
}

export interface AiStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    usageMonths: string[];
    kpis: { requests: number; inputTokens: number; outputTokens: number; users: number; conversations: number; previousConversations: number };
    months: Array<{ month: string; requests: number; tokens: number }>;
    providers: Array<{ provider: string; requests: number; tokens: number }>;
    series: Array<{ bucket: string; conversations: number }>;
    plans: { done: number; rejected: number; expired: number; open: number; other: number; total: number };
    memberCount: number;
}

export interface WhiteboardStatsResponse {
    scope: StatsScopeKind;
    period: StatsPeriodInfo;
    kpis: { boards: number; created: number; updated: number; authors: number; bytes: number };
    series: Array<{ bucket: string; updated: number }>;
    age: { week: number; month: number; quarter: number; older: number };
    memberCount: number;
}
