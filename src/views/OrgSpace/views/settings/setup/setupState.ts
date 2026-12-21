/**
 * État des parcours (fait le…, en cours à la question n) : `activeModules.setup`, écrit par
 * `PUT /api/orgs/:orgId/setup/:parcours` (synco_api orgSetup.ts). Une API antérieure n'a pas la route (404) : l'état
 * est alors gardé sur cet appareil, pour cette organisation, sans rien casser.
 */
import sfetch from '@/assets/utils/sfetch';
import { openedOrg, organizations } from '@/assets/var';
import type { ParcoursId } from './setupModel';

export interface SetupEntry { state: 'done' | 'progress'; step?: number; at: string; by: string }
export type SetupStates = Partial<Record<ParcoursId, SetupEntry>>;

const LOCAL_KEY = (orgId: string) => `synco-setup-${orgId}`;

const readLocal = (orgId: string): SetupStates => {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY(orgId)) || '{}') as SetupStates; } catch { return {}; }
};
const writeLocal = (orgId: string, states: SetupStates) => {
    try { localStorage.setItem(LOCAL_KEY(orgId), JSON.stringify(states)); } catch { /* stockage indisponible : rien de grave */ }
};

const isEntry = (v: unknown): v is SetupEntry => !!v && typeof v === 'object'
    && ((v as SetupEntry).state === 'done' || (v as SetupEntry).state === 'progress') && typeof (v as SetupEntry).at === 'string';

/** L'état connu : celui de l'organisation, complété par celui de cet appareil (ancienne API). */
export function readSetupStates(orgId: string, activeModules: unknown): SetupStates {
    const raw = (activeModules as { setup?: unknown } | null | undefined)?.setup;
    const fromOrg: SetupStates = {};
    if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (isEntry(v)) fromOrg[k as ParcoursId] = v;
    return { ...readLocal(orgId), ...fromOrg };
}

/** Reporte l'état dans l'organisation chargée : l'accueil (carte Configuration) le lit sans attendre un rechargement. */
function storeInOrg(orgId: string, setup: SetupStates) {
    for (const org of [openedOrg.value, organizations.value.find(o => o.id === orgId)]) {
        if (org?.id === orgId) org.activeModules = { ...(org.activeModules || {}), setup } as typeof org.activeModules;
    }
}

/** Écrit l'état d'un parcours ; renvoie l'état complet, ou null si rien n'a pu être écrit nulle part. */
export async function writeSetupState(orgId: string, parcours: ParcoursId, state: 'done' | 'progress', step?: number, userId = ''): Promise<SetupStates | null> {
    try {
        const res = await sfetch(`/api/orgs/${orgId}/setup/${parcours}`, { method: 'PUT', body: JSON.stringify({ state, ...(step !== undefined && { step }) }) });
        if (res.ok) {
            const body = await res.json() as { setup?: SetupStates };
            if (body.setup) storeInOrg(orgId, body.setup);
            return body.setup ?? null;
        }
        if (res.status !== 404) return null;
    } catch {
        return null;
    }
    const local = readLocal(orgId);
    local[parcours] = { state, at: new Date().toISOString(), by: userId, ...(state === 'progress' && step !== undefined && { step }) };
    writeLocal(orgId, local);
    return local;
}
