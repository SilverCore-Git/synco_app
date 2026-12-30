import { openedOrg, user } from '@/assets/var';
import { aiFetch } from '@/services/agent/aiFetch';
import { localLLM } from './LocalLLMService';
import { computed, ref, watch } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import {
    normalizeAiConfig, enabledProviderIds, allowedPersonalKinds, isProviderChoice, isProviderId, isReasoningEffort, personalChoice, personalIdOfChoice,
    parseModelPrefs, providerForRegime, regimeOf, resolveEffectiveChoice, resolveEffectiveEffort, resolveEffectiveModel,
    type AiProviderChoice, type AiProviderId, type AiUserPrefs, type EffectiveProvider, type ReasoningEffort, type SessionRegime, type UsablePersonalProvider,
} from './aiProviders';
import { chatCompletionsUrl, personalProviderErrorMessage, usablePersonalProviders, type PersonalProvider } from './aiPersonalProviders';
import sfetch from '@/assets/utils/sfetch';
import { encryptForPeer, decryptFromPeer, privateKey, decryptAiField, encryptAiField, selfSeal, E2EEUnloked } from '@/assets/utils/crypto';
import { artifactPartsFromHistory, planPartsFromHistory } from './aiRuntime/conversation/transcript';
import { subtaskPartsFromHistory } from './aiRuntime/conversation/subagentFrames';
import { ensureAiSessionKey, AiSessionKeyUnavailableError } from './AiSessionKeyService';
import { assertAllowedGateway, parseGatewayUrl } from './aiGatewayPolicy';
import { ToolCallStreamParser, type ParsedEvent } from './agent/toolCallParser';
import { memoryForTurn, memoryOffered, serverMemoryContext, stripInjectedMemory } from './agent/memoryInjection';
import { defaultMemoryDeps } from './aiMemory/memoryDefaults';
import { startClientAgentTurn, resumeClientAgentTurn, type ClientAgentDeps, type ClientDecision, type PendingClientTool } from './agent/clientAgent';

export interface AIProviderConfig {
    provider: 'local' | 'openai' | 'gemini' | 'mistral' | 'anthropic' | 'custom' | 'gateway';
    apiKey?: string;
    endpointUrl?: string;
    /** URL de la Synco AI Gateway auto-hébergée (provider 'gateway' uniquement). */
    gatewayUrl?: string;
    modelId?: string;
    /** Fournisseur personnel du membre (15 §12.5) : `provider` est alors son type. */
    personalId?: string;
    /**
     * Pour 'gateway' uniquement : la passerelle n'a aucune config par org (cf. routes/chat.rs côté
     * Rust), donc ce réglage doit lui être envoyé à chaque appel. Les autres providers serveur
     * (openai/mistral/gemini via synco_api) le lisent eux-mêmes depuis activeModules.aiConfig,
     * déjà en base — rien à transmettre ici pour eux.
     */
    reasoningEffort?: 'low' | 'medium' | 'high';
}

// Choix de l'utilisateur par organisation, synchronisés sur son compte. Un réglage par valeur
// (`ai_provider_<orgId>`, `ai_effort_<orgId>`) : POST /api/users/me/settings refuse tout ce qui n'est pas
// string/boolean/number. Créés à la demande : useSettingsItem lance une lecture réseau au premier appel.
const PREFS_FALLBACK_MS = 8000;
const prefsFallbackElapsed = ref(false);
let prefsFallbackStarted = false;

const prefItem = (kind: 'provider' | 'effort' | 'model', orgId: string) => {
    if (!prefsFallbackStarted) {
        prefsFallbackStarted = true;
        setTimeout(() => { prefsFallbackElapsed.value = true; }, PREFS_FALLBACK_MS);
    }
    // Pas de valeur par défaut : rien n'est écrit tant que l'utilisateur n'a pas fait de choix explicite.
    return useSettingsItem(`ai_${kind}_${orgId}`, undefined);
};

/**
 * Fournisseurs personnels du membre pour l'org ouverte (15 §12.5), sans clé. Lus à l'ouverture de l'org ; l'onglet
 * « Mes fournisseurs » des réglages IA pousse chaque modification ici (`setMyPersonalProviders`).
 */
const personalRows = ref<{ orgId: string; rows: PersonalProvider[] } | null>(null);
/** Clés des serveurs `custom` personnels, en mémoire seulement (jamais persistées), relues après une modification. */
const personalSecrets = new Map<string, string | null>();

export const setMyPersonalProviders = (orgId: string, rows: PersonalProvider[]) => {
    personalSecrets.clear();
    personalRows.value = { orgId, rows };
};

export const refreshMyPersonalProviders = async (orgId: string | undefined = openedOrg.value?.id): Promise<void> => {
    if (!orgId) return;
    try {
        const [{ runtimeDeps }, { listMyPersonalProviders }] = await Promise.all([import('./aiRuntimeUi'), import('./aiPersonalProviders')]);
        setMyPersonalProviders(orgId, await listMyPersonalProviders(runtimeDeps().api, orgId));
    } catch {
        // Politique fermée, module IA coupé ou réseau : aucun fournisseur personnel proposé (on garde la dernière liste lue).
        if (personalRows.value?.orgId !== orgId) setMyPersonalProviders(orgId, []);
    }
};

watch(() => (openedOrg.value?.activeModules?.ai === true ? openedOrg.value.id : null), (orgId) => {
    if (orgId) void refreshMyPersonalProviders(orgId);
}, { immediate: true });

/** Remplace le provider choisi quand on rouvre une conversation d'une autre famille (non persisté). */
const sessionProviderOverride = ref<AiProviderId | null>(null);
/** Famille de la conversation affichée, quand elle a été détectée au chargement. */
const activeSessionRegime = ref<SessionRegime | null>(null);
/** La conversation ouverte a été enregistrée en clair (ancien format, sans enveloppe E2EE) — audit FC7. */
const activeSessionLegacyPlain = ref(false);
/**
 * Conversation affichée mais illisible ici (clé manquante, déchiffrement en échec, format inconnu) : ce qui
 * s'affiche est un message de remplacement, jamais l'historique. Toute écriture est refusée (`syncSession`),
 * sinon la synchro écraserait l'historique réel.
 */
export const activeSessionReadOnly = ref(false);

/** Refus de l'API propres à un fournisseur personnel (`resolveUsable`) : traduits pour le membre. */
const PERSONAL_TURN_ERRORS = new Set([
    'not_found', 'feature_not_allowed', 'personal_provider_kind', 'personal_provider_blocked', 'personal_provider_client_only',
    'warning_outdated', 'invalid_body',
]);

/** Convertit les événements du parseur en ce que consomment les appelants de chat() : du texte ou un `tool_call`. */
function* toolStream(events: ParsedEvent[]): Generator<any> {
    for (const ev of events) {
        yield ev.type === 'text' ? ev.text : { type: 'tool_call', name: ev.name, arguments: ev.arguments };
    }
}

export class AIService {

    /** Configuration de l'organisation, normalisée (ancien et nouveau format). */
    public get orgConfig() {
        return normalizeAiConfig(openedOrg.value?.activeModules?.aiConfig);
    }

    public get userPrefs(): AiUserPrefs {
        const orgId = openedOrg.value?.id;
        if (!orgId) return {};
        const provider = prefItem('provider', orgId).Item.value;
        const effort = prefItem('effort', orgId).Item.value;
        return {
            provider: isProviderChoice(provider) ? provider : undefined,
            reasoningEffort: isReasoningEffort(effort) ? effort : undefined,
            // `ai_model_<orgId>` : chaîne JSON { choix: modèle } (le réglage du compte n'accepte pas d'objet).
            models: parseModelPrefs(prefItem('model', orgId).Item.value),
        };
    }

