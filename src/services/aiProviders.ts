// Miroir côté app de synco_api/src/services/ai/orgAiConfig.ts : même normalisation, pour que les
// deux côtés lisent identiquement l'ancien format (un seul provider) et le nouveau (plusieurs activés).

export type AiProviderId = 'local' | 'custom' | 'gateway' | 'openai' | 'gemini' | 'mistral' | 'anthropic';
export type ReasoningEffort = 'low' | 'medium' | 'high';
/** Famille de stockage/pilotage de conversation : on ne peut pas poursuivre une session dans une autre. */
/**
 * `gateway` ne désigne plus qu'un ancien format de conversation, que l'on sait lire : aucun fournisseur
 * n'en relève (la passerelle est appelée par la boucle locale, donc `client`).
 */
export type SessionRegime = 'client' | 'gateway' | 'server';

export interface AiProviderMeta {
    id: AiProviderId;
    name: string;
    desc: string;
    category: 'local' | 'cloud';
    icon: string;
    regime: SessionRegime;
    needsKey: boolean;
    defaultModel?: string;
    recommendedModels?: string[];
}

export const AI_PROVIDERS: AiProviderMeta[] = [
    { id: 'local', name: 'WebGPU (local)', icon: 'bi-gpu-card', category: 'local', regime: 'client', needsKey: false,
        desc: "Exécuté sur la carte graphique de l'utilisateur. Gratuit, 100% privé, mais dépend des performances de chaque machine." },
    { id: 'custom', name: 'Serveur client (API custom)', icon: 'bi-hdd-rack', category: 'local', regime: 'client', needsKey: false,
        desc: 'Votre propre serveur local ou distant avec une API compatible OpenAI (Ollama, vLLM, etc.).' },
    { id: 'gateway', name: 'Passerelle Synco AI (auto-hébergée)', icon: 'bi-hdd-network', category: 'local', regime: 'client', needsKey: false,
        desc: 'Votre propre Synco AI Gateway devant un Ollama que vous contrôlez : la boucle d\'agent tourne dans votre navigateur, la passerelle ne fait que relayer le modèle (accès par ticket court, aucune clé à distribuer).' },
    { id: 'openai', name: 'OpenAI', icon: 'bi-stars', category: 'cloud', regime: 'server', needsKey: true,
        defaultModel: 'gpt-5-mini', recommendedModels: ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-4.1', 'gpt-4.1-mini'],
        desc: 'Modèles cloud de pointe (GPT-5 et suivants).' },
    { id: 'gemini', name: 'Google Gemini', icon: 'bi-google', category: 'cloud', regime: 'server', needsKey: true,
        defaultModel: 'gemini-2.5-flash', recommendedModels: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
        desc: 'Modèles très rapides et puissants (Gemini Pro, Flash).' },
    { id: 'mistral', name: 'Mistral AI', icon: 'bi-wind', category: 'cloud', regime: 'server', needsKey: true,
        defaultModel: 'mistral-medium-latest', recommendedModels: ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'],
        desc: 'Modèles souverains européens (Mistral Large, Medium, Small).' },
    { id: 'anthropic', name: 'Anthropic (Claude)', icon: 'bi-asterisk', category: 'cloud', regime: 'server', needsKey: true,
        defaultModel: 'claude-sonnet-5-5', recommendedModels: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
        desc: 'Les modèles Claude (Haiku, Sonnet, Opus) : raisonnement, code et textes longs.' },
];

export const AI_PROVIDER_IDS = AI_PROVIDERS.map(p => p.id);
export const getProviderMeta = (id: AiProviderId): AiProviderMeta => AI_PROVIDERS.find(p => p.id === id)!;
export const regimeOf = (id: AiProviderId): SessionRegime => getProviderMeta(id).regime;

export const isProviderId = (v: unknown): v is AiProviderId => typeof v === 'string' && (AI_PROVIDER_IDS as string[]).includes(v);
export const isReasoningEffort = (v: unknown): v is ReasoningEffort => v === 'low' || v === 'medium' || v === 'high';

