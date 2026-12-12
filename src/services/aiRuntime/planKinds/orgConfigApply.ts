/**
 * Exécution par l'appareil des kinds de configuration (15 §13.2, PC149) : routes NORMALES de l'utilisateur, avec ses
 * propres droits (la route fait foi pour la permission, 15 §13.3 point 1). Aucune clé ne passe par ici sauf celle que
 * l'utilisateur saisit dans la carte sécurisée (`*.key.set`), envoyée directement à l'API puis oubliée ; la sortie de
 * l'action ne contient qu'un identifiant (jamais la clé). Pas un exécutant (aucun `export default`) : le glob l'ignore.
 * Réseau et carte chargés par `await import()` : le module reste importable sous `bun test` (partie pure testée).
 */
import type { JsonObject, JsonValue } from '@/assets/utils/aiActionPlan';
import type { ApiPort } from '../ports';
import { DeviceHttpError, DeviceNotSentError } from '../plan/deviceErrors';
import { assertOrgOpen } from '../orgGuard';
import { checkConfigArgs, type ConfigKind } from './orgConfigArgs';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const KEY_FIELDS = new Set(['apiKey', 'api_key', 'key', 'secret']);

/** Copie sans aucun champ de clé, à toute profondeur (une config relue ne renvoie jamais une clé vers l'API). */
function withoutKeys(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(withoutKeys);
    if (!isObj(v)) return v;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !KEY_FIELDS.has(k)).map(([k, x]) => [k, withoutKeys(x)]));
}

/**
 * `aiConfig` à écrire : la config COURANTE (relue) où seuls les champs de l'action changent. `null` sur un palier ou une
 * adresse = retiré (chaîne vide, comme l'écran des réglages). Format v2 écrit ; un ancien format (v1) est d'abord lu par
 * `normalize` (formats rétrocompatibles).
 */
export function mergeAiConfig(current: unknown, args: JsonObject, normalize: (raw: unknown) => Record<string, unknown>): Record<string, unknown> {
    const base = withoutKeys(isObj(current) && isObj(current.providers) ? current : normalize(current)) as Record<string, unknown>;
    const out: Record<string, unknown> = { ...base };
    if (isObj(args.providers)) {
        const providers: Record<string, unknown> = { ...(isObj(base.providers) ? base.providers : {}) };
        for (const [id, entry] of Object.entries(args.providers)) {
            if (!isObj(entry)) continue;
            const prev = isObj(providers[id]) ? providers[id] as Record<string, unknown> : { enabled: false };
            const next: Record<string, unknown> = { ...prev };
            for (const [k, v] of Object.entries(entry)) next[k] = v === null ? '' : v;
            providers[id] = next;
        }
        out.providers = providers;
    }
    if (typeof args.defaultProvider === 'string') out.defaultProvider = args.defaultProvider;
    if (typeof args.reasoningEffort === 'string') out.reasoningEffort = args.reasoningEffort;
    if (isObj(args.personalProviders) && Array.isArray(args.personalProviders.allowedKinds)) {
        out.personalProviders = { allowedKinds: [...args.personalProviders.allowedKinds] };
    }
    if (isObj(args.runtime)) {
        const prev = isObj(base.runtime) ? base.runtime : {};
        const r = args.runtime;
        out.runtime = {
            ...prev,
            ...(typeof r.enabled === 'boolean' && { enabled: r.enabled }),
            ...(typeof r.maxDelegationDays === 'number' && { maxDelegationDays: r.maxDelegationDays }),
            ...(isObj(r.toolPolicy) && { toolPolicy: { ...(isObj(prev.toolPolicy) ? prev.toolPolicy : {}), ...r.toolPolicy } }),
            ...(isObj(r.limits) && { limits: { ...(isObj(prev.limits) ? prev.limits : {}), ...r.limits } }),
        };
    }
    return out;
}

/** `activeModules` à écrire pour un changement de modules : l'existant relu (dont `aiConfig`) et les modules changés. */
export function mergeModules(current: unknown, modules: JsonValue | undefined): Record<string, unknown> {
    const base = isObj(current) ? withoutKeys(current) as Record<string, unknown> : {};
    return { ...base, ...(isObj(modules) ? modules : {}) };
}

// ---------------------------------------------------------------------------
// Réseau (non couvert par les tests unitaires : recette manuelle)
// ---------------------------------------------------------------------------

async function api(): Promise<ApiPort> {
    return (await import('@/services/aiRuntimeUi')).runtimeDeps().api;
}

async function request(method: 'GET' | 'PUT' | 'PATCH' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await (await api()).request(method, path, body);
    if (res.status < 200 || res.status >= 300) throw new DeviceHttpError(res.status, 'config_failed');
    return isObj(res.body) ? res.body : {};
}