    /** Fournisseurs personnels proposés dans le sélecteur (actifs, permis, complets). */
    public get personalProviders(): UsablePersonalProvider[] {
        const state = personalRows.value;
        if (!state || state.orgId !== openedOrg.value?.id) return [];
        return usablePersonalProviders(state.rows, allowedPersonalKinds(this.orgConfig));
    }

    public get effective(): EffectiveProvider {
        return resolveEffectiveChoice(this.orgConfig, this.userPrefs, this.personalProviders, sessionProviderOverride.value);
    }

    /** Type qui pilote la conversation (régime, boucle) : celui de l'org, ou le type du fournisseur personnel choisi. */
    public get provider(): AiProviderId {
        return this.effective.provider;
    }

    /** Choix tel qu'il est stocké et envoyé à l'API : identifiant de l'org ou `personal:<id>`. */
    public get choice(): AiProviderChoice {
        const { provider, personal } = this.effective;
        return personal ? personalChoice(personal.id) : provider;
    }

    /**
     * Configuration effective : le provider choisi par l'utilisateur (sinon le défaut de l'org) avec ses
     * réglages, et l'effort de réflexion choisi (sinon celui de l'org). Les appelants ne voient jamais
     * la différence avec l'ancienne config à provider unique.
     */
    public get config(): AIProviderConfig {
        const cfg = this.orgConfig;
        const { provider, personal } = this.effective;
        if (personal) {
            return {
                provider,
                personalId: personal.id,
                modelId: resolveEffectiveModel(personal, personalChoice(personal.id), this.userPrefs) ?? personal.modelId,
                endpointUrl: personal.endpointUrl,
                gatewayUrl: personal.gatewayUrl,
                reasoningEffort: resolveEffectiveEffort(cfg, this.userPrefs),
            };
        }
        const entry = cfg.providers[provider] || { enabled: true };
        return {
            provider,
            modelId: resolveEffectiveModel(entry, provider, this.userPrefs),
            endpointUrl: entry.endpointUrl,
            gatewayUrl: entry.gatewayUrl,
            reasoningEffort: resolveEffectiveEffort(cfg, this.userPrefs),
        };
    }

    public get isLocal() {
        return this.provider === 'local';
    }

    public get currentModelName() {
        if (this.isLocal) {
            return localLLM.currentModel.value?.name || 'Aucun';
        }
        return this.config.modelId || 'Modèle distant';
    }

    public async chat(messages: any[]): Promise<AsyncGenerator<any, void, unknown>> {
        const conf = this.config;

        if (conf.provider === 'local') {
            return localLLM.chat(messages);
        }

        if (conf.provider === 'gateway') {
            return this.chatGateway(messages);
        }

        if (conf.provider === 'custom' && conf.personalId) {
            return this.chatPersonalCustom(messages, conf.personalId, conf.endpointUrl || '');
        }

        if (conf.provider === 'gemini') {
            return this.chatGemini(messages);
        }

        return this.chatOpenAICompatible(messages);
    }

    /**
     * Appel du modèle de la passerelle auto-hébergée par la BOUCLE LOCALE (comme `custom`, L11) : la
     * passerelle n'est plus qu'un proxy LLM. L'API émet un ticket `sgt1` court lié à l'utilisateur et à
     * l'org (`POST /ai/gateway-ticket`) ; le navigateur le présente en `Authorization: Bearer` sur
     * `/v1/chat/completions`. Ni jeton Keycloak ni clé de session IA ne partent vers la passerelle.
     *
     * `assertAllowedGateway` (audit FC5) valide la forme de l'URL et exige l'accord de l'utilisateur pour
     * une origine inconnue, AVANT d'envoyer le ticket : l'URL vient de la config de l'org, qu'un détenteur
     * de ORG_AI peut pointer vers un serveur arbitraire.
     */
    private async *chatGateway(messages: any[]): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();
        const orgId = openedOrg.value?.id;
        const userId = user.value?.id;
        if (!orgId || !userId) throw new Error('Aucune organisation ouverte');