export interface AiProviderEntry {
    enabled: boolean;
    /** Palier `main` (15 §6.3) : le modèle habituel. */
    modelId?: string;
    /** Palier `light` (facultatif ; absent = `main`). */
    lightModelId?: string;
    /** Palier `strong` (facultatif ; absent = `main`). */
    strongModelId?: string;
    /** Modèles que les membres peuvent choisir ; contient toujours `modelId` (le défaut) et les paliers. */
    models?: string[];
    endpointUrl?: string;
    gatewayUrl?: string;
    hasApiKey?: boolean;
    /** Consentement de l'admin au traitement des données par ce fournisseur cloud externe. */
    acceptedCloud?: boolean;
}

/** Nombre de modèles autorisés par fournisseur (miroir de l'API). */
export const MAX_MODELS = 50;
const MODEL_ID = /^[^\s\u0000-\u001f]{1,200}$/;

/**
 * Liste des modèles autorisés, miroir de `cleanEntry` de l'API : liste valide sans doublon, puis le défaut et les paliers
 * s'ils n'y sont pas. Ancien format sans liste : le défaut et les paliers seulement.
 */
export const modelListOf = (raw: { models?: unknown; modelId?: unknown; lightModelId?: unknown; strongModelId?: unknown } | undefined): string[] => {
    const out: string[] = [];
    if (Array.isArray(raw?.models)) {
        for (const m of raw.models) {
            const id = typeof m === 'string' ? m.trim() : '';
            if (MODEL_ID.test(id) && !out.includes(id)) out.push(id);
            if (out.length >= MAX_MODELS) break;
        }
    }
    for (const m of [raw?.modelId ?? out[0], raw?.lightModelId, raw?.strongModelId]) {
        if (typeof m === 'string' && m && !out.includes(m)) out.push(m);
    }
    return out;
};

/**
 * Types de fournisseur qu'un membre peut ajouter lui-même (15 §12.2). Liste extensible : un nouveau type
 * s'ajoute ici et dans `PERSONAL_KIND_META`, sans toucher aux écrans. Miroir de l'API.
 */
export const PERSONAL_PROVIDER_KINDS = ['openai', 'mistral', 'gemini', 'anthropic', 'custom', 'gateway'] as const;
export type PersonalProviderKind = (typeof PERSONAL_PROVIDER_KINDS)[number];
export const isPersonalProviderKind = (v: unknown): v is PersonalProviderKind =>
    typeof v === 'string' && (PERSONAL_PROVIDER_KINDS as readonly string[]).includes(v);

/** `aiConfig.personalProviders` : types permis par l'admin ; absent = tous. */
export interface PersonalProvidersConfig {
    allowedKinds?: PersonalProviderKind[];
}

export interface NormalizedAiConfig {
    defaultProvider: AiProviderId;
    reasoningEffort: ReasoningEffort;
    providers: Partial<Record<AiProviderId, AiProviderEntry>>;
    personalProviders?: PersonalProvidersConfig;
}

/** Types permis aux membres selon la config de l'org (absent = tous). */
export const allowedPersonalKinds = (cfg: NormalizedAiConfig): readonly PersonalProviderKind[] =>
    cfg.personalProviders?.allowedKinds ?? PERSONAL_PROVIDER_KINDS;

const normalizePersonal = (raw: any): PersonalProvidersConfig | undefined => {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.allowedKinds)) return undefined;
    return { allowedKinds: [...new Set((raw.allowedKinds as unknown[]).filter(isPersonalProviderKind))] };
};

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const cleanEntry = (raw: any, forceEnabled = false): AiProviderEntry => {
    const models = modelListOf(raw);
    const modelId = str(raw?.modelId) ?? models[0];
    return {
        enabled: forceEnabled || raw?.enabled === true,
        ...(modelId && { modelId }),
        ...(models.length && { models }),
        ...(str(raw?.lightModelId) && { lightModelId: str(raw.lightModelId) }),
        ...(str(raw?.strongModelId) && { strongModelId: str(raw.strongModelId) }),
        ...(str(raw?.endpointUrl) && { endpointUrl: str(raw.endpointUrl) }),
        ...(str(raw?.gatewayUrl) && { gatewayUrl: str(raw.gatewayUrl) }),
        ...(raw?.hasApiKey === true && { hasApiKey: true }),
        ...(raw?.acceptedCloud === true && { acceptedCloud: true }),
    };
};

