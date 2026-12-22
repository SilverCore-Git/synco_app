/**
 * Applique les changements d'un parcours de la configuration guidée, avec les routes que les pages de paramètres
 * utilisent déjà. Un groupe en échec n'annule pas les autres : chaque ligne du récapitulatif reçoit son résultat.
 *
 * Ordre : organisation (nom, modules), rôles, configuration de Synco AI, règles de Synco AI, invitations.
 */
import sfetch from '@/assets/utils/sfetch';
import { openedOrg, organizations } from '@/assets/var';
import { AI_PROVIDERS, allowedPersonalKinds, type AiProviderId } from '@/services/aiProviders';
import { applyPolicyChange, PolicyApiError } from '@/services/aiFeaturePolicies';
import { webSearchPayload } from '@/services/orgWebSearch';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import type { SetupChange, SetupContext, SetupOp } from './setupModel';

export interface ApplyResult { key: string; ok: boolean; error?: string }
export interface ApplyOutcome { results: ApplyResult[]; inviteLink: string | null }

type Op<T extends SetupOp['type']> = Extract<SetupOp, { type: T }>;
const ofType = <T extends SetupOp['type']>(changes: SetupChange[], t: T) => changes.filter((c): c is SetupChange & { op: Op<T> } => c.op.type === t);

/** La réponse de PATCH /orgs/:id porte activeModules tel que le serveur l'a enregistré : on la reporte partout. */
function storeActiveModules(orgId: string, saved: unknown) {
    if (!saved || typeof saved !== 'object') return;
    type Modules = NonNullable<typeof openedOrg.value>['activeModules'];
    if (openedOrg.value?.id === orgId) openedOrg.value.activeModules = saved as Modules;
    const listed = organizations.value.find(o => o.id === orgId);
    if (listed) listed.activeModules = saved as Modules;
}

