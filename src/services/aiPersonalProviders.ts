/**
 * Fournisseurs IA personnels (synco_ai_runtime/docs/plan/15 §12, 07 §13), côté app. Appels par le port `ApiPort`
 * (testable sans réseau). La clé n'est JAMAIS rendue par l'API sauf pour `custom` (`GET …/:id/secret`, appareil du
 * membre) : ici on ne lit que `hasApiKey`.
 */
import type { ApiPort } from '@/services/aiRuntime/ports';
import { PERSONAL_PROVIDER_KINDS, isPersonalProviderKind, modelListOf, type PersonalProviderKind, type UsablePersonalProvider } from '@/services/aiProviders';

/** Version de l'avertissement d'ajout (miroir de `PERSONAL_PROVIDER_WARNING_VERSION` de l'API). */
export const PERSONAL_PROVIDER_WARNING_VERSION = 1;

export type PersonalState = 'active' | 'blocked' | 'withdrawn';

export interface PersonalKindMeta {
    id: PersonalProviderKind;
    name: string;
    icon: string;
    /** Cloud : les données partent chez un tiers, avertissement et clé obligatoires. */
    cloud: boolean;
    needsKey: boolean;
    defaultModel?: string;
    /** Champ d'adresse demandé, le cas échéant. */
    urlField?: 'endpointUrl' | 'gatewayUrl';
    /** Phrase de présentation du type. */
    desc: string;
}

/** Un nouveau type s'ajoute ici et dans `PERSONAL_PROVIDER_KINDS` : les écrans ne changent pas. */
export const PERSONAL_KIND_META: Record<PersonalProviderKind, PersonalKindMeta> = {
    openai: { id: 'openai', name: 'OpenAI', icon: 'bi-stars', cloud: true, needsKey: true, defaultModel: 'gpt-5-mini', desc: 'Votre propre clé OpenAI.' },
    mistral: { id: 'mistral', name: 'Mistral AI', icon: 'bi-wind', cloud: true, needsKey: true, defaultModel: 'mistral-small-latest', desc: 'Votre propre clé Mistral.' },
    gemini: { id: 'gemini', name: 'Google Gemini', icon: 'bi-google', cloud: true, needsKey: true, defaultModel: 'gemini-2.5-flash', desc: 'Votre propre clé Gemini.' },
    anthropic: { id: 'anthropic', name: 'Anthropic (Claude)', icon: 'bi-asterisk', cloud: true, needsKey: true, defaultModel: 'claude-sonnet-5-5', desc: 'Votre propre clé Claude (API Anthropic).' },
    custom: { id: 'custom', name: 'Serveur compatible OpenAI', icon: 'bi-hdd-rack', cloud: false, needsKey: false, urlField: 'endpointUrl', desc: 'Ollama, vLLM ou autre serveur que vous contrôlez ; appelé depuis votre navigateur.' },
    gateway: { id: 'gateway', name: 'Passerelle Synco AI', icon: 'bi-hdd-network', cloud: false, needsKey: false, urlField: 'gatewayUrl', desc: 'Votre passerelle auto-hébergée ; appelée depuis votre navigateur.' },
};

export const kindMeta = (kind: string): PersonalKindMeta | null =>
    (PERSONAL_PROVIDER_KINDS as readonly string[]).includes(kind) ? PERSONAL_KIND_META[kind as PersonalProviderKind] : null;

export interface PersonalConfig {
    modelId: string;
    /** Modèles proposés dans la conversation ; contient toujours `modelId` et les paliers. */
    models?: string[];
    lightModelId?: string;
    strongModelId?: string;
    endpointUrl?: string;
    gatewayUrl?: string;
}

/** Ligne du membre : jamais la clé. Bloqué ou retiré : `config` est nul (information seule). */
export interface PersonalProvider {
    id: string;
    kind: string;
    label: string;
    config: PersonalConfig | null;
    hasApiKey: boolean;
    state: PersonalState;
    createdAt: string;
}

/** Ligne vue par l'admin : jamais la clé ni une date d'usage. */
export interface PersonalProviderAdminRow {
    id: string;
    userId: string;
    kind: string;
    label: string;
    host?: string;
    models: string[];
    state: PersonalState;
    createdAt: string;
}

