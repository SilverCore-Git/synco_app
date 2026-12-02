/**
 * `change_org_settings` hors runtime (régimes `server` et `client`, 15 §13.5, relecture I2) : la confirmation existante
 * (PendingActionBar) montre la même liste et la même section rouge que la carte du plan ; l'appareil exécute ensuite
 * chaque changement avec les routes normales de l'utilisateur (`applyConfigAction`), après avoir revérifié les
 * arguments (aucune clé) et RECONTRÔLÉ ses droits (15 §13.3 point 1 ; la route exécutée fait foi). Jamais `auto`, jamais
 * « Toujours accepter » (PC149). Pas un exécutant (aucun `export default`).
 */
import type { JsonObject, JsonValue } from '@/assets/utils/aiActionPlan';
import { CONFIG_TOOL, checkConfigArgs, configAllowed, isConfigKind, type ConfigKind, type ConfigRights } from './orgConfigArgs';
import type { PlanClientTool } from './registry';

export const MAX_CHANGES = 20;

export interface ConfigChange { n: number; kind: ConfigKind; args: JsonObject }

const isObj = (v: unknown): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);

/** Changements lus depuis les arguments du modèle ; `null` si un seul est hors liste, mal formé ou porte une clé. */
export function parseConfigChanges(raw: unknown): ConfigChange[] | null {
    const changes = isObj(raw) ? raw.changes : undefined;
    if (!Array.isArray(changes) || changes.length < 1 || changes.length > MAX_CHANGES) return null;
    const out: ConfigChange[] = [];
    for (const [i, c] of (changes as JsonValue[]).entries()) {
        if (!isObj(c) || Object.keys(c).some(k => k !== 'kind' && k !== 'args')) return null;
        const kind = typeof c.kind === 'string' ? c.kind : '';
        if (!isConfigKind(kind) || !isObj(c.args) || !checkConfigArgs(kind, c.args, undefined)) return null;
        out.push({ n: i + 1, kind, args: c.args });
    }
    return out;
}

/**
 * L'outil de configuration n'est JAMAIS exécuté sans un clic sur sa confirmation, même si l'utilisateur a coché
 * « Toujours accepter » pour lui dans la session ou si la politique de l'org le passe en `auto` (PC149).
 */
export const neverAutoTool = (name: string): boolean => name === CONFIG_TOOL;

export interface ConfigRunDeps {
    rights(orgId: string): Promise<ConfigRights | null>;
    apply(kind: ConfigKind, args: JsonObject, orgId: string): Promise<Record<string, string>>;
}

export type ConfigRunResult =
    | { error: 'invalid_args' | 'rights_unreadable' }
    | { error: 'permission_required'; action: number }
    | { results: Array<{ n: number; kind: ConfigKind; ok: true; id: string } | { n: number; kind: ConfigKind; ok: false; error: string }> };

/** Exécution après la confirmation : arguments revérifiés, droits recontrôlés, puis un changement après l'autre. */
export async function runConfigChanges(raw: unknown, orgId: string, deps: ConfigRunDeps): Promise<ConfigRunResult> {
    const changes = parseConfigChanges(raw);
    if (!changes) return { error: 'invalid_args' };
    const rights = await deps.rights(orgId).catch(() => null);
    if (!rights) return { error: 'rights_unreadable' };
    const denied = changes.find(c => !configAllowed(c.kind, c.args, rights));
    if (denied) return { error: 'permission_required', action: denied.n };
    const results: Extract<ConfigRunResult, { results: unknown }>['results'] = [];
    for (const c of changes) {
        try {
            const r = await deps.apply(c.kind, c.args, orgId);
            results.push({ n: c.n, kind: c.kind, ok: true, id: typeof r.id === 'string' ? r.id : '' });
        } catch (e) {
            // Code seulement (jamais un message brut : il pourrait citer une valeur saisie) ; on s'arrête au premier
            // échec, les suivants peuvent en dépendre.
            results.push({ n: c.n, kind: c.kind, ok: false, error: e instanceof Error && /^[a-z_]{1,40}$/.test(e.message) ? e.message : 'config_failed' });
            break;
        }
    }
    return { results };
}

export const configClientTools: readonly PlanClientTool[] = [{
    name: CONFIG_TOOL,
    label: 'Changer les réglages de l’organisation',
    icon: 'bi-sliders',
    async run(args, { orgId }) {
        const [{ loadConfigRights }, { applyConfigAction }] = await Promise.all([import('../plan/powerRaise'), import('./orgConfigApply')]);
        return runConfigChanges(args, orgId, { rights: loadConfigRights, apply: applyConfigAction });
    },
}];
