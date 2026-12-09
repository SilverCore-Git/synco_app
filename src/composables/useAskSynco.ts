import { aiEnabled, openedOrg } from '@/assets/var';
import { useAgentDock } from './useAgentDock';
import type { AgentContext } from '@/services/agentDock/context';

/** Org ouverte et Synco AI activé : injectable pour les tests. */
export interface AskSyncoEnv { orgId(): string | null; enabled(): boolean }

const appEnv: AskSyncoEnv = { orgId: () => openedOrg.value?.id ?? null, enabled: () => aiEnabled.value };

/**
 * Geste « Demander à Synco AI » depuis un module : ouvre le dock sur une nouvelle conversation avec l'élément en
 * contexte (le panneau propose aussi « Ajouter à une conversation existante »). Ne navigue jamais.
 */
export function askSynco(context: AgentContext, env: AskSyncoEnv = appEnv): boolean {
    const orgId = env.orgId();
    if (!orgId || !env.enabled()) return false;
    useAgentDock().openConversation({ orgId, context });
    return true;
}

/** « Demander à l'IA » de l'accueil (L23) : le dock s'ouvre sur une nouvelle conversation, la page ne change pas. */
export function askSyncoHome(env: AskSyncoEnv = appEnv): boolean {
    const orgId = env.orgId();
    if (!orgId || !env.enabled()) return false;
    useAgentDock().openConversation({ orgId });
    return true;
}

export const canAskSynco = (): boolean => aiEnabled.value && !!openedOrg.value;
