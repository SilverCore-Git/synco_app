/**
 * Kind `thread.add_members` (12 §4.2, L15z) : `add_thread_members`, exécuté par l'APPAREIL (la clé du salon est scellée
 * ici pour chaque membre, enveloppe FC4 selon PC109/PC110 : `agentThreadMembers.ts`). Sensible (RP) : jamais
 * « Toujours accepter ». Exporte `threadId`. Le runtime autonome l'exécute lui-même dans les cas de la spec.
 */
import type { ArgsSchema, JsonObject } from '@/assets/utils/aiActionPlan';
import { addAgentThreadMembers } from '../agentThreadMembers';
import { assertOrgOpen, ids, need, str } from '../messageKindShared';
import type { PlanClientTool, PlanKindExecutor } from './registry';

const schema: ArgsSchema = new Map([
    ['threadId', { type: 'string', required: true, id: true }],
    ['userIds', { type: 'ids', required: true, min: 1, max: 100 }],
]);

const toArgs = (a: JsonObject) => ({ threadId: need(str(a.threadId)), userIds: ids(a.userIds) ?? [] });

const clientTools: readonly PlanClientTool[] = [{
    name: 'add_thread_members', label: "Accès à un salon privé", icon: 'bi-person-plus',
    async run(args, { orgId }) {
        assertOrgOpen(orgId);
        return addAgentThreadMembers(orgId, toArgs(args as JsonObject));
    },
}];

const executor: PlanKindExecutor = {
    kind: 'thread.add_members',
    tool: 'add_thread_members',
    schema,
    exports: ['threadId'],
    label: a => {
        const n = ids(a.userIds)?.length ?? 0;
        return `Donner l’accès à un salon privé à ${n} ${n > 1 ? 'personnes' : 'personne'}`;
    },
    chip: n => `${n} ${n > 1 ? 'accès à des salons' : 'accès à un salon'}`,
    icon: 'bi-person-plus',
    title: "Accès à un salon privé",
    async execute(args, planHeader, orgId) {
        assertOrgOpen(orgId);
        return addAgentThreadMembers(orgId, toArgs(args), planHeader);
    },
    clientTools,
};
export default executor;
