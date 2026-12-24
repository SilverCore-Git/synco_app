/**
 * Fournisseurs de transcription de l'org (TRANSCRIPTION_PROVIDERS_FEATURE.md §3), miroir de
 * synco_api `src/services/ai/transcription/sttConfig.ts` : même normalisation des deux côtés.
 *
 * Config lisible par les membres : `activeModules.aiConfig.transcription` (jamais de clé, seulement `hasApiKey`).
 * Absente ou illisible : le comportement d'avant, Whisper local en « Automatique ».
 */
import type { EngineLocation } from './speechEngine';
import { AUTO_MODEL, isLocalModelChoice, isLocalSttModelId, LOCAL_STT_MODEL_IDS, type LocalModelChoice, type LocalSttModelId } from './localModels';

export const STT_PROVIDER_IDS = ['local', 'custom', 'gateway', 'mistral', 'scaleway', 'ovhcloud', 'openai', 'gemini'] as const;
export type SttProviderId = (typeof STT_PROVIDER_IDS)[number];
export const STT_CLOUD_PROVIDER_IDS = ['mistral', 'scaleway', 'ovhcloud', 'openai', 'gemini'] as const;
export type SttCloudProviderId = (typeof STT_CLOUD_PROVIDER_IDS)[number];

export const isSttProviderId = (v: unknown): v is SttProviderId =>
    typeof v === 'string' && (STT_PROVIDER_IDS as readonly string[]).includes(v);
export const isSttCloudProvider = (v: unknown): v is SttCloudProviderId =>
    typeof v === 'string' && (STT_CLOUD_PROVIDER_IDS as readonly string[]).includes(v);

export type SttUsage = 'calls' | 'voiceNotes';

export interface SttProviderMeta {
    id: SttProviderId;
    name: string;
    desc: string;
    icon: string;
    location: EngineLocation;
    /** Pays et nature de l'entité, affichés à l'admin et dans la carte d'accord (règle des tiers européens). */
    origin?: string;
    /** Hors de l'Union européenne : averti à l'admin et dans la carte d'accord (comme les fournisseurs Synco AI). */
    outsideEu?: boolean;
    needsKey: boolean;
    defaultModel?: string;
    recommendedModels?: string[];
    /** Page officielle de création de clé (lien fixe, jamais venu du serveur). */
    keyPage?: { label: string; url: string };
}