export const normalizeAiConfig = (raw: any): NormalizedAiConfig => {
    const reasoningEffort: ReasoningEffort = isReasoningEffort(raw?.reasoningEffort) ? raw.reasoningEffort : 'medium';

    if (!raw || typeof raw !== 'object' || typeof raw.providers !== 'object' || raw.providers === null) {
        const provider: AiProviderId = isProviderId(raw?.provider) ? raw.provider : 'local';
        return { defaultProvider: provider, reasoningEffort, providers: { [provider]: cleanEntry(raw, true) } };
    }

    const providers: NormalizedAiConfig['providers'] = {};
    for (const id of AI_PROVIDER_IDS) if (raw.providers[id]) providers[id] = cleanEntry(raw.providers[id]);
    const enabledIds = AI_PROVIDER_IDS.filter(id => providers[id]?.enabled);
    const wanted: unknown = raw.defaultProvider;
    const defaultProvider: AiProviderId = isProviderId(wanted) && providers[wanted]?.enabled ? wanted : (enabledIds[0] ?? 'local');
    const personalProviders = normalizePersonal(raw.personalProviders);
    return { defaultProvider, reasoningEffort, providers, ...(personalProviders && { personalProviders }) };
};

export const enabledProviderIds = (cfg: NormalizedAiConfig): AiProviderId[] =>
    AI_PROVIDER_IDS.filter(id => cfg.providers[id]?.enabled);

/**
 * Choix d'un fournisseur personnel du membre (15 §12.5) : `personal:<id>`, stocké tel quel dans `ai_provider_<orgId>` et
 * envoyé tel quel à l'API (`provider`). Un ancien client le lit comme un identifiant inconnu et retombe sur le défaut de l'org.
 */
export const PERSONAL_CHOICE_PREFIX = 'personal:';
export type PersonalChoice = `personal:${string}`;
export type AiProviderChoice = AiProviderId | PersonalChoice;
export const personalChoice = (id: string): PersonalChoice => `${PERSONAL_CHOICE_PREFIX}${id}`;
export const personalIdOfChoice = (v: unknown): string | null =>
    typeof v === 'string' && v.startsWith(PERSONAL_CHOICE_PREFIX) && v.length > PERSONAL_CHOICE_PREFIX.length && v.length <= PERSONAL_CHOICE_PREFIX.length + 200
        ? v.slice(PERSONAL_CHOICE_PREFIX.length)
        : null;
export const isProviderChoice = (v: unknown): v is AiProviderChoice => isProviderId(v) || personalIdOfChoice(v) !== null;

/** Fournisseur personnel utilisable maintenant (actif, type permis, réglages complets) : jamais la clé. */
export interface UsablePersonalProvider {
    id: string;
    kind: PersonalProviderKind;
    label: string;
    modelId: string;
    models?: string[];
    lightModelId?: string;
    strongModelId?: string;
    endpointUrl?: string;
    gatewayUrl?: string;
}

export interface AiUserPrefs {
    provider?: AiProviderChoice;
    reasoningEffort?: ReasoningEffort;
    /** Modèle choisi par fournisseur (clé : le choix, `openai` ou `personal:<id>`). */
    models?: Record<string, string>;
}

/** Modèle effectif : celui choisi par le membre pour ce fournisseur s'il est encore autorisé, sinon le défaut. */
export const resolveEffectiveModel = (
    entry: { modelId?: string; models?: string[] } | undefined, choice: string, prefs: AiUserPrefs,
): string | undefined => {
    const picked = prefs.models?.[choice];
    if (picked && (entry?.models ?? []).includes(picked)) return picked;
    return entry?.modelId;
};

