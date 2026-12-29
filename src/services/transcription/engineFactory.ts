/**
 * Choix et création du moteur de transcription d'une personne (TRANSCRIPTION_PROVIDERS_FEATURE.md §4).
 *
 * Config de l'org (`aiConfig.transcription`) + choix du membre (`stt_provider_<org>`, `stt_model_<org>`) + politique
 * `cloud_transcription` → un `SttTarget`, puis le moteur qui lui correspond.
 */
import { computed, type ComputedRef, type Ref } from 'vue';
import useSettingsItem from '@/composables/useSettingsItem';
import { openedOrg, organizations } from '@/assets/var';
import { fetchMyFeatures } from '@/services/aiFeaturePolicies';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { TranscriptionEngine } from '@/services/callTranscript/transcriptionEngine';
import type { EngineHooks, SpeechEngine } from './speechEngine';
import { CustomSttEngine, GatewaySttEngine, RelaySttEngine, type RelayScope } from './remoteEngines';
import {
    allowedLocalModels, isSttProviderId, localChoiceOf, parseSttModelPrefs, readSttConfig, resolveSttTarget,
    type SttConfig, type SttProviderId, type SttTarget, type SttUsage, type SttUserPrefs,
} from './sttProviders';

/** Config de transcription de l'org (celle ouverte, sinon celle de la liste des orgs). */
export function sttConfigOf(orgId: string): SttConfig {
    const org = openedOrg.value?.id === orgId ? openedOrg.value : organizations.value.find(o => o.id === orgId);
    return readSttConfig(org?.activeModules?.aiConfig);
}

/** Choix du membre pour cette org, synchronisés sur son compte (comme `ai_provider_<org>`). */
export function useSttPrefs(orgId: string): {
    provider: Ref<unknown>;
    models: Ref<unknown>;
    prefs: ComputedRef<SttUserPrefs>;
    setProvider: (id: SttProviderId) => void;
    setModel: (id: SttProviderId, model: string) => void;
} {
    const provider = useSettingsItem(`stt_provider_${orgId}`, undefined).Item;
    const models = useSettingsItem(`stt_model_${orgId}`, undefined).Item;
    const prefs = computed<SttUserPrefs>(() => ({
        provider: isSttProviderId(provider.value) ? provider.value : undefined,
        models: parseSttModelPrefs(models.value),
    }));
    return {
        provider, models, prefs,
        setProvider: (id) => { provider.value = id; },
        // Réglage du compte : chaîne JSON (les objets n'y sont pas acceptés).
        setModel: (id, model) => { models.value = JSON.stringify({ ...prefs.value.models, [id]: model }); },
    };
}

const CLOUD_POLICY_TTL_MS = 60_000;
const cloudPolicy = new Map<string, { at: number; allowed: Promise<boolean> }>();

/** La politique `cloud_transcription` autorise-t-elle cette personne ? (relue au plus une fois par minute) */
export function cloudTranscriptionAllowed(orgId: string, force = false): Promise<boolean> {
    const hit = cloudPolicy.get(orgId);
    if (hit && !force && Date.now() - hit.at < CLOUD_POLICY_TTL_MS) return hit.allowed;
    const allowed = fetchMyFeatures(runtimeDeps().api, orgId)
        .then(f => !!f.find(x => x.feature === 'cloud_transcription')?.allowed)
        .catch(() => false);
    cloudPolicy.set(orgId, { at: Date.now(), allowed });
    return allowed;
}

/** Moteur effectif de cette personne pour cet usage ; `null` si l'org n'en permet aucun. */
export async function resolveSttTargetFor(orgId: string, usage: SttUsage, prefs: SttUserPrefs): Promise<SttTarget | null> {
    const cfg = sttConfigOf(orgId);
    const needsCloud = Object.values(cfg.providers).some(e => e?.enabled && e.uses[usage]);
    const cloudAllowed = needsCloud ? await cloudTranscriptionAllowed(orgId) : false;
    return resolveSttTarget(cfg, prefs, usage, cloudAllowed);
}

export interface EngineRequest {
    orgId: string;
    userId: string;
    target: SttTarget;
    /** Rattachement côté API pour le relais cloud (appel : accord vérifié ; vocal : droit de lecture vérifié). */
    scope: RelayScope;
    hooks?: EngineHooks;
}

/** Crée le moteur du `target`. Un moteur local n'est pas chargé ici (le modèle se télécharge à son premier `load`). */
export function createSpeechEngine(req: EngineRequest): SpeechEngine {
    const { target } = req;
    switch (target.provider) {
        case 'local':
            return new TranscriptionEngine(req.hooks, {
                model: localChoiceOf(target.model),
                allowed: allowedLocalModels(sttConfigOf(req.orgId)),
            });
        case 'custom':
            return new CustomSttEngine(target.entry.endpointUrl ?? '', target.model);
        case 'gateway':
            return new GatewaySttEngine(req.orgId, req.userId, target.model);
        default:
            return new RelaySttEngine(req.orgId, target.provider, target.model, req.scope);
    }
}