        // Passerelle personnelle (15 §12.5) : le ticket est lié à l'adresse de la ligne du membre, relue par l'API.
        const personalId = this.config.personalId;
        const ticketRes = await sfetch(`/api/orgs/${orgId}/ai/gateway-ticket`, {
            method: 'POST',
            signal: this.abortController.signal,
            ...(personalId && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ personalId }) }),
        });
        if (!ticketRes.ok) {
            const body = await ticketRes.json().catch(() => ({} as { error?: string }));
            if (personalId) throw this.personalError(body.error);
            throw new Error(body.error === 'gateway_not_configured'
                ? "La passerelle n'est pas configurée pour cette organisation."
                : `Impossible d'obtenir l'accès à la passerelle (${ticketRes.status}).`);
        }
        const { ticket, url } = await ticketRes.json() as { ticket: string; url: string };
        const base = await assertAllowedGateway(url, userId, orgId);

        const response = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ticket}` },
            body: JSON.stringify({
                model: this.config.modelId,
                messages,
                stream: true,
                stream_options: { include_usage: true },
                temperature: 0.7,
            }),
            signal: this.abortController.signal,
        });
        if (!response.ok) {
            const err = await response.text().catch(() => '');
            throw new Error(`Erreur passerelle (${response.status}): ${err}`);
        }
        yield* this.parseSSEStream(response.body);
    }

    /**
     * Serveur compatible OpenAI personnel du membre (15 §12.5, régime `client`) : le navigateur l'appelle lui-même, l'API
     * n'appelle jamais l'adresse d'un membre. Clé facultative lue sur `…/personal-providers/:id/secret` (propriétaire
     * seulement), gardée en mémoire.
     */
    private async *chatPersonalCustom(messages: any[], personalId: string, endpointUrl: string): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();
        const orgId = openedOrg.value?.id;
        if (!orgId) throw new Error('Aucune organisation ouverte');
        const url = chatCompletionsUrl(endpointUrl);
        if (!url) throw new Error("L'adresse de votre serveur est invalide : corrigez-la dans vos réglages IA (Mes fournisseurs).");

        let apiKey = personalSecrets.get(personalId);
        if (apiKey === undefined) {
            const res = await sfetch(`/api/orgs/${encodeURIComponent(orgId)}/ai/personal-providers/${encodeURIComponent(personalId)}/secret`, { signal: this.abortController.signal });
            const body = await res.json().catch(() => ({} as { apiKey?: unknown; error?: string }));
            if (!res.ok) throw this.personalError(body.error);
            const fetched = typeof body.apiKey === 'string' && body.apiKey ? body.apiKey : null;
            personalSecrets.set(personalId, fetched);
            apiKey = fetched;
        }

        let response: Response;
        try {
            response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(apiKey && { Authorization: `Bearer ${apiKey}` }) },
                body: JSON.stringify({
                    model: this.config.modelId,
                    messages,
                    stream: true,
                    stream_options: { include_usage: true },
                    temperature: 0.7,
                }),
                signal: this.abortController.signal,
            });
        } catch (e) {
            if (e instanceof DOMException && e.name === 'AbortError') throw e;
            throw new Error(`Impossible de joindre votre serveur (${new URL(url).host}) : vérifiez qu'il est démarré et qu'il autorise les appels depuis Synco (CORS).`);
        }
        if (!response.ok) {
            const err = await response.text().catch(() => '');
            throw new Error(`Erreur de votre serveur (${response.status}): ${err}`);
        }
        yield* this.parseSSEStream(response.body);
    }

    /** Refus de l'API pour un fournisseur personnel : message lisible, et la liste est relue (ligne bloquée ou supprimée). */
    private personalError(code: unknown): Error {
        void refreshMyPersonalProviders();
        return new Error(personalProviderErrorMessage(typeof code === 'string' ? code : ''));
    }

    /** Valeur `provider` des requêtes : identifiant de l'org ou `personal:<id>` (l'API résout la ligne à chaque appel). */
    private get requestProvider(): string {
        const conf = this.config;
        return conf.personalId ? personalChoice(conf.personalId) : conf.provider;
    }

    /** Lit le code d'erreur d'un refus de l'API ; pour un fournisseur personnel, un message lisible. */
    private async turnError(response: Response): Promise<Error> {
        const err = await response.text().catch(() => '');
        if (this.config.personalId) {
            let code: unknown;
            try { code = (JSON.parse(err) as { error?: unknown }).error; } catch { /* corps non JSON */ }
            if (typeof code === 'string' && PERSONAL_TURN_ERRORS.has(code)) return this.personalError(code);
        }
        return new Error(`Erreur agent IA (${response.status}): ${err}`);
    }

    /**
     * Nouvelle boucle d'agent serveur (providers OpenAI/Mistral/Gemini via synco_api, ou une
     * Synco AI Gateway auto-hébergée pour Ollama) : le backend qui répond possède la conversation
     * et exécute lui-même les tools 'server' — contrairement à chat()/chatOpenAICompatible
     * ci-dessous qui restent l'ancien parseur regex <tool_call> côté client pour les autres providers.
     */
    public async *chatAgentTurn(orgId: string, sessionId: string | null, message: string): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();
        // Régime `server` (15 §4.4) : l'API ne peut pas déchiffrer MK ; les souvenirs retenus partent à CHAQUE tour dans un
        // champ à part, `memoryContext`, que l'API met dans le prompt système sans jamais l'écrire dans la conversation.
        const memory = serverMemoryContext(await memoryForTurn(defaultMemoryDeps(), orgId, message));
        this.serverMemory = { orgId, memory };

        const response = await aiFetch(`/api/orgs/${orgId}/ai/chat`, {
            method: 'POST',
            body: JSON.stringify({
                sessionId: sessionId || undefined,
                message,
                provider: this.requestProvider,
                reasoningEffort: this.config.reasoningEffort,
                ...(this.config.modelId && { modelId: this.config.modelId }),
                ...memory,
            }),
            signal: this.abortController.signal,
        });

        if (!response.ok) throw await this.turnError(response);

        yield* this.parseAgentEventStream(response.body);
    }

    public async *resumeAgentTurn(orgId: string, sessionId: string, decision: { accepted?: boolean; clientResult?: any }): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();

        // La reprise relance le fournisseur : mêmes souvenirs que le tour, sinon une sélection sans requête.
        const memory = this.serverMemory?.orgId === orgId
            ? this.serverMemory.memory
            : serverMemoryContext(await memoryForTurn(defaultMemoryDeps(), orgId, ''));

        const response = await aiFetch(`/api/orgs/${orgId}/ai/chat/${sessionId}/tool-result`, {
            method: 'POST',
            body: JSON.stringify({
                ...decision,
                provider: this.requestProvider,
                reasoningEffort: this.config.reasoningEffort,
                ...(this.config.modelId && { modelId: this.config.modelId }),
                ...memory,
            }),
            signal: this.abortController.signal,
        });

        if (!response.ok) throw await this.turnError(response);

        yield* this.parseAgentEventStream(response.body);
    }

    private async *parseAgentEventStream(body: ReadableStream<Uint8Array> | null): AsyncGenerator<any, void, unknown> {
        if (!body) throw new Error('Réponse vide du serveur.');

        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const chunks = buffer.split('\n\n');
            buffer = chunks.pop() || '';

            for (const chunk of chunks) {
                const line = chunk.split('\n').find((l) => l.startsWith('data:'));
                if (!line) continue;
                try {
                    yield JSON.parse(line.slice(5).trim());
                } catch {
                    // ignore malformed lines
                }
            }
        }
    }

    public interrupt() {
        if (this.isLocal) {
            localLLM.interrupt();
        } else {
            if (this.abortController) {
                this.abortController.abort();
                this.abortController = null;
            }
        }
    }

    private abortController: AbortController | null = null;
    /** Souvenirs du dernier tour du régime server (`memoryContext`), renvoyés à la reprise du même tour. */
    private serverMemory: { orgId: string; memory: ReturnType<typeof serverMemoryContext> } | null = null;

    private async *chatOpenAICompatible(messages: any[]): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();

        const orgId = openedOrg.value?.id;
        if (!orgId) throw new Error("Aucune organisation ouverte");

        const url = `/api/orgs/${orgId}/ai/proxy?provider=${this.config.provider}${this.config.modelId ? `&model=${encodeURIComponent(this.config.modelId)}` : ''}`;

        const response = await aiFetch(url, {
            method: 'POST',
            body: JSON.stringify({
                model: this.config.modelId || 'gpt-4o',
                messages: messages,
                stream: true,
                stream_options: { include_usage: true },
                temperature: 0.7
            }),
            signal: this.abortController.signal
        });

        if (!response.ok) {
            const err = await response.text();
            throw new Error(`Erreur Proxy Backend: ${response.status} ${err}`);
        }

        yield* this.parseSSEStream(response.body);
    }

    private async *chatGemini(messages: any[]): AsyncGenerator<any, void, unknown> {
        this.abortController = new AbortController();

        const orgId = openedOrg.value?.id;
        if (!orgId) throw new Error("Aucune organisation ouverte");

        const url = `/api/orgs/${orgId}/ai/proxy?provider=${this.config.provider}${this.config.modelId ? `&model=${encodeURIComponent(this.config.modelId)}` : ''}`;

        const geminiMessages = messages
          .filter((m: any) => m.role !== 'system')
          .map((msg: any) => {
              let role = msg.role === 'assistant' ? 'model' : 'user';
              return { role, parts: [{ text: msg.content || '' }] };
          }).filter((m: any) => m.parts && m.parts[0] && m.parts[0].text && m.parts[0].text.trim() !== '');

        const systemMsgs = messages.filter((m: any) => m.role === 'system');
        const systemInstruction = systemMsgs.length > 0 ? {
            parts: [{ text: systemMsgs.map((m: any) => m.content).join('\n') }]
        } : undefined;

        const contents = geminiMessages.filter((m: any) => m.role !== 'system');

        const response = await aiFetch(url, {
            method: 'POST',
            body: JSON.stringify({
                contents,
                systemInstruction,
                generationConfig: { temperature: 0.7 }
            }),
            signal: this.abortController.signal
        });

        if (!response.ok) {
            const err = await response.text();
            throw new Error(`Erreur Proxy Backend: ${response.status} ${err}`);
        }

        const reader = response.body?.getReader();
        if (!reader) throw new Error("No reader");

        const decoder = new TextDecoder();
        const parser = new ToolCallStreamParser();

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            const chunk = decoder.decode(value, { stream: true });
            const lines = chunk.split('\n');
            
            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    const data = line.slice(6);
                    if (data === '[DONE]') break;
                    try {
                        const parsed = JSON.parse(data);

                        // usageMetadata est un frère de candidates, cumulatif à chaque chunk : le
                        // dernier reçu avant la fin du flux est le bon, pas besoin de condition sur text.
                        if (parsed.usageMetadata) {
                            yield {
                                type: 'usage',
                                promptTokens: parsed.usageMetadata.promptTokenCount,
                                completionTokens: parsed.usageMetadata.candidatesTokenCount,
                                totalTokens: parsed.usageMetadata.totalTokenCount,
                                reasoningTokens: parsed.usageMetadata.thoughtsTokenCount,
                            };
                        }

                        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        if (text) yield* toolStream(parser.push(text));
                    } catch (e) {
                        // ignore JSON parse error on incomplete chunks
                    }
                }
            }
        }

        yield* toolStream(parser.flush());
    }

    private async *parseSSEStream(body: ReadableStream<Uint8Array> | null): AsyncGenerator<any, void, unknown> {
        if (!body) throw new Error("No response body");

        const reader = body.getReader();
        const decoder = new TextDecoder();
        const parser = new ToolCallStreamParser();
        // Une ligne SSE peut être coupée entre deux paquets réseau : on ne traite que les lignes complètes.
        let pending = "";
        let finished = false;

        const handle = function* (line: string): Generator<any> {
            if (!line.startsWith('data: ')) return;
            const data = line.slice(6).trim();
            if (data === '[DONE]') { finished = true; return; }
            let parsed: any;
            try { parsed = JSON.parse(data); } catch { return; }

            // Chunk terminal (choices vide) quand stream_options.include_usage est honoré
            // par le serveur en face — indépendant du traitement du contenu ci-dessous.
            if (parsed.usage) {
                yield {
                    type: 'usage',
                    promptTokens: parsed.usage.prompt_tokens,
                    completionTokens: parsed.usage.completion_tokens,
                    totalTokens: parsed.usage.total_tokens,
                    reasoningTokens: parsed.usage.completion_tokens_details?.reasoning_tokens,
                };
            }
            const content = parsed.choices?.[0]?.delta?.content || '';
            if (content) yield* toolStream(parser.push(content));
        };

        while (!finished) {
            const { done, value } = await reader.read();
            if (done) break;
            pending += decoder.decode(value, { stream: true });
            const lines = pending.split('\n');
            pending = lines.pop() ?? '';
            for (const line of lines) yield* handle(line);
        }
        if (pending) yield* handle(pending);
        yield* toolStream(parser.flush());
    }
}

/**
 * Liste les modèles déjà présents sur l'Ollama d'une organisation, via sa Synco AI Gateway (pas
 * d'appel direct navigateur → Ollama, pour éviter une config CORS séparée sur Ollama). La
 * passerelle sait elle-même où joindre Ollama (OLLAMA_URL, config de déploiement) — on ne le lui
 * dit pas ici. Utilisé par AISettings.vue pour peupler le sélecteur de modèle du provider 'gateway'.
 *
 * Même contrôle que gatewayFetch (audit FC5) : avant ce correctif, chaque frappe dans le champ
 * d'URL (débounce 500ms côté AISettings.vue) envoyait le jeton Keycloak complet à l'origine en
 * cours de saisie, sans aucune validation.
 */
export async function listGatewayModels(gatewayUrl: string, orgId: string): Promise<string[]> {
    const userId = user.value?.id;
    if (!userId) throw new Error('Utilisateur non identifié.');
    const base = await assertAllowedGateway(gatewayUrl, userId, orgId);

    // Ticket `sgt1` court de l'API (comme `chatGateway`) : jamais le jeton Keycloak vers la passerelle.
    const ticketRes = await sfetch(`/api/orgs/${orgId}/ai/gateway-ticket`, { method: 'POST' });
    if (!ticketRes.ok) {
        const body = await ticketRes.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error === 'gateway_not_configured'
            ? "Enregistrez d'abord l'URL de la passerelle pour lister ses modèles."
            : `Impossible d'obtenir l'accès à la passerelle (${ticketRes.status}).`);
    }
    const { ticket, url: configuredUrl } = await ticketRes.json() as { ticket: string; url: string };
    // Le ticket n'est présenté qu'à l'origine enregistrée par l'org, jamais à une URL en cours de saisie.
    if (parseGatewayUrl(configuredUrl).origin !== parseGatewayUrl(gatewayUrl).origin) {
        throw new Error("Enregistrez d'abord l'URL de la passerelle pour lister ses modèles.");
    }

    const res = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${ticket}` } });

    if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(body.error || `Erreur ${res.status} lors de la récupération des modèles.`);
    }

    const data = await res.json();
    return Array.isArray(data.models) ? data.models : [];
}