export const STT_PROVIDERS: Record<SttProviderId, SttProviderMeta> = {
    local: {
        id: 'local', name: 'Sur l\'appareil (WebGPU)', icon: 'bi-gpu-card', location: 'device', needsKey: false,
        defaultModel: AUTO_MODEL,
        desc: 'Whisper tourne dans le navigateur de chaque personne. Rien ne quitte l\'appareil ; la qualité dépend de sa puissance.',
    },
    custom: {
        id: 'custom', name: 'Serveur de l\'organisation', icon: 'bi-hdd-rack', location: 'org', needsKey: false,
        desc: 'Votre serveur de transcription compatible OpenAI (speaches, faster-whisper-server, whisper.cpp, vLLM…). Appelé directement par le navigateur : il doit autoriser l\'origine de Synco (CORS).',
    },
    gateway: {
        id: 'gateway', name: 'Passerelle Synco AI (auto-hébergée)', icon: 'bi-hdd-network', location: 'org', needsKey: false,
        desc: 'Votre Synco AI Gateway relaie l\'audio vers le moteur Whisper que vous lui avez déclaré, avec un accès par ticket court.',
    },
    mistral: {
        id: 'mistral', name: 'Mistral AI (Voxtral)', icon: 'bi-wind', location: 'cloud', needsKey: true, origin: 'France, entreprise',
        defaultModel: 'voxtral-mini-latest', recommendedModels: ['voxtral-mini-latest'],
        keyPage: { label: 'Mistral', url: 'https://console.mistral.ai/api-keys' },
        desc: 'Modèles Voxtral, très bons en français. Environ 0,006 à 0,008 $ la minute d\'audio.',
    },
    scaleway: {
        id: 'scaleway', name: 'Scaleway (Generative APIs)', icon: 'bi-cloud', location: 'cloud', needsKey: true, origin: 'France, entreprise',
        defaultModel: 'whisper-large-v3', recommendedModels: ['whisper-large-v3'],
        keyPage: { label: 'Scaleway', url: 'https://console.scaleway.com/iam/api-keys' },
        desc: 'Whisper large v3 hébergé à Paris (API en bêta chez Scaleway). Facturé à la seconde d\'audio.',
    },
    ovhcloud: {
        id: 'ovhcloud', name: 'OVHcloud (AI Endpoints)', icon: 'bi-cloud-fill', location: 'cloud', needsKey: true, origin: 'France, entreprise',
        defaultModel: 'whisper-large-v3-turbo', recommendedModels: ['whisper-large-v3-turbo', 'whisper-large-v3'],
        keyPage: { label: 'OVHcloud', url: 'https://endpoints.ai.cloud.ovh.net' },
        desc: 'Whisper large v3 et turbo hébergés en France. Facturé à la seconde d\'audio.',
    },
    openai: {
        id: 'openai', name: 'OpenAI', icon: 'bi-stars', location: 'cloud', needsKey: true, origin: 'États-Unis, entreprise', outsideEu: true,
        defaultModel: 'gpt-4o-mini-transcribe', recommendedModels: ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'],
        keyPage: { label: 'OpenAI', url: 'https://platform.openai.com/api-keys' },
        desc: 'Modèles de transcription d\'OpenAI (GPT-4o Transcribe, Whisper). Facturé à la minute d\'audio.',
    },
    gemini: {
        id: 'gemini', name: 'Google Gemini', icon: 'bi-google', location: 'cloud', needsKey: true, origin: 'États-Unis, entreprise', outsideEu: true,
        defaultModel: 'gemini-2.5-flash', recommendedModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
        keyPage: { label: 'Gemini', url: 'https://aistudio.google.com/apikey' },
        desc: 'Un modèle Gemini à qui l\'on demande la transcription mot à mot de l\'audio. Avec une clé gratuite, Google peut se servir des données.',
    },
};

/** Avertissement « hors UE », le même partout où le moteur est nommé. */
export const OUTSIDE_EU_WARNING = 'Hors de l\'Union européenne : l\'audio est traité aux États-Unis et relève du droit américain (dont le CLOUD Act).';

export interface SttProviderEntry {
    enabled: boolean;
    /** Modèle par défaut (`auto` ou un modèle du catalogue pour `local`). */
    modelId?: string;
    /** Modèles que les membres peuvent choisir ; contient toujours `modelId` (sauf `auto`). `local` : absent = tous. */
    models?: string[];
    endpointUrl?: string;
    gatewayUrl?: string;
    hasApiKey?: boolean;
    acceptedCloud?: boolean;
    uses: { calls: boolean; voiceNotes: boolean };
}

export interface SttConfig {
    defaultProvider: SttProviderId;
    providers: Partial<Record<SttProviderId, SttProviderEntry>>;
    /** Faux : tout le monde utilise le fournisseur et le modèle par défaut. */
    allowMemberChoice: boolean;
}

export const MAX_STT_MODELS = 20;
const MODEL_ID = /^[^\s\u0000-\u001f]{1,200}$/;
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Usages permis par défaut : partout, sauf les vocaux en cloud (la voix d'un tiers qui n'a rien accepté, §7). */
export const defaultUses = (id: SttProviderId): SttProviderEntry['uses'] =>
    ({ calls: true, voiceNotes: !isSttCloudProvider(id) });

function cleanModels(id: SttProviderId, raw: unknown): string[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const out: string[] = [];
    for (const m of raw) {
        const v = typeof m === 'string' ? m.trim() : '';
        const ok = id === 'local' ? isLocalSttModelId(v) : MODEL_ID.test(v);
        if (ok && !out.includes(v)) out.push(v);
        if (out.length >= MAX_STT_MODELS) break;
    }
    return out;
}