async function patchOrg(orgId: string, body: Record<string, unknown>): Promise<string | null> {
    try {
        const res = await sfetch(`/api/orgs/${orgId}`, { method: 'PATCH', body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) return data.error || 'L’enregistrement a été refusé.';
        storeActiveModules(orgId, data.activeModules);
        if (typeof body.name === 'string') {
            if (openedOrg.value?.id === orgId) openedOrg.value.name = body.name;
            const listed = organizations.value.find(o => o.id === orgId);
            if (listed) listed.name = body.name;
        }
        return null;
    } catch {
        return 'Erreur de connexion.';
    }
}

/** aiConfig complet, sur le modèle de Paramètres › Synco AI (AISettings.vue) : ce qui est envoyé fait foi. */
function aiConfigPayload(ctx: SetupContext, changes: SetupChange[]) {
    const enabling = new Map(ofType(changes, 'ai-provider').map(c => [c.op.id, c.op]));
    const effort = ofType(changes, 'ai-effort')[0]?.op.value ?? ctx.ai.reasoningEffort;
    const def = ofType(changes, 'ai-default')[0]?.op.id ?? ctx.ai.defaultProvider;
    const web = ofType(changes, 'ai-web')[0]?.op;
    const providers = Object.fromEntries(AI_PROVIDERS.map(meta => {
        const e = ctx.ai.providers[meta.id];
        const on = enabling.get(meta.id);
        const models = e?.models?.length ? [...e.models] : on && meta.defaultModel ? [meta.defaultModel] : [];
        return [meta.id, {
            enabled: !!e?.enabled || !!on,
            modelId: e?.modelId || (on ? meta.defaultModel ?? '' : ''),
            models,
            lightModelId: e?.lightModelId || '',
            strongModelId: e?.strongModelId || '',
            endpointUrl: e?.endpointUrl || '',
            gatewayUrl: e?.gatewayUrl || '',
            ...((e?.acceptedCloud || on?.acceptedCloud) && { acceptedCloud: true }),
            // Absent = clé inchangée.
            ...(on?.apiKey && { apiKey: on.apiKey }),
        }];
    })) as Record<AiProviderId, unknown>;
    return {
        defaultProvider: def, reasoningEffort: effort, providers,
        personalProviders: { allowedKinds: [...allowedPersonalKinds(ctx.ai)] },
        ...(web && { webSearch: webSearchPayload(web.provider, web.apiKey) }),
    };
}

export async function applyChanges(changes: SetupChange[], ctx: SetupContext): Promise<ApplyOutcome> {
    const orgId = ctx.org.id;
    const results: ApplyResult[] = [];
    const mark = (list: SetupChange[], error: string | null) => { for (const c of list) results.push({ key: c.key, ok: !error, ...(error && { error }) }); };
    let inviteLink: string | null = null;

    // Organisation : nom et modules (seuls les interrupteurs ; l'API garde les autres clés).
    const name = ofType(changes, 'name');
    const modules = ofType(changes, 'module');
    if (name.length || modules.length) {
        const body: Record<string, unknown> = {};
        if (name.length) body.name = name[0]!.op.value;
        if (modules.length) body.activeModules = Object.fromEntries(modules.map(c => [c.op.key, c.op.on]));
        mark([...name, ...modules], await patchOrg(orgId, body));
    }

    // Rôles : une requête par rôle.
    const byRole = new Map<string, Array<SetupChange & { op: Op<'role'> }>>();
    for (const c of ofType(changes, 'role')) byRole.set(c.op.roleId, [...(byRole.get(c.op.roleId) ?? []), c]);
    for (const [roleId, list] of byRole) {
        try {
            const permissions = Object.fromEntries(list.map(c => [c.op.permission, c.op.value]));
            const res = await sfetch(`/api/orgs/${orgId}/roles/${roleId}`, { method: 'PATCH', body: JSON.stringify({ permissions }) });
            const data = await res.json().catch(() => ({}));
            mark(list, res.ok ? null : (data.error || 'Le rôle n’a pas pu être modifié.'));
        } catch {
            mark(list, 'Erreur de connexion.');
        }
    }

    // Synco AI : une seule écriture d'aiConfig, activeModules en entier (anciennes API, voir AISettings.vue).
    const ai = changes.filter(c => c.op.type === 'ai-provider' || c.op.type === 'ai-default' || c.op.type === 'ai-effort' || c.op.type === 'ai-web');
    if (ai.length) {
        const activeModules = { ...((openedOrg.value?.id === orgId ? openedOrg.value.activeModules : ctx.org.activeModules) || {}), aiConfig: aiConfigPayload(ctx, ai) };
        mark(ai, await patchOrg(orgId, { activeModules }));
    }

    // Règles de Synco AI.
    for (const c of ofType(changes, 'policy')) {
        try {
            await applyPolicyChange(runtimeDeps().api, orgId, c.op.feature, { currentMode: c.op.from, nextMode: c.op.to, added: [], removed: [] });
            mark([c], null);
        } catch (e) {
            mark([c], e instanceof PolicyApiError && e.code === 'forbidden' ? 'Vous n’avez pas le droit de modifier cette règle.' : 'La règle n’a pas pu être modifiée.');
        }
    }

    // Invitations.
    for (const c of ofType(changes, 'invite-link')) {
        try {
            const res = await sfetch('/api/orgs/users/inviteLink/create', {
                method: 'POST',
                body: JSON.stringify({ organizationId: orgId, maxUses: c.op.uses > 0 ? c.op.uses : null, expiresInHours: c.op.hours }),
            });
            const invite = await res.json().catch(() => ({}));
            if (res.ok && invite.code) inviteLink = `${window.location.origin}/invite/${invite.code}`;
            mark([c], res.ok && invite.code ? null : (invite.error || 'Le lien n’a pas pu être créé.'));
        } catch {
            mark([c], 'Erreur de connexion.');
        }
    }
    for (const c of ofType(changes, 'invite-emails')) {
        let failed = 0;
        for (const email of c.op.emails) {
            try {
                const res = await sfetch('/api/orgs/users/inviteLink/email', { method: 'POST', body: JSON.stringify({ organizationId: orgId, email }) });
                if (!res.ok) failed++;
            } catch { failed++; }
        }
        mark([c], failed ? `${failed} invitation${failed > 1 ? 's' : ''} sur ${c.op.emails.length} n’${failed > 1 ? 'ont' : 'a'} pas pu partir.` : null);
    }

    return { results, inviteLink };
}