export const aiService = new AIService();

// Vue Reactive Bindings for OrgAI.vue compatibility
export const aiIsLocal = computed(() => aiService.isLocal);

export const aiSessionMessages = ref<any[]>([]);

export const chatSessions = ref<any[]>([]);
export const activeSessionId = ref<string | null>(null);

export const fetchSessions = async () => {
    if (!openedOrg.value) return;
    try {
        const orgId = openedOrg.value.id;
        const res = await sfetch(`/api/orgs/${orgId}/ai/sessions`);
        if (res.ok) {
            const sessions: any[] = await res.json();

            await Promise.all(sessions.map(async (session) => {
                // Migration douce : un titre encore en clair (ancien format) est réécrit chiffré à la prochaine synchro.
                if (isClearSessionTitle(session.title)) clearTitleSessions.set(session.id, session.title);
                else clearTitleSessions.delete(session.id);
                // Titre chiffré des anciennes conversations du régime `gateway` (on ne l'écrit plus, on le lit).
                // Détecté par le préfixe "gcm1:" du champ lui-même, PAS par session.encryptionScheme : la
                // passerelle Synco AI Gateway ne pose jamais ce marqueur (elle chiffre/déchiffre chaque
                // champ selon son propre préfixe, sans jamais lire/écrire encryptionScheme — voir
                // Synco_AI_Gateway/src/crypto.rs::decrypt_field_if_encrypted), donc s'y fier laisserait
                // le titre affiché en clair-ciphertext indéfiniment. Un titre pas encore posé (session
                // flambant neuve) reste le défaut en clair de synco_api, sans préfixe "gcm1:".
                if (typeof session.title === 'string' && session.title.startsWith('gcm1:')) {
                    try {
                        const key = await ensureAiSessionKey(orgId);
                        session.title = await decryptAiField(key, session.id, '__session_title__', 'title', session.title);
                    } catch (e) {
                        session.title = '🔒 Titre chiffré';
                    }
                }
            }));

            chatSessions.value = sessions;
        }
    } catch (e) {
        console.error("Erreur chargement des sessions", e);
    }
};

/**
 * Reconstruit les turns "parts" (texte + tools entrelacés) affichés par OrgAI.vue à partir des
 * StoredMessage[] structurés persistés par la nouvelle boucle d'agent serveur (rôles 'user' /
 * 'assistant' avec toolCalls / 'tool' avec le résultat) — sans quoi une session rechargée perd
 * tout l'affichage des tools (ils n'existent que sous forme de turns "parts" côté client).
 * Une seule "turn" regroupe tout ce qui suit un message 'user', jusqu'au 'user' suivant :
 * une réponse peut en effet être composée de plusieurs StoredMessage successifs (texte, tool,
 * texte, tool...) qui forment visuellement un seul tour assistant continu.
 */