export function cleanSttEntry(id: SttProviderId, raw: any): SttProviderEntry {
    let models = cleanModels(id, raw?.models);
    let modelId = str(typeof raw?.modelId === 'string' ? raw.modelId.trim() : undefined);
    if (id === 'local') {
        if (!isLocalModelChoice(modelId)) modelId = AUTO_MODEL;
        if (models && !models.length) models = undefined; // liste vide = tous (on ne peut pas interdire tout le local)
        if (models && modelId !== AUTO_MODEL && !models.includes(modelId)) models.push(modelId);
    } else {
        if (modelId && !MODEL_ID.test(modelId)) modelId = undefined;
        modelId ??= models?.[0];
        if (modelId) models = models?.includes(modelId) ? models : [modelId, ...(models ?? [])].slice(0, MAX_STT_MODELS);
    }
    const u = raw?.uses;
    const def = defaultUses(id);
    return {
        enabled: raw?.enabled === true,
        ...(modelId && { modelId }),
        ...(models?.length && { models }),
        ...(id === 'custom' && str(raw?.endpointUrl) && { endpointUrl: str(raw.endpointUrl) }),
        ...(id === 'gateway' && str(raw?.gatewayUrl) && { gatewayUrl: str(raw.gatewayUrl) }),
        ...(raw?.hasApiKey === true && { hasApiKey: true }),
        ...(raw?.acceptedCloud === true && { acceptedCloud: true }),
        uses: {
            calls: typeof u?.calls === 'boolean' ? u.calls : def.calls,
            voiceNotes: typeof u?.voiceNotes === 'boolean' ? u.voiceNotes : def.voiceNotes,
        },
    };
}

/** Config par défaut : Whisper local en « Automatique », comme avant la fonctionnalité. */
export const DEFAULT_STT_CONFIG: SttConfig = {
    defaultProvider: 'local',
    providers: { local: { enabled: true, modelId: AUTO_MODEL, uses: defaultUses('local') } },
    allowMemberChoice: true,
};

/** Lecture tolérante de `aiConfig.transcription`. Aucun fournisseur activé : on retombe sur le local. */
export function normalizeSttConfig(raw: unknown): SttConfig {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return structuredClone(DEFAULT_STT_CONFIG);
    const r = raw as { providers?: unknown; defaultProvider?: unknown; allowMemberChoice?: unknown };
    const providers: SttConfig['providers'] = {};
    if (r.providers && typeof r.providers === 'object') {
        for (const id of STT_PROVIDER_IDS) {
            const e = (r.providers as Record<string, unknown>)[id];
            if (e && typeof e === 'object') providers[id] = cleanSttEntry(id, e);
        }
    }
    const enabled = STT_PROVIDER_IDS.filter(id => providers[id]?.enabled);
    if (!enabled.length) {
        providers.local = { ...(providers.local ?? cleanSttEntry('local', {})), enabled: true };
        enabled.push('local');
    }
    const wanted = r.defaultProvider;
    const defaultProvider = isSttProviderId(wanted) && providers[wanted]?.enabled ? wanted : enabled[0]!;
    return { defaultProvider, providers, allowMemberChoice: r.allowMemberChoice !== false };
}

export const readSttConfig = (aiConfig: unknown): SttConfig =>
    normalizeSttConfig((aiConfig as { transcription?: unknown } | null | undefined)?.transcription);

/** Préférences du membre : `stt_provider_<orgId>` et `stt_model_<orgId>` (JSON `{ fournisseur: modèle }`). */
export interface SttUserPrefs {
    provider?: SttProviderId;
    models?: Partial<Record<SttProviderId, string>>;
}