export interface NewPersonalProvider {
    kind: PersonalProviderKind;
    label: string;
    config: PersonalConfig;
    apiKey: string | null;
}

export class PersonalProviderApiError extends Error {
    readonly code: string;
    readonly status: number;
    constructor(code: string, status: number) {
        super(code);
        this.name = 'PersonalProviderApiError';
        this.code = code;
        this.status = status;
    }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const isState = (v: unknown): v is PersonalState => v === 'active' || v === 'blocked' || v === 'withdrawn';

const base = (orgId: string) => `/api/orgs/${encodeURIComponent(orgId)}/ai/personal-providers`;

async function call(api: ApiPort, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await api.request(method, path, body);
    if (res.status < 200 || res.status >= 300) {
        const code = isObj(res.body) && typeof res.body.error === 'string' ? res.body.error : 'api_error';
        throw new PersonalProviderApiError(code, res.status);
    }
    return isObj(res.body) ? res.body : {};
}

const readConfig = (raw: unknown): PersonalConfig | null => {
    if (!isObj(raw) || !str(raw.modelId)) return null;
    const models = modelListOf(raw);
    return {
        modelId: raw.modelId as string,
        ...(models.length && { models }),
        ...(str(raw.lightModelId) && { lightModelId: str(raw.lightModelId) }),
        ...(str(raw.strongModelId) && { strongModelId: str(raw.strongModelId) }),
        ...(str(raw.endpointUrl) && { endpointUrl: str(raw.endpointUrl) }),
        ...(str(raw.gatewayUrl) && { gatewayUrl: str(raw.gatewayUrl) }),
    };
};

export async function listMyPersonalProviders(api: ApiPort, orgId: string): Promise<PersonalProvider[]> {
    const body = await call(api, 'GET', base(orgId));
    const rows = Array.isArray(body.providers) ? body.providers : [];
    return rows.filter(isObj).filter(r => typeof r.id === 'string' && isState(r.state)).map(r => ({
        id: r.id as string,
        kind: typeof r.kind === 'string' ? r.kind : '',
        label: typeof r.label === 'string' ? r.label : '',
        config: readConfig(r.config),
        hasApiKey: r.hasApiKey === true,
        state: r.state as PersonalState,
        createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
    }));
}

/**
 * Lignes du membre proposées dans le sélecteur de la conversation : actives, d'un type encore permis par l'org, avec le
 * nécessaire pour être appelées (clé pour un type cloud, adresse pour `custom`/`gateway`). Les autres restent visibles
 * dans les réglages seulement.
 */
export function usablePersonalProviders(rows: readonly PersonalProvider[], allowedKinds: readonly string[]): UsablePersonalProvider[] {
    const out: UsablePersonalProvider[] = [];
    for (const r of rows) {
        if (r.state !== 'active' || !r.config || !isPersonalProviderKind(r.kind) || !allowedKinds.includes(r.kind)) continue;
        const meta = PERSONAL_KIND_META[r.kind];
        if (meta.needsKey && !r.hasApiKey) continue;
        if (meta.urlField && !r.config[meta.urlField]) continue;
        out.push({ id: r.id, kind: r.kind, label: r.label || meta.name, ...r.config });
    }
    return out;
}

/**
 * Adresse de complétion d'un serveur compatible OpenAI saisie par le membre : la base (`…/v1`) ou l'adresse complète.
 * https seulement, sauf sur la machine elle-même (Ollama local) ; jamais d'identifiants dans l'URL. null = invalide.
 */
export const chatCompletionsUrl = (raw: string): string | null => {
    let url: URL;
    try { url = new URL(raw.trim()); } catch { return null; }
    const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
    if (url.username || url.password) return null;
    url.hash = '';
    const path = url.pathname.replace(/\/+$/, '');
    url.pathname = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`;
    return url.toString();
};

export async function addPersonalProvider(api: ApiPort, orgId: string, p: NewPersonalProvider): Promise<void> {
    await call(api, 'POST', base(orgId), {
        kind: p.kind,
        label: p.label.trim(),
        config: p.config,
        apiKey: p.apiKey ? p.apiKey : null,
        warningVersion: PERSONAL_PROVIDER_WARNING_VERSION,
    });
}

/**
 * `PATCH` : nom, modèles, adresse, et clé SEULEMENT si le membre en ressaisit une (`apiKey` vide = inchangée ; la clé
 * n'est jamais relue). L'acceptation du nouvel avertissement est renvoyée à chaque modification.
 */
export async function updatePersonalProvider(
    api: ApiPort, orgId: string, id: string,
    p: { label: string; config: PersonalConfig; apiKey?: string },
): Promise<void> {
    await call(api, 'PATCH', `${base(orgId)}/${encodeURIComponent(id)}`, {
        label: p.label.trim(),
        config: p.config,
        ...(p.apiKey ? { apiKey: p.apiKey } : {}),
        warningVersion: PERSONAL_PROVIDER_WARNING_VERSION,
    });
}

export async function removePersonalProvider(api: ApiPort, orgId: string, id: string): Promise<void> {
    await call(api, 'DELETE', `${base(orgId)}/${encodeURIComponent(id)}`);
}

/** Page de l'admin (50 lignes) ; `memberId` et `kind` filtrent côté serveur. */
export async function listPersonalProvidersAdmin(
    api: ApiPort, orgId: string, opts: { cursor?: string; memberId?: string; id?: string; kind?: string } = {},
): Promise<{ items: PersonalProviderAdminRow[]; next: string | null }> {
    const qs = new URLSearchParams();
    if (opts.cursor) qs.set('cursor', opts.cursor);
    if (opts.memberId) qs.set('memberId', opts.memberId);
    if (opts.id) qs.set('id', opts.id);
    if (opts.kind) qs.set('kind', opts.kind);
    const body = await call(api, 'GET', `${base(orgId)}/admin${qs.size ? `?${qs.toString()}` : ''}`);
    const rows = Array.isArray(body.items) ? body.items : [];
    return {
        items: rows.filter(isObj).filter(r => typeof r.id === 'string' && typeof r.userId === 'string' && isState(r.state)).map(r => ({
            id: r.id as string,
            userId: r.userId as string,
            kind: typeof r.kind === 'string' ? r.kind : '',
            label: typeof r.label === 'string' ? r.label : '',
            ...(str(r.host) && { host: str(r.host) }),
            models: Array.isArray(r.models) ? r.models.filter((m): m is string => typeof m === 'string') : [],
            state: r.state as PersonalState,
            createdAt: typeof r.createdAt === 'string' ? r.createdAt : '',
        })),
        next: typeof body.next === 'string' ? body.next : null,
    };
}

export const blockPersonalProvider = (api: ApiPort, orgId: string, id: string) =>
    call(api, 'POST', `${base(orgId)}/${encodeURIComponent(id)}/block`).then(() => undefined);
export const unblockPersonalProvider = (api: ApiPort, orgId: string, id: string) =>
    call(api, 'POST', `${base(orgId)}/${encodeURIComponent(id)}/unblock`).then(() => undefined);

export type KeyTestCode = 'ok' | 'invalid_key' | 'rate_limited' | 'provider_error' | 'unreachable' | 'network';
export interface KeyTestResult { ok: boolean; code: KeyTestCode }

const KEY_TEST_CODES: readonly string[] = ['ok', 'invalid_key', 'rate_limited', 'provider_error', 'unreachable'];

/**
 * Teste une clé collée par le serveur de Synco (appel fixe chez le fournisseur : l'app n'envoie jamais d'adresse).
 * La clé n'est ni stockée ni renvoyée ; elle ne sert que pour cet appel.
 */
export async function testProviderKey(api: ApiPort, orgId: string, kind: string, apiKey: string): Promise<KeyTestResult> {
    try {
        const res = await api.request('POST', `${base(orgId)}/test-key`, { kind, apiKey });
        if (res.status === 429) return { ok: false, code: 'rate_limited' };
        if (res.status < 200 || res.status >= 300 || !isObj(res.body)) return { ok: false, code: 'provider_error' };
        const code = typeof res.body.code === 'string' && KEY_TEST_CODES.includes(res.body.code) ? (res.body.code as KeyTestCode) : 'provider_error';
        return { ok: res.body.ok === true && code === 'ok', code };
    } catch {
        return { ok: false, code: 'network' };
    }
}

/** D'où vient la clé pour lister les modèles : collée, enregistrée sur un fournisseur du membre, ou celle de l'org (admin IA). */
export type ModelKeySource = { apiKey: string } | { providerId: string } | { orgKey: true };
export interface ModelListResult { ok: boolean; code: KeyTestCode | 'missing_key'; models: string[] }

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;

/** Modèles disponibles chez le fournisseur, lus par le serveur de Synco (même appel fixe que le test de clé). */
export async function listProviderModels(api: ApiPort, orgId: string, kind: string, source: ModelKeySource): Promise<ModelListResult> {
    try {
        const res = await api.request('POST', `${base(orgId)}/models`, { kind, ...source });
        if (res.status === 429) return { ok: false, code: 'rate_limited', models: [] };
        if (res.status === 400 && isObj(res.body) && res.body.error === 'missing_key') return { ok: false, code: 'missing_key', models: [] };
        if (res.status < 200 || res.status >= 300 || !isObj(res.body)) return { ok: false, code: 'provider_error', models: [] };
        const code = typeof res.body.code === 'string' && KEY_TEST_CODES.includes(res.body.code) ? (res.body.code as KeyTestCode) : 'provider_error';
        const models = Array.isArray(res.body.models) ? res.body.models.filter((m): m is string => typeof m === 'string' && MODEL_ID.test(m)) : [];
        return { ok: res.body.ok === true && code === 'ok', code, models };
    } catch {
        return { ok: false, code: 'network', models: [] };
    }
}

/** Phrase pour l'utilisateur d'un échec de chargement de la liste des modèles. */
export function modelListMessage(code: ModelListResult['code'], providerName: string): string {
    if (code === 'missing_key') return 'Renseignez une clé API pour charger les modèles.';
    if (code === 'invalid_key') return `${providerName} a refusé la clé : impossible de lister ses modèles.`;
    return keyTestMessage(code, providerName).replace("la clé n'a pas pu être vérifiée", "la liste n'a pas pu être chargée");
}

/** Phrase pour l'utilisateur d'un résultat de test (jamais le code brut). */
export function keyTestMessage(code: KeyTestCode, providerName: string): string {
    switch (code) {
        case 'ok': return `Clé valide : ${providerName} l'a acceptée.`;
        case 'invalid_key': return `${providerName} a refusé cette clé. Vérifiez que vous l'avez copiée en entier, sans espace.`;
        case 'rate_limited': return 'Trop de tests en peu de temps. Patientez une minute puis réessayez.';
        case 'unreachable': return `Synco n'a pas pu joindre ${providerName}. Réessayez dans un instant.`;
        case 'network': return "Le test n'a pas pu partir : vérifiez votre connexion.";
        default: return `${providerName} a répondu par une erreur : la clé n'a pas pu être vérifiée.`;
    }
}

/** Message pour l'utilisateur d'un code d'erreur de l'API (jamais le code brut). */
export function personalProviderErrorMessage(code: string): string {
    switch (code) {
        case 'feature_not_allowed': return "Votre organisation n'autorise pas les fournisseurs privés.";
        case 'personal_provider_kind': return "Votre organisation n'autorise pas ce type de fournisseur.";
        case 'personal_provider_limit': return 'Vous avez atteint le nombre maximal de fournisseurs privés.';
        case 'personal_provider_blocked': return "Ce fournisseur est interdit par l'administrateur de votre organisation.";
        case 'personal_provider_client_only': return 'Ce type de fournisseur ne peut pas recevoir de clé : il est appelé depuis votre navigateur.';
        case 'warning_outdated': return "L'avertissement a changé : rouvrez le formulaire et acceptez-le de nouveau.";
        case 'invalid_body': return 'Vérifiez les champs : un modèle, un nom et, selon le type, une clé ou une adresse valide.';
        case 'forbidden': return "Vous n'avez pas le droit de faire cela.";
        case 'not_found': return "Ce fournisseur n'existe plus.";
        default: return "L'opération a échoué. Réessayez dans un instant.";
    }
}