/** Résumé de compactage du runtime (15 §4.1) : texte écrit par un modèle, jamais affiché comme une réponse de Synco AI. */
export const isCompactionStored = (m: any): boolean =>
    m?.role === 'assistant' && typeof m.id === 'string' && m.id.startsWith('cmp-') && !(m.toolCalls?.length);

export function convertStoredMessagesToChatMessages(stored: any[]): any[] {
    const result: any[] = [];
    let currentTurn: any = null;

    for (const m of stored) {
        if (isCompactionStored(m)) continue;
        if (m.role === 'user') {
            currentTurn = null;
            result.push({ role: 'user', content: stripInjectedMemory(m.content || '') });
            continue;
        }

        if (!currentTurn) {
            currentTurn = { role: 'assistant', content: '', viaAgentLoop: true, parts: [] };
            result.push(currentTurn);
        }

        if (m.role === 'assistant') {
            // Le raisonnement précède toujours la réponse dans l'ordre réel de génération du
            // modèle : poussé avant le texte, pour que la timeline rechargée retrouve le même
            // ordre qu'un tour vécu en direct (consumeAgentStream pousse aussi 'thinking' avant 'text').
            if (m.thinking) currentTurn.parts.push({ type: 'thinking', text: m.thinking });
            if (m.content) currentTurn.parts.push({ type: 'text', text: m.content });

            // Un tour peut enchaîner plusieurs appels provider (texte -> tool -> texte...), chacun
            // avec son propre usage : on cumule pour obtenir le total réel du tour, pas juste le
            // dernier appel.
            if (m.usage) {
                const acc = currentTurn.usage || { promptTokens: 0, completionTokens: 0, totalTokens: 0, reasoningTokens: 0 };
                currentTurn.usage = {
                    promptTokens: acc.promptTokens + (m.usage.promptTokens || 0),
                    completionTokens: acc.completionTokens + (m.usage.completionTokens || 0),
                    totalTokens: acc.totalTokens + (m.usage.totalTokens || 0),
                    reasoningTokens: acc.reasoningTokens + (m.usage.reasoningTokens || 0),
                };
            }

            for (const tc of m.toolCalls || []) {
                currentTurn.parts.push({
                    type: 'tool',
                    tool: {
                        toolCallId: tc.id,
                        name: tc.name,
                        args: tc.arguments,
                        status: tc.status === 'error' ? 'error' : 'pending',
                        category: tc.category,
                        mutating: tc.mutating,
                        messageId: m.id,
                    },
                });
            }
        } else if (m.role === 'tool') {
            const part = currentTurn.parts.find((p: any) => p.type === 'tool' && p.tool.toolCallId === m.toolCallId);
            if (part) {
                part.tool.status = m.toolResult?.error ? 'error' : 'done';
                part.tool.result = m.toolResult;
            }
        }
    }

    return result;
}

/** true si ces messages viennent de la nouvelle boucle d'agent serveur (présence d'un rôle 'tool' ou de toolCalls structurés). */
export function isStructuredAgentTranscript(messages: any[]): boolean {
    return messages.some((m) => m.role === 'tool' || (Array.isArray(m.toolCalls) && m.toolCalls.length > 0));
}

/**
 * true si au moins un champ de ces StoredMessage[] porte le préfixe "gcm1:" (nouveau flux agent
 * serveur, provider 'gateway'). Sert de détecteur à la place de `session.encryptionScheme` : la
 * passerelle Synco AI Gateway ne pose jamais ce marqueur côté synco_api (elle chiffre/déchiffre
 * chaque champ selon son propre préfixe uniquement, cf. Synco_AI_Gateway/src/crypto.rs —
 * `decrypt_field_if_encrypted`/`encrypt_field` ne lisent/écrivent jamais encryptionScheme), donc
 * une session gateway a systématiquement encryptionScheme === null malgré un contenu chiffré.
 */
function hasEncryptedGatewayFields(messages: any[]): boolean {
    return messages.some((m) => {
        if (typeof m.content === 'string' && m.content.startsWith('gcm1:')) return true;
        if (typeof m.thinking === 'string' && m.thinking.startsWith('gcm1:')) return true;
        if (typeof m.toolResult === 'string' && m.toolResult.startsWith('gcm1:')) return true;
        if (Array.isArray(m.toolCalls) && m.toolCalls.some((tc: any) => typeof tc.arguments === 'string' && tc.arguments.startsWith('gcm1:'))) return true;
        return false;
    });
}

/**
 * Déchiffre les champs opaques `"gcm1:..."` d'un StoredMessage[] issu du nouveau flux agent
 * serveur : `content`, `thinking`, `toolResult`, `toolCalls[].arguments`, tous liés par AAD à `session.id` +
 * l'id du message (cf. E2EE_PLAN.md §2 et §4.3). Chaque champ est déchiffré indépendamment — un
 * échec isolé (auth GCM invalide, JSON malformé) retombe sur un placeholder pour CE champ, sans
 * effacer le reste de l'historique : sans marqueur de session fiable (cf. hasEncryptedGatewayFields
 * ci-dessus), on ne peut plus présumer que TOUT le contenu d'une session est chiffré de façon
 * homogène. `pendingToolCall.args` n'est décrypté nulle part côté frontend aujourd'hui (aucun
 * composant ne lit `session.pendingToolCall`) — laissé chiffré tel quel plutôt que déchiffré pour
 * rien ; utiliser decryptAiField(key, session.id, '__pending__', 'pending_tool_call_args', ...) le
 * jour où une UI en a besoin.
 */
async function decryptGatewaySessionMessages(key: CryptoKey, sessionId: string, messages: any[]): Promise<any[]> {
    return Promise.all(messages.map(async (m) => {
        const out = { ...m };

        if (typeof out.content === 'string' && out.content.startsWith('gcm1:')) {
            try {
                out.content = await decryptAiField(key, sessionId, m.id, 'content', out.content);
            } catch (e) {
                console.error("[E2EE] Échec du déchiffrement du contenu du message", m.id, e);
                out.content = '[⚠️ Contenu illisible.]';
            }
        }

        if (typeof out.thinking === 'string' && out.thinking.startsWith('gcm1:')) {
            try {
                out.thinking = await decryptAiField(key, sessionId, m.id, 'thinking', out.thinking);
            } catch (e) {
                console.error("[E2EE] Échec du déchiffrement du raisonnement", m.id, e);
                out.thinking = undefined;
            }
        }

        if (typeof out.toolResult === 'string' && out.toolResult.startsWith('gcm1:')) {
            try {
                out.toolResult = JSON.parse(await decryptAiField(key, sessionId, m.id, 'tool_result', out.toolResult));
            } catch (e) {
                console.error("[E2EE] Échec du déchiffrement du résultat d'outil", m.id, e);
                out.toolResult = { error: 'Résultat illisible.' };
            }
        }

        if (Array.isArray(out.toolCalls)) {
            out.toolCalls = await Promise.all(out.toolCalls.map(async (tc: any) => {
                if (typeof tc.arguments === 'string' && tc.arguments.startsWith('gcm1:')) {
                    try {
                        const decrypted = await decryptAiField(key, sessionId, m.id, `tool_call_arguments:${tc.id}`, tc.arguments);
                        return { ...tc, arguments: JSON.parse(decrypted) };
                    } catch (e) {
                        console.error("[E2EE] Échec du déchiffrement des arguments d'outil", tc.id, e);
                        return { ...tc, arguments: {} };
                    }
                }
                return tc;
            }));
        }

        return out;
    }));
}