/** Lecture tolérante du réglage `ai_model_<orgId>` (JSON `{ choix: modèle }`) ; illisible = {}. */
export const parseModelPrefs = (raw: unknown): Record<string, string> => {
    if (typeof raw !== 'string' || !raw) return {};
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
        return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string' && MODEL_ID.test(e[1])).slice(0, 100));
    } catch {
        return {};
    }
};

/** Provider réellement utilisé : le choix de l'utilisateur s'il est encore activé, sinon le défaut de l'org. */
export const resolveEffectiveProvider = (cfg: NormalizedAiConfig, prefs: AiUserPrefs, override?: AiProviderId | null): AiProviderId => {
    for (const candidate of [override, prefs.provider]) {
        if (isProviderId(candidate) && cfg.providers[candidate]?.enabled) return candidate;
    }
    return cfg.defaultProvider;
};

/** `provider` : le type qui pilote la conversation (régime, boucle) ; `personal` : la ligne du membre, sinon null. */
export interface EffectiveProvider {
    provider: AiProviderId;
    personal: UsablePersonalProvider | null;
}

/**
 * Comme `resolveEffectiveProvider`, avec les fournisseurs personnels (15 §12.5) : le choix `personal:<id>` est gardé s'il
 * figure parmi les fournisseurs utilisables du membre, sinon retombe sur le défaut de l'org. Une conversation rouverte
 * d'une autre famille (`override`) passe avant, comme pour les fournisseurs de l'org.
 */
export const resolveEffectiveChoice = (
    cfg: NormalizedAiConfig, prefs: AiUserPrefs, personals: readonly UsablePersonalProvider[], override?: AiProviderId | null,
): EffectiveProvider => {
    if (override && cfg.providers[override]?.enabled) return { provider: override, personal: null };
    const pid = personalIdOfChoice(prefs.provider);
    const personal = pid ? personals.find(p => p.id === pid) : undefined;
    if (personal) return { provider: personal.kind, personal };
    return { provider: resolveEffectiveProvider(cfg, prefs), personal: null };
};

export const resolveEffectiveEffort = (cfg: NormalizedAiConfig, prefs: AiUserPrefs): ReasoningEffort =>
    isReasoningEffort(prefs.reasoningEffort) ? prefs.reasoningEffort : cfg.reasoningEffort;

/** Premier provider activé qui peut poursuivre une conversation de cette famille, en préférant `preferred`. */
export const providerForRegime = (cfg: NormalizedAiConfig, regime: SessionRegime, preferred?: AiProviderId): AiProviderId | null => {
    const candidates = enabledProviderIds(cfg).filter(id => regimeOf(id) === regime);
    return (preferred && candidates.includes(preferred) ? preferred : candidates[0]) ?? null;
};

/** Types dont on peut tester une clé collée (miroir de `TESTABLE_KINDS` de l'API). */
export type ConnectableKind = 'anthropic' | 'mistral' | 'gemini' | 'openai';

/**
 * Pages OFFICIELLES de création de clé (PC152). Liens fixes et en dur : jamais construits depuis une donnée du serveur.
 * Ouverts dans un nouvel onglet avec `rel="noopener noreferrer"`.
 */
export const PROVIDER_KEY_PAGES: Record<ConnectableKind, { label: string; url: string; host: string }> = {
    anthropic: { label: 'Claude', url: 'https://platform.claude.com/settings/keys', host: 'platform.claude.com' },
    mistral: { label: 'Mistral', url: 'https://console.mistral.ai/api-keys', host: 'console.mistral.ai' },
    gemini: { label: 'Gemini', url: 'https://aistudio.google.com/apikey', host: 'aistudio.google.com' },
    openai: { label: 'OpenAI', url: 'https://platform.openai.com/api-keys', host: 'platform.openai.com' },
};
export const isConnectableKind = (v: unknown): v is ConnectableKind =>
    typeof v === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_KEY_PAGES, v);
