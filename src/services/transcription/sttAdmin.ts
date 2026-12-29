/**
 * Réglages d'administration de la transcription (ORG_AI) : charge utile de `aiConfig.transcription`, test de clé et
 * consommation (synco_api `routes/aiTranscription.ts`).
 */
import type { ApiPort } from '@/services/aiRuntime/ports';
import type { KeyTestResult } from '@/services/aiPersonalProviders';
import { STT_PROVIDER_IDS, isSttCloudProvider, type SttConfig, type SttProviderEntry, type SttProviderId } from './sttProviders';

/** Formulaire d'un fournisseur dans la page de réglages. */
export interface SttProviderForm {
    enabled: boolean;
    modelId: string;
    models: string[];
    endpointUrl: string;
    gatewayUrl: string;
    apiKey: string;
    hasApiKey: boolean;
    removeKey: boolean;
    acceptedCloud: boolean;
    calls: boolean;
    voiceNotes: boolean;
}

export function formOf(id: SttProviderId, e: SttProviderEntry | undefined, defaults: { calls: boolean; voiceNotes: boolean }): SttProviderForm {
    return {
        enabled: !!e?.enabled,
        modelId: e?.modelId ?? (id === 'local' ? 'auto' : ''),
        models: [...(e?.models ?? [])],
        endpointUrl: e?.endpointUrl ?? '',
        gatewayUrl: e?.gatewayUrl ?? '',
        apiKey: '',
        hasApiKey: !!e?.hasApiKey,
        removeKey: false,
        acceptedCloud: !!e?.acceptedCloud,
        calls: e?.uses.calls ?? defaults.calls,
        voiceNotes: e?.uses.voiceNotes ?? defaults.voiceNotes,
    };
}

/**
 * `aiConfig.transcription` envoyé à l'API : la liste complète fait foi ; clé seulement si collée (`null` = supprimée,
 * absente = gardée).
 */
export function sttPayload(forms: Record<SttProviderId, SttProviderForm>, defaultProvider: SttProviderId, allowMemberChoice: boolean) {
    const providers = Object.fromEntries(STT_PROVIDER_IDS.map(id => {
        const f = forms[id];
        const models = id === 'local' ? f.models : [...new Set([f.modelId, ...f.models].filter(Boolean))];
        return [id, {
            enabled: f.enabled,
            ...(f.modelId && { modelId: f.modelId }),
            ...(models.length && { models }),
            ...(id === 'custom' && f.endpointUrl && { endpointUrl: f.endpointUrl.trim() }),
            ...(id === 'gateway' && f.gatewayUrl && { gatewayUrl: f.gatewayUrl.trim() }),
            ...(f.acceptedCloud && { acceptedCloud: true }),
            uses: { calls: f.calls, voiceNotes: f.voiceNotes },
            ...(isSttCloudProvider(id) && (f.apiKey ? { apiKey: f.apiKey } : f.removeKey ? { apiKey: null } : {})),
        }];
    }));
    return { defaultProvider, allowMemberChoice, providers };
}

/** Problème bloquant avant l'enregistrement (message pour l'admin), sinon `null`. */
export function validateSttForms(forms: Record<SttProviderId, SttProviderForm>, names: Record<SttProviderId, string>, initial: SttConfig): string | null {
    for (const id of STT_PROVIDER_IDS) {
        const f = forms[id];
        if (!f.enabled) continue;
        if (id === 'custom' && !f.endpointUrl.trim()) return `Il manque l'adresse du serveur pour ${names[id]}.`;
        if (id === 'gateway' && !f.gatewayUrl.trim()) return `Il manque l'adresse de la passerelle pour ${names[id]}.`;
        if (id !== 'local' && !f.modelId) return `Choisissez un modèle pour ${names[id]}.`;
        if (isSttCloudProvider(id)) {
            if (!f.apiKey && !(f.hasApiKey && !f.removeKey)) return `Il manque la clé API de ${names[id]}.`;
            const newly = !initial.providers[id]?.enabled;
            if ((newly || !!f.apiKey) && !f.acceptedCloud) return `Acceptez l'envoi de l'audio à ${names[id]}.`;
        }
        if (!f.calls && !f.voiceNotes) return `${names[id]} n'est permis ni pour les appels ni pour les vocaux.`;
    }
    return null;
}

/** « Tester la clé » : une vraie transcription d'une seconde de silence, faite par le serveur de Synco. */
export async function testSttKey(api: ApiPort, orgId: string, provider: SttProviderId, apiKey: string | undefined, model: string | undefined): Promise<KeyTestResult> {
    try {
        const key = apiKey?.trim();
        const res = await api.request('POST', `/api/orgs/${encodeURIComponent(orgId)}/ai/transcription/test-provider`, {
            provider, ...(key && { apiKey: key }), ...(model && { model }),
        });
        if (res.status >= 200 && res.status < 300) return { ok: true, code: 'ok' };
        if (res.status === 429) return { ok: false, code: 'rate_limited' };
        if (res.status === 504) return { ok: false, code: 'unreachable' };
        if (res.status === 400) return { ok: false, code: 'invalid_key' };
        return { ok: false, code: 'provider_error' };
    } catch {
        return { ok: false, code: 'unreachable' };
    }
}

export interface SttUsage {
    seconds: number;
    limit: number;
    resetsAt: string | null;
}

export async function fetchSttUsage(api: ApiPort, orgId: string): Promise<SttUsage | null> {
    try {
        const res = await api.request('GET', `/api/orgs/${encodeURIComponent(orgId)}/ai/transcription/usage`);
        if (res.status !== 200 || !res.body || typeof res.body !== 'object') return null;
        const b = res.body as Record<string, unknown>;
        return {
            seconds: typeof b.seconds === 'number' ? b.seconds : 0,
            limit: typeof b.limit === 'number' ? b.limit : 0,
            resetsAt: typeof b.resetsAt === 'string' ? b.resetsAt : null,
        };
    } catch {
        return null;
    }
}