/**
 * Une conversation ne se poursuit qu'avec un provider de la même famille (stockage et pilotage
 * différents : clair côté serveur, chiffré par la passerelle, ou piloté par le navigateur). À
 * l'ouverture d'une ancienne conversation d'une autre famille, on bascule donc temporairement sur un
 * provider compatible, sans toucher au choix mémorisé de l'utilisateur.
 */
const alignProviderWithSession = (regime: SessionRegime | null) => {
    activeSessionRegime.value = regime;
    sessionProviderOverride.value = null;
    if (!regime || regimeOf(aiService.provider) === regime) return;
    sessionProviderOverride.value = providerForRegime(aiService.orgConfig, regime, aiService.orgConfig.defaultProvider);
};

/** Enregistrement des conversations runtime ouvertes (PC81) ; remplaçable dans les tests. */
export const runtimeConversationRegistrar = {
    async register(orgId: string, sessionId: string): Promise<void> {
        const ui = await import('./aiRuntimeUi');
        await ui.registerOpenedRuntimeConversation(ui.runtimeDeps(), orgId, sessionId);
    },
};

/** Conversations `conv-gcm1-v1` (retour en local, runtime) : lecture/écriture sous la clé `CK` ; remplaçable dans les tests. */
export const convHistoryIo = {
    async open(orgId: string, sessionId: string, raw: unknown): Promise<any[]> {
        const ui = await import('./aiRuntimeUi');
        return ui.conversationHistory.open(orgId, sessionId, raw);
    },
    async seal(orgId: string, sessionId: string, display: readonly unknown[]): Promise<unknown[]> {
        const ui = await import('./aiRuntimeUi');
        return ui.conversationHistory.seal(orgId, sessionId, display);
    },
};
/** La conversation ouverte tourne sur le runtime (`session.regime === 'runtime'`) : l'app n'en est que la fenêtre (L12). */
export const activeSessionIsRuntime = ref(false);

/** Schéma de la conversation ouverte (`conv-gcm1-v1` : historique chiffré sous `CK`, jamais en blob E2EE). */
const activeSessionIsConv = ref(false);

export const loadSession = async (id: string) => {
    if (!openedOrg.value) return;
    try {
        const orgId = openedOrg.value.id;
        const res = await sfetch(`/api/orgs/${orgId}/ai/sessions/${id}`);
        if (res.ok) {
            const session = await res.json();
            activeSessionId.value = session.id;

            let loadedMessages = session.messages || [];
            activeSessionReadOnly.value = false;
            activeSessionIsConv.value = session.encryptionScheme === 'conv-gcm1-v1';
            activeSessionIsRuntime.value = session.regime === 'runtime';

            // PC81 : l'ouverture d'une conversation runtime de l'org l'enregistre, sinon la synchro ne la délègue pas.
            if (session.regime === 'runtime') {
                try {
                    await runtimeConversationRegistrar.register(orgId, session.id);
                } catch { /* non bloquant : une conversation non enregistrée reste simplement non déléguée */ }
            }

            // Tableau de messages sans aucun champ chiffré par la passerelle : stocké en clair (cas 1).
            activeSessionLegacyPlain.value = Array.isArray(loadedMessages) && loadedMessages.length > 0
                && !hasEncryptedGatewayFields(loadedMessages) && !isStructuredAgentTranscript(loadedMessages);

            let regime: SessionRegime | null = null;
            if (Array.isArray(loadedMessages) && loadedMessages.length > 0) {
                // Ancienne conversation du régime `gateway` (lecture seule du format) : elle se lit avec la
                // clé de session IA, puis se POURSUIT en régime `client` (la passerelle n'est plus qu'un
                // fournisseur appelé par la boucle locale) ; la prochaine synchro écrit le format client.
                regime = hasEncryptedGatewayFields(loadedMessages) ? 'client'
                    : isStructuredAgentTranscript(loadedMessages) ? 'server'
                    : 'client';
            } else if (loadedMessages && loadedMessages.isE2EE) {
                regime = 'client';
            }

            if (activeSessionIsConv.value) {
                // `conv-gcm1-v1` (03 §6.3) : historique sous la clé de conversation `CK`, relu en strict.
                try {
                    loadedMessages = await convHistoryIo.open(orgId, session.id, loadedMessages);
                } catch (e) {
                    console.error("Erreur de lecture de la conversation chiffrée (conv-gcm1-v1)", e);
                    activeSessionReadOnly.value = true;
                    loadedMessages = [{ role: 'system', content: '[🔒 Conversation chiffrée. Clé de conversation indisponible sur cet appareil.]' }];
                }
                regime = session.regime === 'client' ? 'client' : 'server';
            } else if (Array.isArray(loadedMessages) && hasEncryptedGatewayFields(loadedMessages)) {
                // Cas 3 (nouveau) : structure JSON en clair, mais content/toolResult/toolCalls[].arguments
                // sont des chaînes opaques "gcm1:..." chiffrées avec la clé de session IA de l'org.
                try {
                    const key = await ensureAiSessionKey(orgId);
                    loadedMessages = await decryptGatewaySessionMessages(key, session.id, loadedMessages);
                } catch (e) {
                    activeSessionReadOnly.value = true;
                    if (e instanceof AiSessionKeyUnavailableError) {
                        loadedMessages = [{ role: 'system', content: '[🔒 Conversation chiffrée. Clé privée manquante.]' }];
                    } else {
                        console.error("Erreur de déchiffrement de la session AI (gateway)", e);
                        loadedMessages = [{ role: 'system', content: '[⚠️ Impossible de déchiffrer cette conversation.]' }];
                    }
                }
            } else if (loadedMessages && loadedMessages.isE2EE && loadedMessages.ciphertext && loadedMessages.encryptedAesKey && loadedMessages.iv) {
                // Cas 2 (legacy E2EE client-driven, providers 'local'/'custom') : enveloppe auto-chiffrée (RSA, ou pq1 en v5).
                if (E2EEUnloked.value) {
                    try {
                        const decryptedStr = await decryptFromPeer(
                            loadedMessages.ciphertext,
                            loadedMessages.encryptedAesKey,
                            loadedMessages.iv,
                            privateKey.value,
                            selfSeal(user.value?.id ?? '')
                        );
                        loadedMessages = JSON.parse(decryptedStr);
                    } catch (e) {
                        console.error("Erreur de déchiffrement de la session AI", e);
                        activeSessionReadOnly.value = true;
                        loadedMessages = [{ role: 'system', content: '[⚠️ Impossible de déchiffrer cette conversation.]' }];
                    }
                } else {
                    activeSessionReadOnly.value = true;
                    loadedMessages = [{ role: 'system', content: '[🔒 Conversation chiffrée. Clé privée manquante.]' }];
                }
            }
            // Sinon cas 1 (legacy le plus ancien) : messages déjà en clair, rien à faire.

            if (Array.isArray(loadedMessages) && isStructuredAgentTranscript(loadedMessages)) {
                loadedMessages = convertStoredMessagesToChatMessages(loadedMessages);
            }

            // Conversation runtime : un appel `propose_actions` de l'historique redevient une carte de plan.
            if (session.regime === 'runtime' && Array.isArray(loadedMessages)) { planPartsFromHistory(loadedMessages); artifactPartsFromHistory(loadedMessages); subtaskPartsFromHistory(loadedMessages); }
            aiSessionMessages.value = loadedMessages;
            alignProviderWithSession(regime);
        }
    } catch (e) {
        console.error("Erreur chargement de la session", e);
    }
};