export function parseSttModelPrefs(raw: unknown): SttUserPrefs['models'] {
    if (typeof raw !== 'string' || !raw) return {};
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
        const out: SttUserPrefs['models'] = {};
        for (const id of STT_PROVIDER_IDS) if (typeof v[id] === 'string' && MODEL_ID.test(v[id])) out[id] = v[id];
        return out;
    } catch {
        return {};
    }
}

/** Pourquoi un fournisseur n'est pas utilisable pour cet usage ; `null` s'il l'est. */
export type SttUnusable = 'disabled' | 'usage' | 'cloud_policy' | 'incomplete';

export function sttUnusable(cfg: SttConfig, id: SttProviderId, usage: SttUsage, cloudAllowed: boolean): SttUnusable | null {
    const e = cfg.providers[id];
    if (!e?.enabled) return 'disabled';
    if (!e.uses[usage]) return 'usage';
    if (isSttCloudProvider(id)) {
        if (!cloudAllowed) return 'cloud_policy';
        if (!e.hasApiKey || !e.acceptedCloud || !e.modelId) return 'incomplete';
    }
    if (id === 'custom' && (!e.endpointUrl || !e.modelId)) return 'incomplete';
    if (id === 'gateway' && (!e.gatewayUrl || !e.modelId)) return 'incomplete';
    return null;
}

export const usableSttProviders = (cfg: SttConfig, usage: SttUsage, cloudAllowed: boolean): SttProviderId[] =>
    STT_PROVIDER_IDS.filter(id => sttUnusable(cfg, id, usage, cloudAllowed) === null);

/** Modèles proposés au membre pour ce fournisseur (`local` : le catalogue permis, précédé de « Automatique »). */
export function sttModelsOf(cfg: SttConfig, id: SttProviderId): string[] {
    const e = cfg.providers[id];
    if (id === 'local') return [AUTO_MODEL, ...((e?.models as LocalSttModelId[] | undefined) ?? LOCAL_STT_MODEL_IDS)];
    return e?.models ?? (e?.modelId ? [e.modelId] : []);
}

export interface SttTarget {
    provider: SttProviderId;
    /** Modèle effectif ; pour `local`, un `LocalModelChoice`. */
    model: string;
    location: EngineLocation;
    entry: SttProviderEntry;
}

/**
 * Moteur effectif pour cet usage : le choix du membre s'il est permis (et si l'org laisse choisir), sinon le défaut
 * de l'org, sinon le premier fournisseur utilisable ; `null` si aucun ne l'est (ex. vocaux interdits partout).
 */
export function resolveSttTarget(cfg: SttConfig, prefs: SttUserPrefs, usage: SttUsage, cloudAllowed: boolean): SttTarget | null {
    const usable = usableSttProviders(cfg, usage, cloudAllowed);
    const picked = cfg.allowMemberChoice && prefs.provider && usable.includes(prefs.provider) ? prefs.provider : undefined;
    const provider = picked ?? (usable.includes(cfg.defaultProvider) ? cfg.defaultProvider : usable[0]);
    if (!provider) return null;
    const entry = cfg.providers[provider]!;
    const wantedModel = cfg.allowMemberChoice ? prefs.models?.[provider] : undefined;
    const allowed = sttModelsOf(cfg, provider);
    let model = wantedModel && allowed.includes(wantedModel) ? wantedModel : (entry.modelId ?? allowed[0] ?? '');
    if (provider === 'local' && !isLocalModelChoice(model)) model = AUTO_MODEL;
    return { provider, model, location: STT_PROVIDERS[provider].location, entry };
}

/** Modèles locaux permis par l'org (`undefined` = tous), pour `TranscriptionEngine`. */
export const allowedLocalModels = (cfg: SttConfig): LocalSttModelId[] | undefined =>
    cfg.providers.local?.models?.filter(isLocalSttModelId);

/** Étiquette d'un modèle local pour les listes (« Automatique », « Whisper small »). */
export const localChoiceOf = (model: string): LocalModelChoice => (isLocalModelChoice(model) ? model : AUTO_MODEL);
