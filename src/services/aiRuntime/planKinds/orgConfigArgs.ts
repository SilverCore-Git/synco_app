/**
 * Kinds de configuration de l'org (synco_ai_runtime/docs/plan/12 §4.2 bis, 15 §13, PC147 à PC150), partie pure :
 * schémas des champs de premier niveau, contrôle structurel des champs JSON, refus de toute clé (nom de champ ou valeur
 * qui ressemble à un secret, PC148) et permission requise. Mêmes règles que `plan/config.rs` de synco-e2ee ; vecteur
 * `org-config-kinds.json` (validation, permission). Pas un exécutant (aucun `export default`) : le glob l'ignore.
 */
import type { ArgsSchema, JsonObject, JsonValue, ParamSpec } from '@/assets/utils/aiActionPlan';
import { looksLikeSecret } from '@/services/agent/secretPasteGuard';

/** Outil du manifeste auquel les kinds sont liés : `deny` pour l'org ferme toute configuration par la conversation. */
export const CONFIG_TOOL = 'change_org_settings';

export const CONFIG_KINDS = [
    'org.settings.update', 'org.modules.update', 'org.ai.config.update', 'org.ai.policy.update', 'org.ai.key.set',
    'org.ai.personal_provider.block', 'personal_provider.upsert', 'personal_provider.delete', 'personal_provider.key.set',
    'ai.self.opt_in',
] as const;
export type ConfigKind = (typeof CONFIG_KINDS)[number];
export const isConfigKind = (k: string): k is ConfigKind => (CONFIG_KINDS as readonly string[]).includes(k);

export const MODULES = ['todo', 'files', 'ai', 'agenda'] as const;
export const POLICY_FEATURES = ['autonomous_mode', 'runtime_mode', 'tool_auto_accept', 'web_access', 'subagents', 'agent_memory', 'personal_ai_providers', 'call_transcription'] as const;
export const OPT_IN_FEATURES = ['autonomous_mode', 'web_access'] as const;
export type OptInFeature = (typeof OPT_IN_FEATURES)[number];
export const LIMIT_KEYS = [
    'maxStepsPerTurn', 'maxTokensPerConversation', 'maxTokensPerTurn', 'maxTurnDurationSecs', 'maxOutputTokensPerCall',
    'confirmationTimeoutSecs', 'keyTimeoutSecs',
] as const;
/** Noms de champ refusés à toute profondeur (comparés en minuscules, sans `_` ni `-`). */
export const SECRET_FIELD_NAMES = ['apikey', 'key', 'secret', 'token', 'password', 'apisecret'] as const;

const isObj = (v: JsonValue | undefined): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);
const chars = (s: string) => [...s].length;
const normalizedField = (name: string) => name.replace(/[_-]/g, '').toLowerCase();

/** Un nom de champ ou une valeur, à toute profondeur, porte-t-il une clé ? */
export function carriesSecret(value: JsonValue | undefined): boolean {
    if (typeof value === 'string') return looksLikeSecret(value);
    if (Array.isArray(value)) return value.some(carriesSecret);
    if (isObj(value)) {
        return Object.entries(value).some(([k, v]) =>
            (SECRET_FIELD_NAMES as readonly string[]).includes(normalizedField(k)) || looksLikeSecret(k) || carriesSecret(v));
    }
    return false;
}

const isSlug = (s: string) => /^[a-z][a-z0-9_]{0,31}$/.test(s);
// eslint-disable-next-line no-control-regex
const isText = (s: string, max: number) => chars(s) >= 1 && chars(s) <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(s);
const isToolName = (s: string) => /^[a-z0-9_]{1,64}$/.test(s);
const isUrl = (s: string, max: number, httpOk: boolean) =>
    (s.startsWith('https://') || (httpOk && s.startsWith('http://'))) && isText(s, max) && !/\s/.test(s);