export const deleteSession = async (id: string) => {
    if (!openedOrg.value) return;
    try {
        const res = await sfetch(`/api/orgs/${openedOrg.value.id}/ai/sessions/${id}`, {
            method: 'DELETE'
        });
        if (res.ok) {
            if (activeSessionId.value === id) {
                aiSessionMessages.value = [];
                activeSessionId.value = null;
            }
            await fetchSessions();
        }
    } catch (e) {
        console.error("Erreur suppression de la session", e);
    }
};

export const newSession = () => {
    aiService.interrupt();
    aiSessionMessages.value = [];
    activeSessionId.value = null;
    activeSessionRegime.value = null;
    activeSessionLegacyPlain.value = false;
    activeSessionReadOnly.value = false;
    activeSessionIsConv.value = false;
    activeSessionIsRuntime.value = false;
    sessionProviderOverride.value = null;
};

/**
 * true quand la conversation est pilotée par le navigateur (WebGPU local, serveur custom) : c'est
 * alors `clientAgentTurn` qui fait tourner la boucle d'agent, avec le même flux d'événements que le
 * serveur pour les autres fournisseurs.
 */
/**
 * La conversation affichée n'est pas chiffrée de bout en bout : provider piloté par le serveur (qui
 * doit lire les messages) ou ancienne session enregistrée en clair. Sert à la bannière d'OrgAI.vue.
 */
export const aiSessionNotEncrypted = computed(() =>
    activeSessionLegacyPlain.value || (activeSessionRegime.value ?? regimeOf(aiService.provider)) === 'server');

export const aiIsClientDriven = computed(() => regimeOf(aiService.provider) === 'client');

// Un petit modèle se perd dans une liste de 21 outils : on lui en donne le noyau.
const SMALL_MODEL_TOOLS = [
    'search_messages', 'search_documentation', 'read_documentation', 'list_documentation',
    'read_tasks', 'create_task', 'list_spaces', 'ask_question',
];

/** Fenêtre de contexte supposée d'un moteur piloté par le navigateur (aucune fenêtre déclarée côté app) : petit modèle WebGPU, sinon serveur custom ou passerelle. */
export const clientContextTokens = (provider: string): number => (provider === 'local' ? 8_192 : 32_000);

const clientAgentDeps = (orgId: string): ClientAgentDeps => ({
    orgId,
    effort: aiService.config.reasoningEffort,
    getMessages: () => aiSessionMessages.value,
    chat: async function* (messages) { yield* await aiService.chat(messages); },
    interrupt: () => aiService.interrupt(),
    contextTokens: clientContextTokens(aiService.provider),
    allowedTools: aiService.isLocal && localLLM.selectedModel.value?.tier === 3 ? SMALL_MODEL_TOOLS : undefined,
    // Messages de l'appareil fusionnés dans `search_everything` (L15z) : index local déchiffré, rien envoyé à l'API.
    searchMessages: async (query) => (await import('./agent/localMessageSearch')).searchLocalIndex(query, 10),
    // Mémoire de l'agent (15 §4.3) : souvenirs déchiffrés sur l'appareil, injectés si la politique et l'interrupteur le permettent.
    memoryFor: (query) => memoryForTurn(defaultMemoryDeps(), orgId, query),
    memoryOffered: () => memoryOffered(defaultMemoryDeps(), orgId),
});

/** Tour d'agent d'un moteur piloté par le navigateur. Le message de l'utilisateur est déjà dans aiSessionMessages. */
export const clientAgentTurn = (orgId: string) => startClientAgentTurn(clientAgentDeps(orgId));

export const resumeClientAgent = (orgId: string, tool: PendingClientTool, decision: ClientDecision) =>
    resumeClientAgentTurn(clientAgentDeps(orgId), tool, decision);

export const aiActiveProvider = computed(() => aiService.provider);
/** Choix actif tel que stocké : identifiant de l'org ou `personal:<id>`. */
export const aiActiveChoice = computed(() => aiService.choice);
/** Fournisseurs personnels du membre proposés dans le sélecteur (« Mes fournisseurs »). */
export const aiPersonalProviders = computed(() => aiService.personalProviders);
export const aiEnabledProviders = computed(() => enabledProviderIds(aiService.orgConfig));
export const aiDefaultProvider = computed(() => aiService.orgConfig.defaultProvider);
export const aiEffort = computed<ReasoningEffort>(() => aiService.config.reasoningEffort || 'medium');
/** Modèle effectivement utilisé par le fournisseur actif (choix du membre, sinon le défaut). */
export const aiActiveModel = computed(() => aiService.config.modelId);

const saveUserPrefs = (patch: AiUserPrefs) => {
    const orgId = openedOrg.value?.id;
    if (!orgId) return;
    if (patch.provider) prefItem('provider', orgId).Item.value = patch.provider;
    if (patch.reasoningEffort) prefItem('effort', orgId).Item.value = patch.reasoningEffort;
};

/**
 * true une fois les choix de l'utilisateur lus sur son compte. Avant, le provider effectif n'est que le
 * défaut de l'org : démarrer le modèle local à ce moment gaspillerait des Go pour qui préfère un autre provider.
 */
export const aiPrefsReady = computed(() => {
    const orgId = openedOrg.value?.id;
    if (!orgId) return false;
    const provider = prefItem('provider', orgId);
    // Un choix `personal:<id>` n'est résolu qu'une fois la liste du membre lue : sinon le défaut de l'org démarrerait.
    const personalReady = !personalIdOfChoice(provider.Item.value) || personalRows.value?.orgId === orgId;
    return (provider.isLoaded.value && prefItem('effort', orgId).isLoaded.value && prefItem('model', orgId).isLoaded.value && personalReady) || prefsFallbackElapsed.value;
});

/**
 * Reprend la conversation affichée comme point de départ d'une nouvelle session. Les tours gardent leur
 * structure (étapes d'outils, raisonnement) : l'affichage reste identique, et le moteur local rejoue
 * les outils et leurs résultats depuis ces parts. Un outil resté en attente de confirmation est
 * refusé, sinon il bloquerait la saisie dans la nouvelle session.
 */
const forkMessages = (messages: any[]) => {
    const copy = JSON.parse(JSON.stringify(messages)) as any[];
    for (const m of copy) {
        for (const part of m.parts ?? []) {
            if (part.type === 'tool' && (part.tool.status === 'pending' || part.tool.status === 'executing')) {
                part.tool.status = 'rejected';
            }
        }
    }
    return copy.filter((m) => m.role === 'user' || m.role === 'assistant');
};

/**
 * Choisit le provider pour l'utilisateur courant. Si la conversation en cours ne peut pas être poursuivie
 * avec ce provider (autre famille), une nouvelle session est ouverte : 'forked' quand elle reprend la conversation
 * déjà affichée (possible vers un provider piloté par le navigateur, qui reçoit tout l'historique à chaque
 * message), 'new' quand elle repart de zéro (le serveur et la passerelle ne reçoivent que le dernier message).
 */
