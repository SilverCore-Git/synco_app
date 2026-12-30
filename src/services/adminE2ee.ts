import sfetch from '@/assets/utils/sfetch';

/** Suivi de la migration E2EE v5 (D12) : /api/admin/e2ee, réservé aux administrateurs Synco. */
export type E2eeVersion = 'none' | 'legacy' | 'v2' | 'v3' | 'v4' | 'v5';

export interface MigrationSchedule { open: boolean; opensAt: string | null; deadline: string | null; deadlinePassed: boolean }
export interface E2eeOverview extends MigrationSchedule { totals: Record<E2eeVersion, number>; total: number }
export interface E2eeUserRow { id: string; name: string; email: string; avatarUrl: string | null; version: E2eeVersion; remindedAt: string | null; forced: boolean }
export interface E2eeUserDetail extends MigrationSchedule {
    id: string; name: string; email: string; avatarUrl: string | null; version: E2eeVersion;
    v5At: string | null; devices: number; preparedDevices: number; banned: boolean;
    remindedAt: string | null; nextReminderAt: string | null; forcedAt: string | null;
}

export const VERSION_LABEL: Record<E2eeVersion, string> = {
    v5: 'v5', v4: 'v4', v3: 'v3', v2: 'v2', legacy: 'Ancien format', none: 'Non configuré',
};

async function call<T>(path: string, method = 'GET'): Promise<T> {
    const res = await sfetch(`/api/admin/e2ee${path}`, { method });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Le serveur n\'a pas répondu comme prévu.');
    return body as T;
}

const userPath = (id: string) => `/users/${encodeURIComponent(id)}`;

export const adminE2ee = {
    overview: () => call<E2eeOverview>('/overview'),
    users(query: { q?: string; version?: E2eeVersion | ''; cursor?: string }) {
        const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
        return call<{ users: E2eeUserRow[]; next: string | null }>(`/users?${params}`);
    },
    user: (id: string) => call<E2eeUserDetail>(userPath(id)),
    remind: (id: string) => call<E2eeUserDetail>(`${userPath(id)}/remind`, 'POST'),
    force: (id: string, forced: boolean) => call<E2eeUserDetail>(`${userPath(id)}/force`, forced ? 'POST' : 'DELETE'),
};

export const needsMigration = (version: E2eeVersion) => version !== 'none' && version !== 'v5';
