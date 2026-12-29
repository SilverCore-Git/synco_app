/**
 * Moteurs de transcription distants (TRANSCRIPTION_PROVIDERS_FEATURE.md §3.2 à §3.4, §4.1).
 *
 * - `custom` : le serveur de l'org (API `/v1/audio/transcriptions` compatible OpenAI), appelé DIRECTEMENT par le
 *   navigateur ; l'API de Synco n'appelle jamais une adresse choisie par l'org.
 * - `gateway` : la passerelle de l'org, avec un ticket court de l'API (`POST /ai/gateway-ticket { purpose }`), jamais le
 *   jeton Keycloak.
 * - cloud : relais par l'API de Synco (`POST /ai/transcription/transcribe`), seule à connaître la clé de l'org.
 *
 * L'audio part en WAV PCM 16 bits mono 16 kHz (32 Ko par seconde, 1 Mo au plus pour une fenêtre de 30 s).
 */
import sfetch from '@/assets/utils/sfetch';
import { assertAllowedGateway } from '@/services/aiGatewayPolicy';
import type { EngineCapability, EngineLocation, SpeechEngine } from './speechEngine';
import { STT_PROVIDERS, type SttProviderId } from './sttProviders';

export const SAMPLE_RATE = 16000;

/** Mono 16 kHz en flottants → WAV PCM 16 bits. */
export function encodeWav(pcm: Float32Array, rate = SAMPLE_RATE): Uint8Array {
    const dataLen = pcm.length * 2;
    const buf = new Uint8Array(44 + dataLen);
    const dv = new DataView(buf.buffer);
    const put = (o: number, s: string) => { for (let i = 0; i < 4; i++) buf[o + i] = s.charCodeAt(i); };
    put(0, 'RIFF'); dv.setUint32(4, 36 + dataLen, true); put(8, 'WAVE');
    put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    put(36, 'data'); dv.setUint32(40, dataLen, true);
    for (let i = 0; i < pcm.length; i++) {
        const s = Math.max(-1, Math.min(1, pcm[i]!));
        dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buf;
}

/** Erreur d'un moteur distant : `code` est lu par `engineErrorMessage`. */
export class SttEngineError extends Error {
    readonly code: string;
    constructor(code: string) {
        super(code);
        this.code = code;
        this.name = 'SttEngineError';
    }
}

const REMOTE_TIMEOUT_MS = 45_000;

/** Lit `{ text }` d'une réponse compatible OpenAI ; tout autre contenu est une erreur. */
async function readText(res: Response): Promise<string> {
    if (res.status === 429) throw new SttEngineError('stt_quota');
    if (!res.ok) {
        const body = await res.json().catch(() => ({} as { error?: unknown }));
        const code = typeof body?.error === 'string' && /^[a-z_]{1,40}$/.test(body.error) ? body.error : null;
        if (code === 'stt_quota' || code === 'consent_required' || code === 'stt_not_allowed' || code === 'feature_not_allowed') {
            throw new SttEngineError(code === 'feature_not_allowed' ? 'stt_not_allowed' : code);
        }
        throw new SttEngineError(res.status >= 500 ? 'stt_unreachable' : 'stt_rejected');
    }
    const body = await res.json().catch(() => null) as { text?: unknown } | null;
    if (typeof body?.text !== 'string') throw new SttEngineError('stt_rejected');
    return body.text;
}

/** Base commune : pas de modèle à charger, « phrases seules » par défaut (§6, un brouillon retranscrit toute la fenêtre). */
abstract class RemoteEngine implements SpeechEngine {
    abstract readonly location: EngineLocation;
    readonly label: string;
    protected disposed = false;
    private chain: Promise<unknown> = Promise.resolve();
    protected readonly provider: SttProviderId;
    protected readonly model: string;
    private readonly drafts: boolean;

    protected constructor(provider: SttProviderId, model: string, drafts = false) {
        this.provider = provider;
        this.model = model;
        this.drafts = drafts;
        const where = STT_PROVIDERS[provider].location === 'cloud' ? 'cloud' : 'serveur de l\'organisation';
        this.label = `${model} (${STT_PROVIDERS[provider].name}, ${where})`;
    }

    async load(): Promise<void> { /* rien à télécharger */ }

    protected abstract send(wav: Uint8Array, lang: string, signal: AbortSignal): Promise<string>;

    /** Un envoi à la fois, dans l'ordre : les phrases arrivent au serveur comme elles ont été dites. */
    transcribe(audio: Float32Array, lang: string): Promise<string> {
        const run = this.chain.then(async () => {
            if (this.disposed) throw new SttEngineError('engine_disposed');
            const signal = AbortSignal.timeout(REMOTE_TIMEOUT_MS);
            try {
                return await this.send(encodeWav(audio), lang, signal);
            } catch (e) {
                if (e instanceof SttEngineError) throw e;
                throw new SttEngineError('stt_unreachable');
            }
        });
        this.chain = run.catch(() => undefined);
        return run;
    }

    async capability(): Promise<EngineCapability> {
        return { verdict: this.drafts ? 'drafts' : 'finals_only', rtf: 0, label: this.label };
    }

    dispose(): void { this.disposed = true; }
}

const formOf = (wav: Uint8Array, model: string, lang: string): FormData => {
    const form = new FormData();
    form.append('file', new Blob([wav as BlobPart], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', model);
    if (lang) form.append('language', lang);
    form.append('response_format', 'json');
    return form;
};

/** URL `/v1/audio/transcriptions` d'un serveur compatible OpenAI, que l'URL saisie finisse par `/v1` ou non. */
export function transcriptionsUrl(base: string): string {
    const b = base.replace(/\/+$/, '');
    return /\/v1$/.test(b) ? `${b}/audio/transcriptions` : `${b}/v1/audio/transcriptions`;
}

/** Serveur `custom` de l'org, appelé par le navigateur. */
export class CustomSttEngine extends RemoteEngine {
    readonly location = 'org' as const;
    private readonly endpointUrl: string;

    constructor(endpointUrl: string, model: string, drafts = false) {
        super('custom', model, drafts);
        this.endpointUrl = endpointUrl;
    }

    protected async send(wav: Uint8Array, lang: string, signal: AbortSignal): Promise<string> {
        const res = await fetch(transcriptionsUrl(this.endpointUrl), { method: 'POST', body: formOf(wav, this.model, lang), signal, credentials: 'omit' });
        return readText(res);
    }
}

/** Passerelle de l'org : ticket court de l'API, renouvelé avant son expiration. */
export class GatewaySttEngine extends RemoteEngine {
    readonly location = 'org' as const;
    private ticket: { value: string; base: string; expiresAt: number } | null = null;
    private readonly orgId: string;
    private readonly userId: string;

    constructor(orgId: string, userId: string, model: string, drafts = false) {
        super('gateway', model, drafts);
        this.orgId = orgId;
        this.userId = userId;
    }

    private async access(): Promise<{ value: string; base: string }> {
        if (this.ticket && this.ticket.expiresAt - Date.now() > 30_000) return this.ticket;
        const res = await sfetch(`/api/orgs/${encodeURIComponent(this.orgId)}/ai/gateway-ticket`, { method: 'POST', body: JSON.stringify({ purpose: 'transcription' }) });
        if (!res.ok) throw new SttEngineError(res.status === 409 ? 'stt_not_allowed' : 'stt_rejected');
        const { ticket, url, expiresAt } = await res.json() as { ticket: string; url: string; expiresAt: number };
        // Origine inconnue : accord de la personne avant d'y envoyer quoi que ce soit (audit FC5).
        const base = await assertAllowedGateway(url, this.userId, this.orgId);
        this.ticket = { value: ticket, base, expiresAt: typeof expiresAt === 'number' ? expiresAt : Date.now() + 60_000 };
        return this.ticket;
    }

    protected async send(wav: Uint8Array, lang: string, signal: AbortSignal): Promise<string> {
        const { value, base } = await this.access();
        const res = await fetch(transcriptionsUrl(base), {
            method: 'POST', body: formOf(wav, this.model, lang), signal, credentials: 'omit',
            headers: { Authorization: `Bearer ${value}` },
        });
        if (res.status === 401) this.ticket = null;
        return readText(res);
    }
}

/** Ce que l'API relie à la transcription : l'appel (accord vérifié) ou le vocal (droit de lecture vérifié). */
export type RelayScope =
    | { usage: 'calls'; threadId: string; transcriptId: string }
    | { usage: 'voiceNotes'; fileId: string };

/** Fournisseur cloud de l'org, par le relais de l'API (la clé reste sur le serveur). */
export class RelaySttEngine extends RemoteEngine {
    readonly location = 'cloud' as const;
    private readonly orgId: string;
    private readonly scope: RelayScope;

    constructor(orgId: string, provider: SttProviderId, model: string, scope: RelayScope) {
        super(provider, model, false);
        this.orgId = orgId;
        this.scope = scope;
    }

    protected async send(wav: Uint8Array, lang: string, signal: AbortSignal): Promise<string> {
        const q = new URLSearchParams({ usage: this.scope.usage, provider: this.provider, model: this.model });
        if (this.scope.usage === 'calls') { q.set('threadId', this.scope.threadId); q.set('transcriptId', this.scope.transcriptId); }
        else q.set('fileId', this.scope.fileId);
        if (/^[a-z]{2}$/.test(lang)) q.set('lang', lang);
        const res = await sfetch(`/api/orgs/${encodeURIComponent(this.orgId)}/ai/transcription/transcribe?${q}`, {
            method: 'POST', body: wav, signal, headers: { 'Content-Type': 'audio/wav' },
        });
        return readText(res);
    }
}