export const setActiveProvider = (choice: AiProviderChoice): 'forked' | 'new' | false => {
    const personalId = personalIdOfChoice(choice);
    const personal = personalId ? aiService.personalProviders.find(p => p.id === personalId) : undefined;
    if (personalId ? !personal : !(isProviderId(choice) && aiService.orgConfig.providers[choice]?.enabled)) return false;
    const provider: AiProviderId = personal ? personal.kind : (choice as AiProviderId);
    const hasConversation = aiSessionMessages.value.some((m: any) => m.role === 'user' || m.role === 'assistant');
    const currentRegime = activeSessionRegime.value ?? regimeOf(aiService.provider);
    const startedNew = hasConversation && regimeOf(provider) !== currentRegime;
    let result: 'forked' | 'new' | false = false;
    if (startedNew) {
        const carried = regimeOf(provider) === 'client' ? forkMessages(aiSessionMessages.value) : [];
        newSession();
        if (carried.length) aiSessionMessages.value = carried;
        result = carried.length ? 'forked' : 'new';
    }
    sessionProviderOverride.value = null;
    saveUserPrefs({ provider: choice });
    return result;
};

export const setReasoningEffort = (effort: ReasoningEffort) => saveUserPrefs({ reasoningEffort: effort });

/**
 * Choisit le modèle d'un fournisseur (parmi ceux que l'admin, ou le membre pour le sien, a ajoutés) et en fait le
 * fournisseur actif. Même règle que `setActiveProvider` pour la conversation en cours.
 */
export const setActiveModel = (choice: AiProviderChoice, modelId: string): 'forked' | 'new' | false => {
    const orgId = openedOrg.value?.id;
    if (!orgId) return false;
    const item = prefItem('model', orgId).Item;
    const map = { ...parseModelPrefs(item.value), [choice]: modelId };
    item.value = JSON.stringify(map);
    return choice === aiService.choice ? false : setActiveProvider(choice);
};

watch([() => openedOrg.value?.id, () => aiPrefsReady.value], ([orgId, ready]) => {
    if (orgId && ready && aiService.isLocal) localLLM.warmupInBackground();
});

/** Titre neutre envoyé à la création : l'API ne voit jamais le début de la demande. */
export const NEUTRAL_SESSION_TITLE = 'Nouvelle conversation';

/** Sessions dont le titre est encore en clair côté serveur (ancien format) → titre à réécrire chiffré. */
const clearTitleSessions = new Map<string, string>();

/** Titre en clair à migrer : ni `gcm1:`, ni un titre neutre/par défaut (rien de secret à protéger). */
const isClearSessionTitle = (title: unknown): title is string =>
    typeof title === 'string' && title !== '' && !title.startsWith('gcm1:')
    && title !== NEUTRAL_SESSION_TITLE && title !== 'Nouvelle session';

/** Titre `gcm1:` sous la clé de session IA de l'org, AAD `{sessionId}:__session_title__:title` (comme la lecture). */
const sealSessionTitle = async (orgId: string, sessionId: string, title: string): Promise<string> =>
    encryptAiField(await ensureAiSessionKey(orgId), sessionId, '__session_title__', 'title', title);

/**
 * Conversation à synchroniser, figée au moment de l'appel (L23) : la synchro ne relit JAMAIS la conversation affichée
 * après un `await`. Un PATCH vise toujours `sessionId` ; une création n'affiche son identifiant que par `onCreated`.
 */
export interface SyncTarget {
    orgId: string;
    sessionId: string | null;
    messages: unknown[];
    isConv: boolean;
    readOnly: boolean;
    /** Identifiant rendu par la création. Par défaut : affiché seulement si la même conversation l'est encore. */
    onCreated?: (sessionId: string) => void;
}

/** La conversation affichée, figée maintenant. */
export const activeSyncTarget = (): SyncTarget | null => (openedOrg.value ? {
    orgId: openedOrg.value.id,
    sessionId: activeSessionId.value,
    messages: aiSessionMessages.value,
    isConv: activeSessionIsConv.value,
    readOnly: activeSessionReadOnly.value,
} : null);

export const syncSession = async (lastPrompt: string) => {
    const target = activeSyncTarget();
    if (target) await syncConversation(target, lastPrompt);
};

export const syncConversation = async (target: SyncTarget, lastPrompt: string) => {
    // Conversation illisible ici : ce qui s'affiche n'est pas l'historique, l'écrire l'écraserait.
    if (target.readOnly) return;
    try {
        let payloadMessages: unknown = target.messages;
        let encryptedPayload = false;

        if (target.isConv && target.sessionId) {
            // `conv-gcm1-v1` : l'API n'accepte que des champs `gcm1:` sous `CK` (jamais le blob E2EE).
            try {
                payloadMessages = await convHistoryIo.seal(target.orgId, target.sessionId, target.messages);
                encryptedPayload = true;
            } catch (e) {
                console.error("Erreur de chiffrement de la conversation (conv-gcm1-v1)", e);
            }
        } else if (user.value?.publicKey && E2EEUnloked.value) {
            try {
                const encrypted = await encryptForPeer(
                    JSON.stringify(target.messages),
                    user.value.publicKey,
                    selfSeal(user.value.id),
                    user.value.publicKey
                );
                
                payloadMessages = {
                    isE2EE: true,
                    ciphertext: encrypted.ciphertext,
                    encryptedAesKey: encrypted.selfEncryptedAesKey || encrypted.encryptedAesKey,
                    iv: encrypted.iv
                };
                encryptedPayload = true;
            } catch (e) {
                console.error("Erreur de chiffrement E2EE de la session AI", e);
            }
        }
        // Refus d'écrire en clair : sans clé ou en cas d'échec de chiffrement, rien ne part vers le serveur.
        if (!encryptedPayload) return;

        if (!target.sessionId) {
            // Create session
            // L'identifiant (AAD du titre) n'existe qu'après la création : on crée avec un titre neutre,
            // puis le vrai titre part chiffré (PATCH) ; sans clé il reste local, jamais envoyé en clair.
            const title = lastPrompt.substring(0, 30) + (lastPrompt.length > 30 ? '...' : '');
            const orgId = target.orgId;
            const res = await sfetch(`/api/orgs/${orgId}/ai/sessions`, {
                method: 'POST',
                body: JSON.stringify({
                    title: NEUTRAL_SESSION_TITLE,
                    messages: payloadMessages
                })
            });
            if (res.ok) {
                const data = await res.json();
                if (target.onCreated) target.onCreated(data.id);
                else if (aiSessionMessages.value === target.messages && activeSessionId.value === null) activeSessionId.value = data.id;
                try {
                    await sfetch(`/api/orgs/${orgId}/ai/sessions/${data.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ title: await sealSessionTitle(orgId, data.id, title) })
                    });
                } catch (e) {
                    console.error("Titre de conversation non chiffré : laissé neutre", e instanceof Error ? e.name : 'erreur');
                }
                await fetchSessions();
            }
        } else {
            // Update session
            const orgId = target.orgId;
            const sessionId = target.sessionId;
            const body: { messages: unknown; title?: string } = { messages: payloadMessages };
            const clearTitle = clearTitleSessions.get(sessionId);
            if (clearTitle !== undefined) {
                try { body.title = await sealSessionTitle(orgId, sessionId, clearTitle); }
                catch (e) { console.error("Migration du titre impossible", e instanceof Error ? e.name : 'erreur'); }
            }
            const res = await sfetch(`/api/orgs/${orgId}/ai/sessions/${sessionId}`, {
                method: 'PATCH',
                body: JSON.stringify(body)
            });
            if (res.ok && body.title !== undefined) clearTitleSessions.delete(sessionId);
        }
    } catch (e) {
        console.error("Erreur synchro session", e);
    }
};