const orgPath = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}`;

async function readActiveModules(orgId: string): Promise<Record<string, unknown>> {
    const org = await request('GET', orgPath(orgId)).catch(() => { throw new DeviceNotSentError('org_unreadable'); });
    return isObj(org.activeModules) ? org.activeModules : {};
}

/** Garde-fous communs avant tout envoi : org de la conversation ouverte, arguments revérifiés (aucune clé). */
function precheck(kind: ConfigKind, args: JsonObject, orgId: string): void {
    assertOrgOpen(orgId);
    if (!checkConfigArgs(kind, args, undefined)) throw new DeviceNotSentError('invalid_args');
}

async function writeAiConfig(orgId: string, change: (current: unknown) => Record<string, unknown>): Promise<void> {
    const am = await readActiveModules(orgId);
    const aiConfig = change(am.aiConfig);
    await request('PATCH', orgPath(orgId), { activeModules: { ...withoutKeys(am) as Record<string, unknown>, aiConfig } });
}

const normalizer = async () => {
    const { normalizeAiConfig } = await import('@/services/aiProviders');
    return (raw: unknown) => normalizeAiConfig(raw) as unknown as Record<string, unknown>;
};

/** Saisie sécurisée : `null` si l'utilisateur ferme la carte (rien n'est parti). */
async function askSecret(target: { title: string; detail: string }): Promise<string> {
    const { requestSecretKey } = await import('@/components/ai/secretKeyHost');
    const key = await requestSecretKey(target);
    if (!key) throw new DeviceNotSentError('key_cancelled');
    return key;
}

/**
 * Clé d'un fournisseur de l'org, envoyée DIRECTEMENT à l'API par la route des réglages (15 §13.4) ; la config relue est
 * réécrite sans aucune autre clé. Sert à la carte sécurisée (plan, ou clé collée dans le chat).
 */
export async function setOrgProviderKey(orgId: string, provider: string, key: string): Promise<void> {
    const normalize = await normalizer();
    await writeAiConfig(orgId, current => {
        const merged = mergeAiConfig(current, {}, normalize);
        const providers = isObj(merged.providers) ? { ...merged.providers } : {};
        const prev = isObj(providers[provider]) ? providers[provider] as Record<string, unknown> : { enabled: false };
        providers[provider] = { ...prev, apiKey: key };
        return { ...merged, providers };
    });
}

/** Clé d'un fournisseur personnel de l'utilisateur (même route que l'onglet « Fournisseurs »). */
export async function setPersonalProviderKey(orgId: string, providerId: string, key: string): Promise<void> {
    const { listMyPersonalProviders, updatePersonalProvider } = await import('@/services/aiPersonalProviders');
    const port = await api();
    const row = (await listMyPersonalProviders(port, orgId)).find(p => p.id === providerId);
    if (!row || !row.config) throw new DeviceNotSentError('unknown_provider');
    await updatePersonalProvider(port, orgId, row.id, { label: row.label, config: row.config, apiKey: key });
}

const str = (v: JsonValue | undefined): string => (typeof v === 'string' ? v : '');

export type OptInFeature = 'web_access' | 'autonomous_mode';
/** Montre l'avertissement officiel ; `true` seulement après « J'ai compris » puis « Activer ». */
export type ShowOptInWarning = (feature: OptInFeature, provider: string | null, via?: 'runtime' | 'api' | null) => Promise<boolean>;

/**
 * `warningVersion` à envoyer pour activer une fonctionnalité (12 §11.3, relecture I3) : rendue SEULEMENT après que
 * l'avertissement officiel versionné a été affiché et accepté sur cet appareil ; refus ou fermeture = rien n'est envoyé.
 */
export async function acceptedWarningVersion(
    feature: OptInFeature, me: { warningVersion: number | null; provider?: string | null; via?: 'runtime' | 'api' | null } | undefined, show: ShowOptInWarning,
): Promise<number> {
    if (!me?.warningVersion) throw new DeviceNotSentError('feature_not_allowed');
    if (!(await show(feature, me.provider ?? null, me.via ?? null))) throw new DeviceNotSentError('warning_declined');
    return me.warningVersion;
}

async function officialWarning(): Promise<ShowOptInWarning> {
    const { showOptInWarning } = await import('@/components/ai/optInWarningHost');
    const { webProviderLabel } = await import('@/services/aiFeaturePolicies');
    return (feature, provider, via) => showOptInWarning(feature, webProviderLabel(provider as Parameters<typeof webProviderLabel>[0]), via ?? null);
}

export async function applyConfigAction(kind: ConfigKind, args: JsonObject, orgId: string): Promise<Record<string, string>> {
    precheck(kind, args, orgId);
    switch (kind) {
        case 'org.settings.update':
            await request('PATCH', orgPath(orgId), { name: str(args.name) });
            return { id: orgId };
        case 'org.modules.update': {
            const am = await readActiveModules(orgId);
            await request('PATCH', orgPath(orgId), { activeModules: mergeModules(am, args.modules) });
            return { id: orgId };
        }
        case 'org.ai.config.update': {
            const normalize = await normalizer();
            await writeAiConfig(orgId, current => mergeAiConfig(current, args, normalize));
            return { id: orgId };
        }
        case 'org.ai.key.set': {
            const provider = str(args.provider);
            const { getProviderMeta, isProviderId } = await import('@/services/aiProviders');
            if (!isProviderId(provider)) throw new DeviceNotSentError('unknown_provider');
            const key = await askSecret({ title: `Clé d'API de ${getProviderMeta(provider).name}`, detail: "Pour toute l'organisation. Elle part directement à Synco, jamais à l'IA." });
            await setOrgProviderKey(orgId, provider, key);
            return { id: provider };
        }
        case 'org.ai.policy.update': {
            const { applyPolicyChange, listPolicies } = await import('@/services/aiFeaturePolicies');
            const port = await api();
            const feature = str(args.feature) as Parameters<typeof applyPolicyChange>[2];
            const current = (await listPolicies(port, orgId).catch(() => { throw new DeviceNotSentError('policy_unreadable'); })).find(p => p.feature === feature);
            if (!current) throw new DeviceNotSentError('policy_unreadable');
            const ids = (f: string) => (Array.isArray(args[f]) ? (args[f] as JsonValue[]).filter((x): x is string => typeof x === 'string') : []);
            const nextMode = (typeof args.mode === 'string' ? args.mode : current.mode) as typeof current.mode;
            await applyPolicyChange(port, orgId, feature, { currentMode: current.mode, nextMode, added: ids('addMemberIds'), removed: ids('removeMemberIds') });
            return { id: feature };
        }
        case 'org.ai.personal_provider.block': {
            const { blockPersonalProvider, unblockPersonalProvider } = await import('@/services/aiPersonalProviders');
            const id = str(args.providerId);
            await (args.blocked === true ? blockPersonalProvider : unblockPersonalProvider)(await api(), orgId, id);
            return { id };
        }
        case 'personal_provider.upsert': {
            const { addPersonalProvider, listMyPersonalProviders, updatePersonalProvider } = await import('@/services/aiPersonalProviders');
            const { isPersonalProviderKind } = await import('@/services/aiProviders');
            const port = await api();
            const cfg = (prev: Record<string, unknown>) => {
                const c: Record<string, unknown> = { ...prev };
                for (const f of ['modelId', 'lightModelId', 'strongModelId', 'endpointUrl', 'gatewayUrl'] as const) {
                    if (f in args) { if (args[f] === null) delete c[f]; else c[f] = args[f]; }
                }
                return c as { modelId: string };
            };
            if (typeof args.providerId === 'string') {
                const row = (await listMyPersonalProviders(port, orgId)).find(p => p.id === args.providerId);
                if (!row || !row.config) throw new DeviceNotSentError('unknown_provider');
                await updatePersonalProvider(port, orgId, row.id, { label: typeof args.label === 'string' ? args.label : row.label, config: cfg({ ...row.config }) });
                return { id: row.id };
            }
            if (!isPersonalProviderKind(args.kind)) throw new DeviceNotSentError('unknown_provider');
            const before = new Set((await listMyPersonalProviders(port, orgId)).map(p => p.id));
            await addPersonalProvider(port, orgId, { kind: args.kind, label: str(args.label), config: cfg({}), apiKey: null });
            // La route de création ne rend pas l'identifiant : il est relu (nouvelle ligne de la liste).
            const created = (await listMyPersonalProviders(port, orgId)).find(p => !before.has(p.id));
            if (!created) throw new DeviceHttpError(500, 'config_failed');
            return { id: created.id };
        }
        case 'personal_provider.delete': {
            const { removePersonalProvider } = await import('@/services/aiPersonalProviders');
            const id = str(args.providerId);
            await removePersonalProvider(await api(), orgId, id);
            return { id };
        }
        case 'personal_provider.key.set': {
            const { listMyPersonalProviders } = await import('@/services/aiPersonalProviders');
            const row = (await listMyPersonalProviders(await api(), orgId)).find(p => p.id === args.providerId);
            if (!row || !row.config) throw new DeviceNotSentError('unknown_provider');
            const key = await askSecret({ title: `Clé d'API de « ${row.label} »`, detail: "Votre fournisseur personnel. Elle part directement à Synco, jamais à l'IA." });
            await setPersonalProviderKey(orgId, row.id, key);
            return { id: row.id };
        }
        case 'ai.self.opt_in': {
            const feature = str(args.feature);
            const on = args.enabled === true;
            const { fetchMyFeatures, enableWebAccess, disableWebAccess } = await import('@/services/aiFeaturePolicies');
            const deps = (await import('@/services/aiRuntimeUi')).runtimeDeps();
            const me = (await fetchMyFeatures(deps.api, orgId).catch(() => [])).find(f => f.feature === feature);
            if (feature === 'web_access') {
                if (!on) await disableWebAccess(deps.api, orgId);
                else await enableWebAccess(deps.api, orgId, await acceptedWarningVersion('web_access', me, await officialWarning()));
                return { id: feature };
            }
            // Mode autonome : avertissement officiel, puis nouvelle délégation signée par l'appareil (12 §11.3).
            const { disableAutonomousMode, enableAutonomousMode } = await import('../delegation');
            if (!on) await disableAutonomousMode(deps, orgId);
            else await enableAutonomousMode(deps, orgId, await acceptedWarningVersion('autonomous_mode', me, await officialWarning()));
            return { id: feature };
        }
    }
}