const isModel = (v: JsonValue | undefined) => typeof v === 'string' && isText(v, 200);
const isModelOrNull = (v: JsonValue | undefined) => v === null || isModel(v);
const isBool = (v: JsonValue | undefined) => typeof v === 'boolean';
const boundedInt = (v: JsonValue | undefined, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;

/** Objet non vide dont chaque champ est connu et valide. */
function strictObject(v: JsonValue | undefined, maxLen: number, check: (k: string, v: JsonValue) => boolean): boolean {
    if (!isObj(v)) return false;
    const entries = Object.entries(v);
    return entries.length > 0 && entries.length <= maxLen && entries.every(([k, x]) => check(k, x));
}

function providerEntry(v: JsonValue): boolean {
    return strictObject(v, 6, (k, x) => {
        switch (k) {
            case 'enabled': return isBool(x);
            case 'modelId': return isModel(x);
            case 'lightModelId': case 'strongModelId': return isModelOrNull(x);
            case 'endpointUrl': return x === null || (typeof x === 'string' && isUrl(x, 512, true));
            case 'gatewayUrl': return x === null || (typeof x === 'string' && isUrl(x, 255, false));
            default: return false;
        }
    });
}

function runtimeObject(v: JsonValue): boolean {
    return strictObject(v, 4, (k, x) => {
        switch (k) {
            case 'enabled': return isBool(x);
            case 'maxDelegationDays': return boundedInt(x, 1, 30);
            case 'toolPolicy': return strictObject(x, 100, (tool, p) => isToolName(tool) && (p === 'ask' || p === 'auto' || p === 'deny'));
            case 'limits': return strictObject(x, LIMIT_KEYS.length, (key, n) => (LIMIT_KEYS as readonly string[]).includes(key) && boundedInt(n, 1, Number.MAX_SAFE_INTEGER));
            default: return false;
        }
    });
}

function kindList(v: JsonValue): boolean {
    if (!Array.isArray(v) || v.length > 10) return false;
    const seen = new Set<string>();
    return v.every(k => typeof k === 'string' && isSlug(k) && !seen.has(k) && !!seen.add(k));
}

function aiConfig(args: JsonObject): boolean {
    const entries = Object.entries(args);
    return entries.length > 0 && entries.every(([k, v]) => {
        switch (k) {
            case 'providers': return strictObject(v, 10, (id, entry) => isSlug(id) && providerEntry(entry));
            case 'defaultProvider': return typeof v === 'string' && isSlug(v);
            case 'reasoningEffort': return v === 'low' || v === 'medium' || v === 'high';
            case 'personalProviders': return strictObject(v, 1, (f, list) => f === 'allowedKinds' && kindList(list));
            case 'runtime': return runtimeObject(v);
            default: return false;
        }
    });
}

function policyUpdate(args: JsonObject): boolean {
    const list = (f: string) => (Array.isArray(args[f]) ? (args[f] as JsonValue[]) : []);
    const add = list('addMemberIds'), remove = list('removeMemberIds');
    const any = 'mode' in args || add.length > 0 || remove.length > 0;
    return any && !add.some(a => remove.includes(a)) && add.length + remove.length <= 100;
}

function upsert(args: JsonObject, refs: JsonObject | undefined): boolean {
    const has = (f: string) => f in args || (!!refs && f in refs);
    const urlsOk = (args.endpointUrl === undefined || (typeof args.endpointUrl === 'string' && isUrl(args.endpointUrl, 512, true)))
        && (args.gatewayUrl === undefined || (typeof args.gatewayUrl === 'string' && isUrl(args.gatewayUrl, 255, false)))
        && (args.lightModelId === undefined || isModelOrNull(args.lightModelId))
        && (args.strongModelId === undefined || isModelOrNull(args.strongModelId));
    if (!urlsOk || (typeof args.kind === 'string' && !isSlug(args.kind))) return false;
    if (has('providerId')) return !has('kind') && Object.keys(args).some(k => k !== 'providerId');
    const kind = typeof args.kind === 'string' ? args.kind : undefined;
    if (!has('label') || !has('modelId') || kind === undefined) return false;
    if (kind === 'custom') return 'endpointUrl' in args;
    if (kind === 'gateway') return 'gatewayUrl' in args;
    return true;
}

/**
 * Contrôles propres aux kinds de configuration, après le contrôle champ par champ du schéma : structure des champs
 * JSON, règles croisées et AUCUNE clé (PC148). `true` pour un autre kind.
 */
export function checkConfigArgs(kind: string, args: JsonObject, refs: JsonObject | undefined): boolean {
    if (!isConfigKind(kind)) return true;
    if (carriesSecret(args)) return false;
    switch (kind) {
        case 'org.modules.update': return strictObject(args.modules, MODULES.length, (k, v) => (MODULES as readonly string[]).includes(k) && isBool(v));
        case 'org.ai.config.update': return aiConfig(args);
        case 'org.ai.policy.update': return policyUpdate(args);
        case 'org.ai.key.set': return typeof args.provider === 'string' && isSlug(args.provider);
        case 'personal_provider.upsert': return upsert(args, refs);
        default: return true;
    }
}

const text = (required: boolean, min: number, max: number): ParamSpec => ({ type: 'string', required, min, max });
const id = (required: boolean): ParamSpec => ({ type: 'string', required, id: true });
const json = (required: boolean): ParamSpec => ({ type: 'json', required });
const bool = (required: boolean): ParamSpec => ({ type: 'boolean', required });
const oneOf = (required: boolean, values: readonly string[]): ParamSpec => ({ type: 'string', required, oneOf: values });

/** Schémas des champs de premier niveau (même table que `ActionKind::args_schema` de la crate). */
export const CONFIG_SCHEMAS: Readonly<Record<ConfigKind, ArgsSchema>> = {
    'org.settings.update': new Map([['name', text(true, 1, 255)]]),
    'org.modules.update': new Map([['modules', json(true)]]),
    'org.ai.config.update': new Map([
        ['providers', json(false)], ['defaultProvider', text(false, 1, 32)], ['reasoningEffort', oneOf(false, ['low', 'medium', 'high'])],
        ['personalProviders', json(false)], ['runtime', json(false)],
    ]),
    'org.ai.policy.update': new Map([
        ['feature', oneOf(true, POLICY_FEATURES)], ['mode', oneOf(false, ['all', 'none', 'list'])],
        ['addMemberIds', { type: 'ids', required: false, min: 1, max: 100 }], ['removeMemberIds', { type: 'ids', required: false, min: 1, max: 100 }],
    ]),
    'org.ai.key.set': new Map([['provider', text(true, 1, 32)]]),
    'org.ai.personal_provider.block': new Map([['providerId', id(true)], ['blocked', bool(true)]]),
    'personal_provider.upsert': new Map([
        ['providerId', id(false)], ['kind', text(false, 1, 32)], ['label', text(false, 1, 60)], ['modelId', text(false, 1, 200)],
        ['lightModelId', json(false)], ['strongModelId', json(false)], ['endpointUrl', text(false, 1, 512)], ['gatewayUrl', text(false, 1, 255)],
    ]),
    'personal_provider.delete': new Map([['providerId', id(true)]]),
    'personal_provider.key.set': new Map([['providerId', id(true)]]),
    'ai.self.opt_in': new Map([['feature', oneOf(true, OPT_IN_FEATURES)], ['enabled', bool(true)]]),
};

// ---------------------------------------------------------------------------
// Permission (15 §13.3 point 1) : recontrôlée par l'appareil à l'affichage ; la route exécutée fait foi.
// ---------------------------------------------------------------------------

export type OrgPermission = 'ORG_GENERAL' | 'ORG_AI';
export type ConfigRequirement = { permissions: readonly OrgPermission[] } | { policy: 'personal_ai_providers' | OptInFeature } | { none: true };

export function configRequirement(kind: ConfigKind, args: JsonObject): ConfigRequirement {
    switch (kind) {
        case 'org.settings.update': case 'org.modules.update': return { permissions: ['ORG_GENERAL'] };
        case 'org.ai.config.update': case 'org.ai.key.set': return { permissions: ['ORG_GENERAL', 'ORG_AI'] };
        case 'org.ai.policy.update': case 'org.ai.personal_provider.block': return { permissions: ['ORG_AI'] };
        case 'personal_provider.upsert': case 'personal_provider.key.set': return { policy: 'personal_ai_providers' };
        case 'personal_provider.delete': return { none: true };
        case 'ai.self.opt_in':
            return args.enabled === true && typeof args.feature === 'string' && (OPT_IN_FEATURES as readonly string[]).includes(args.feature) ? { policy: args.feature as OptInFeature } : { none: true };
    }
}

export interface ConfigRights {
    isOwner: boolean;
    permissions: ReadonlySet<string>;
    /** Politiques d'org IA qui autorisent l'utilisateur (`allowed` de `…/feature-policies/me`). */
    allowedPolicies: ReadonlySet<string>;
}

export function configAllowed(kind: ConfigKind, args: JsonObject, rights: ConfigRights | null): boolean {
    if (!rights) return false;
    const req = configRequirement(kind, args);
    if ('none' in req) return true;
    if ('policy' in req) return rights.allowedPolicies.has(req.policy);
    return rights.isOwner || req.permissions.every(p => rights.permissions.has(p));
}
