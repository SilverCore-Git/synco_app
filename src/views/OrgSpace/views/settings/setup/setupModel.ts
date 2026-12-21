/**
 * Configuration guidée (Paramètres › Configuration) : les parcours, leurs questions et ce que chaque réponse règle.
 *
 * Tout ici est pur : le contexte (organisation, rôles, règles de Synco AI, droits de l'administrateur) entre, des
 * changements sortent. Les réponses partent des réglages actuels (`current`), donc refaire un parcours ne change que
 * ce que l'on change ; un changement sans effet (déjà à la bonne valeur) n'est pas produit.
 *
 * Rôles : les questions règlent les rôles système Membre et Administrateur. « Non autorisé » s'écrit INHERIT et jamais
 * DENY : un refus l'emporte sur tous les rôles d'un membre (resolvePermission.ts côté API), un rôle personnalisé ne
 * pourrait plus accorder le droit. L'API ne laisse modifier que les rôles strictement sous le sien (sauf propriétaire)
 * et refuse d'accorder une permission que l'on n'a pas : ces cas sont verrouillés ou écartés ici.
 */
import type { Permission, PermissionValue, RoleData } from '@/config/permissions.config';
import type { Org } from '@/types/types';
import { AI_PROVIDERS, type AiProviderId, type NormalizedAiConfig, type ReasoningEffort } from '@/services/aiProviders';
import type { PolicyFeature, PolicyMode, PolicySummary } from '@/services/aiFeaturePolicies';
import type { OrgWebSearchConfig, OrgWebSearchProvider } from '@/services/orgWebSearch';

export type ParcoursId = 'general' | 'todo' | 'files' | 'ai';
export type ModuleKey = 'todo' | 'files' | 'agenda' | 'ai' | 'whiteboard';

export interface SetupContext {
    org: Pick<Org, 'id' | 'name' | 'features' | 'activeModules'>;
    roles: RoleData[];
    isOwner: boolean;
    /** Rang de l'administrateur (roleRank.ts) ; le propriétaire passe à part. */
    myRank: number;
    can: (p: Permission) => boolean;
    ai: NormalizedAiConfig;
    web: OrgWebSearchConfig | null;
    policies: PolicySummary[];
}

// ---------- Changements ----------

/** Ce qu'un changement fait réellement ; appliqué par setupApply.ts. */
export type SetupOp =
    | { type: 'role'; roleId: string; permission: Permission; value: PermissionValue }
    | { type: 'name'; value: string }
    | { type: 'module'; key: ModuleKey; on: boolean }
    | { type: 'invite-link'; hours: number; uses: number }
    | { type: 'invite-emails'; emails: string[] }
    | { type: 'ai-provider'; id: AiProviderId; apiKey: string; acceptedCloud: boolean }
    | { type: 'ai-default'; id: AiProviderId }
    | { type: 'ai-effort'; value: ReasoningEffort }
    | { type: 'ai-web'; provider: OrgWebSearchProvider; apiKey: string }
    | { type: 'policy'; feature: PolicyFeature; from: PolicyMode; to: PolicyMode };

export interface SetupChange {
    /** Unique dans un parcours (dédoublonnage). */
    key: string;
    /** Page des paramètres où le réglage vit (groupe du récapitulatif, lien). */
    page: SetupPage;
    label: string;
    /** « Rôle Membre », « Organisation »… */
    target: string;
    from: string;
    to: string;
    op: SetupOp;
}

export type SetupPage = 'roles' | 'profile' | 'modules' | 'invitations' | 'ai-providers' | 'ai-web' | 'ai-member-keys' | 'ai-security' | 'storage';
export const SETUP_PAGES: Record<SetupPage, { name: string; route: string }> = {
    profile: { name: 'Profil', route: 'OrgSettingsProfile' },
    modules: { name: 'Modules', route: 'OrgSettingsModules' },
    invitations: { name: 'Invitations', route: 'OrgSettingsInvitations' },
    roles: { name: 'Rôles et permissions', route: 'OrgSettingsRoles' },
    storage: { name: 'Stockage', route: 'OrgSettingsStorage' },
    'ai-providers': { name: 'Synco AI › Fournisseurs', route: 'OrgSettingsAIProviders' },
    'ai-web': { name: 'Synco AI › Recherche web', route: 'OrgSettingsAIWebSearch' },
    'ai-member-keys': { name: 'Synco AI › Fournisseurs privés', route: 'OrgSettingsAIMemberKeys' },
    'ai-security': { name: 'Synco AI › Sécurité', route: 'OrgSettingsAISecurity' },
};

// ---------- Questions ----------

export interface SetupOption { value: string; label: string; desc: string; recommended?: boolean }

interface QuestionBase {
    id: string;
    title: string;
    help: string;
    /** Ce que la question règle, en une ligne (sous les réponses). */
    sets: string;
    /** Raison du verrou (droit manquant), ou null. */
    lock: (ctx: SetupContext) => string | null;
}
export interface ChoiceQuestion extends QuestionBase {
    kind: 'choice';
    options: (ctx: SetupContext) => SetupOption[];
    current: (ctx: SetupContext) => string | null;
    changes: (answer: string, ctx: SetupContext) => SetupChange[];
}
export interface NameQuestion extends QuestionBase { kind: 'name' }
export interface ModulesQuestion extends QuestionBase { kind: 'modules' }
export interface InviteQuestion extends QuestionBase { kind: 'invite' }
export interface AiWhereQuestion extends QuestionBase { kind: 'ai-where' }
export interface WebQuestion extends QuestionBase { kind: 'web' }
export type SetupQuestion = ChoiceQuestion | NameQuestion | ModulesQuestion | InviteQuestion | AiWhereQuestion | WebQuestion;

export interface InviteAnswer { mode: 'later' | 'link' | 'emails'; hours: number; uses: number; emails: string }
export interface AiWhereAnswer {
    /** Fournisseurs voulus (local et cloud) ; les autres déjà activés restent activés. */
    providers: AiProviderId[];
    keys: Partial<Record<AiProviderId, string>>;
    consent: Partial<Record<AiProviderId, boolean>>;
}
export interface WebAnswer { mode: string; provider: OrgWebSearchProvider | null; apiKey: string }

export type SetupAnswer = string | string[] | InviteAnswer | AiWhereAnswer | WebAnswer;

// ---------- Rôles ----------

export const valueOf = (role: RoleData | undefined, p: Permission): PermissionValue =>
    (role?.permissions.find(x => x.permission === p)?.value as PermissionValue | undefined) ?? 'INHERIT';
const allowed = (role: RoleData | undefined, p: Permission) => valueOf(role, p) === 'ALLOW';
const systemRole = (ctx: SetupContext, name: 'MEMBER' | 'ADMIN') => ctx.roles.find(r => r.name === name);
/** Modifiable par l'administrateur : propriétaire, ou rôle strictement sous son rang. */
export const editableRole = (ctx: SetupContext, role: RoleData | undefined) => !!role && (ctx.isOwner || role.position < ctx.myRank);

const VALUE_WORD: Record<PermissionValue, string> = { ALLOW: 'Autorisé', DENY: 'Refusé', INHERIT: 'Non accordé' };

type Audience = 'all' | 'admins' | 'none';
const AUDIENCE_LABEL: Record<Audience, string> = { all: 'Tout le monde', admins: 'Seulement les administrateurs', none: 'Personne' };

/** Question « qui peut… » sur une ou plusieurs permissions, réglée sur les rôles Membre et Administrateur. */
function rolePermQuestion(def: {
    id: string; title: string; help: string; permissions: Permission[]; page?: SetupPage;
    options: Array<{ value: Audience; desc: string; recommended?: boolean; label?: string }>;
}): ChoiceQuestion {
    const label = (p: Permission) => PERMISSION_LABELS[p] ?? p;
    return {
        id: def.id, kind: 'choice', title: def.title, help: def.help,
        sets: `Rôles Membre et Administrateur › ${def.permissions.map(label).join(', ')}`,
        lock: ctx => (ctx.can('ORG_ROLES') || ctx.isOwner ? null : 'Demande la permission « Rôles et permissions »'),
        options: () => def.options.map(o => ({ value: o.value, label: o.label ?? AUDIENCE_LABEL[o.value], desc: o.desc, recommended: o.recommended })),
        current: (ctx) => {
            const m = systemRole(ctx, 'MEMBER'), a = systemRole(ctx, 'ADMIN');
            const per = def.permissions.map((p): Audience | null => {
                const mm = allowed(m, p), aa = allowed(a, p);
                if (mm && aa) return 'all';
                if (!mm && aa) return 'admins';
                if (!mm && !aa) return 'none';
                return null;
            });
            return per.every(x => x && x === per[0]) ? per[0]! : null;
        },
        changes: (answer, ctx) => {
            const want: Record<'MEMBER' | 'ADMIN', boolean> = {
                MEMBER: answer === 'all',
                ADMIN: answer === 'all' || answer === 'admins',
            };
            const out: SetupChange[] = [];
            for (const name of ['MEMBER', 'ADMIN'] as const) {
                const role = systemRole(ctx, name);
                if (!role || !editableRole(ctx, role)) continue;
                for (const p of def.permissions) {
                    const from = valueOf(role, p);
                    const isAllowed = from === 'ALLOW';
                    if (isAllowed === want[name]) continue;
                    // Accorder une permission que l'on n'a pas : l'API refuserait. Retirer reste possible.
                    if (want[name] && !ctx.isOwner && !ctx.can(p)) continue;
                    const to: PermissionValue = want[name] ? 'ALLOW' : 'INHERIT';
                    out.push({
                        key: `role:${role.id}:${p}`, page: def.page ?? 'roles', label: label(p),
                        target: `Rôle ${name === 'MEMBER' ? 'Membre' : 'Administrateur'}`,
                        from: VALUE_WORD[from], to: VALUE_WORD[to], op: { type: 'role', roleId: role.id, permission: p, value: to },
                    });
                }
            }
            return out;
        },
    };
}

/** Libellés courts (ceux de permissions.config, au singulier de l'action). */
const PERMISSION_LABELS: Partial<Record<Permission, string>> = {
    SPACE_CREATE: 'Créer des espaces',
    THREAD_CREATE: 'Créer des salons', THREAD_CREATE_PRIVATE: 'Créer des salons privés',
    MESSAGE_DELETE: 'Supprimer les messages des autres', MESSAGE_PIN: 'Épingler des messages',
    VOICE_MUTE_OTHERS: 'Couper le micro des autres', VOICE_DISCONNECT: 'Déconnecter d’un salon vocal',
    ORG_STATS: 'Statistiques de l’organisation', STATS_MEMBERS: 'Statistiques par membre',
    TASK_CREATE: 'Créer des tâches', TASK_UPDATE_ALL: 'Modifier toutes les tâches', TASK_SUBTASK_ALL: 'Sous-tâches sur toutes les tâches',
    TASK_STATUS_ALL: 'Statut de toutes les tâches', TASK_DELETE_ALL: 'Supprimer toutes les tâches',
    UPLOAD: 'Déposer des fichiers', FILE_ORGANIZE: 'Ranger les fichiers des autres', FILE_DELETE: 'Supprimer les fichiers des autres',
    ORG_STORAGE: 'Stockage et tous les fichiers',
};

// ---------- Règles de Synco AI ----------

const POLICY_WORD: Record<PolicyMode, string> = { all: 'Tout le monde', none: 'Personne', list: 'Personne sauf…' };
const policyOf = (ctx: SetupContext, f: PolicyFeature): PolicySummary | undefined => ctx.policies.find(p => p.feature === f);
const aiLock = (ctx: SetupContext) => (ctx.can('ORG_AI') || ctx.isOwner ? null : 'Demande la permission « Synco IA »');

export function policyChange(ctx: SetupContext, feature: PolicyFeature, to: PolicyMode, label: string, page: SetupPage): SetupChange[] {
    const p = policyOf(ctx, feature);
    if (!p || p.mode === to) return [];
    return [{ key: `policy:${feature}`, page, label, target: 'Synco AI', from: POLICY_WORD[p.mode], to: POLICY_WORD[to], op: { type: 'policy', feature, from: p.mode, to } }];
}

/** Question « qui peut » sur une règle de Synco AI ; une liste en place se garde telle quelle (« Garder la liste »). */
function policyQuestion(def: {
    id: string; title: string; help: string; feature: PolicyFeature; label: string; page: SetupPage;
    options: Array<{ value: 'all' | 'none'; desc: string; recommended?: boolean }>;
}): ChoiceQuestion {
    return {
        id: def.id, kind: 'choice', title: def.title, help: def.help, sets: `${SETUP_PAGES[def.page].name} › ${def.label}`,
        lock: aiLock,
        options: (ctx) => {
            const opts: SetupOption[] = def.options.map(o => ({ value: o.value, label: POLICY_WORD[o.value], desc: o.desc, recommended: o.recommended }));
            const p = policyOf(ctx, def.feature);
            if (p?.mode === 'list') opts.push({ value: 'list', label: 'Garder la liste actuelle', desc: `${p.memberCount.toLocaleString('fr-FR')} personne${p.memberCount > 1 ? 's' : ''} ; elle se règle sur sa page.` });
            return opts;
        },
        current: ctx => policyOf(ctx, def.feature)?.mode ?? null,
        changes: (answer, ctx) => (answer === 'list' ? [] : policyChange(ctx, def.feature, answer as PolicyMode, def.label, def.page)),
    };
}

// ---------- Parcours ----------

export const MODULE_KEYS: readonly ModuleKey[] = ['todo', 'files', 'agenda', 'ai', 'whiteboard'];
export const MODULE_NAMES: Record<ModuleKey, string> = { todo: 'Tâches', files: 'Fichiers', agenda: 'Agenda', ai: 'Synco AI', whiteboard: 'Tableau blanc' };

/** Module actif, avec les mêmes règles que var.ts (Fichiers actif par défaut, Synco AI seulement si `true`). */
export function moduleOn(org: SetupContext['org'], key: ModuleKey): boolean {
    if (!org.features?.includes(key)) return false;
    const v = (org.activeModules as Record<string, unknown> | undefined)?.[key];
    if (key === 'files') return v !== false;
    if (key === 'ai') return v === true;
    return !!v;
}

const generalLock = (perm: Permission, label: string) => (ctx: SetupContext) => (ctx.isOwner || ctx.can(perm) ? null : `Demande la permission « ${label} »`);

const GENERAL: SetupQuestion[] = [
    { id: 'g-name', kind: 'name', title: 'Comment s’appelle l’organisation ?', help: 'Le nom que chacun voit dans la liste des organisations et dans les invitations.', sets: 'Profil › Nom de l’organisation', lock: generalLock('ORG_GENERAL', 'Paramètres généraux') },
    { id: 'g-modules', kind: 'modules', title: 'De quoi votre équipe a-t-elle besoin ?', help: 'Un module coché s’active pour tous les membres ; décoché, il disparaît et garde ses données.', sets: 'Modules › modules activés', lock: generalLock('ORG_GENERAL', 'Paramètres généraux') },
    { id: 'g-invite', kind: 'invite', title: 'Comment vos membres vont-ils arriver ?', help: 'Rien n’est envoyé avant le récapitulatif.', sets: 'Invitations › lien ou e-mails', lock: generalLock('ORG_MEMBERS', 'Gérer les membres') },
    rolePermQuestion({ id: 'g-spaces', title: 'Qui peut créer des espaces ?', help: 'Un espace regroupe une équipe ou un projet, avec ses salons et ses fichiers.', permissions: ['SPACE_CREATE'], options: [
        { value: 'admins', desc: 'Les espaces restent peu nombreux et rangés.', recommended: true },
        { value: 'all', desc: 'Chacun ouvre un espace quand il en a besoin.' },
    ] }),
    rolePermQuestion({ id: 'g-threads', title: 'Qui peut créer des salons, publics ou privés ?', help: 'Dans les espaces où la personne se trouve.', permissions: ['THREAD_CREATE', 'THREAD_CREATE_PRIVATE'], options: [
        { value: 'all', desc: 'Chacun ouvre un salon pour un sujet.', recommended: true },
        { value: 'admins', desc: 'Les salons sont créés par les administrateurs.' },
    ] }),
    rolePermQuestion({ id: 'g-moderation', title: 'Qui modère les messages ?', help: 'Supprimer les messages des autres et épingler. Chacun peut toujours supprimer les siens.', permissions: ['MESSAGE_DELETE', 'MESSAGE_PIN'], options: [
        { value: 'admins', desc: 'Les administrateurs modèrent.', recommended: true },
        { value: 'all', desc: 'Tout le monde peut supprimer et épingler.' },
    ] }),
    rolePermQuestion({ id: 'g-voice', title: 'Dans les salons vocaux, qui peut couper le micro des autres ou les déconnecter ?', help: 'Utile pendant une réunion qui déraille.', permissions: ['VOICE_MUTE_OTHERS', 'VOICE_DISCONNECT'], options: [
        { value: 'admins', desc: 'Les administrateurs seulement.', recommended: true },
        { value: 'all', desc: 'Tout le monde.' },
    ] }),
    rolePermQuestion({ id: 'g-stats', title: 'Qui voit les statistiques de toute l’organisation ?', help: 'Messages, tâches, fichiers et Synco AI, espace par espace.', permissions: ['ORG_STATS'], options: [
        { value: 'admins', desc: 'Les administrateurs et le propriétaire.', recommended: true },
        { value: 'none', label: 'Seulement le propriétaire', desc: 'Les administrateurs ne les voient pas.' },
    ] }),
];

const TODO: SetupQuestion[] = [
    rolePermQuestion({ id: 't-create', title: 'Qui peut créer des tâches ?', help: 'Chacun peut toujours modifier les siennes.', permissions: ['TASK_CREATE'], options: [
        { value: 'all', desc: 'Chacun note ce qu’il a à faire.', recommended: true },
        { value: 'admins', desc: 'Les tâches sont distribuées par les administrateurs.' },
    ] }),
    rolePermQuestion({ id: 't-update', title: 'Une tâche créée par quelqu’un d’autre : qui peut la modifier ?', help: 'Titre, assignés, échéance, sous-tâches.', permissions: ['TASK_UPDATE_ALL', 'TASK_SUBTASK_ALL'], options: [
        { value: 'admins', desc: 'Chacun garde la main sur ses tâches.', recommended: true },
        { value: 'all', desc: 'Tout le monde corrige toutes les tâches.' },
    ] }),
    rolePermQuestion({ id: 't-status', title: 'Qui peut changer le statut de n’importe quelle tâche ?', help: 'La passer en cours, la marquer terminée.', permissions: ['TASK_STATUS_ALL'], options: [
        { value: 'all', desc: 'Celui qui la termine la coche.', recommended: true },
        { value: 'admins', desc: 'Seulement l’auteur et les administrateurs.' },
    ] }),
    rolePermQuestion({ id: 't-delete', title: 'Qui peut supprimer les tâches des autres ?', help: 'Chacun peut toujours supprimer les siennes.', permissions: ['TASK_DELETE_ALL'], options: [
        { value: 'admins', desc: 'Les administrateurs font le ménage.', recommended: true },
        { value: 'all', desc: 'Tout le monde.' },
        { value: 'none', desc: 'Même les administrateurs ne suppriment que les leurs.' },
    ] }),
    rolePermQuestion({ id: 't-stats', title: 'Dans les statistiques, qui voit le détail par personne ?', help: 'Sans ce droit, chacun ne voit que ses propres chiffres.', permissions: ['STATS_MEMBERS'], options: [
        { value: 'admins', desc: 'Les administrateurs voient le détail.', recommended: true },
        { value: 'all', desc: 'Tout le monde voit les chiffres de chacun.' },
        { value: 'none', desc: 'Chacun ne voit que les siens, administrateurs compris.' },
    ] }),
];

const FILES: SetupQuestion[] = [
    rolePermQuestion({ id: 'f-upload', title: 'Qui peut déposer des fichiers ?', help: 'Envoyer des fichiers et créer des dossiers dans les espaces.', permissions: ['UPLOAD'], options: [
        { value: 'all', desc: 'Chacun partage ses documents.', recommended: true },
        { value: 'admins', desc: 'Les fichiers sont déposés par les administrateurs.' },
    ] }),
    rolePermQuestion({ id: 'f-organize', title: 'Qui peut ranger les fichiers des autres ?', help: 'Renommer et déplacer dossiers et fichiers.', permissions: ['FILE_ORGANIZE'], options: [
        { value: 'admins', desc: 'Le rangement reste stable.', recommended: true },
        { value: 'all', desc: 'Tout le monde range.' },
    ] }),
    rolePermQuestion({ id: 'f-delete', title: 'Qui peut supprimer les fichiers des autres ?', help: 'Chacun peut toujours supprimer les siens. Un fichier supprimé l’est pour tout le monde.', permissions: ['FILE_DELETE'], options: [
        { value: 'admins', desc: 'Les membres ne suppriment que leurs propres fichiers.', recommended: true },
        { value: 'all', desc: 'Chacun peut faire le ménage dans les espaces où il est.' },
        { value: 'none', desc: 'Même les administrateurs ne suppriment que leurs fichiers.' },
    ] }),
    rolePermQuestion({ id: 'f-storage', title: 'Qui suit le stockage et voit tous les fichiers ?', help: 'La page Stockage : la place prise, et tous les fichiers de l’organisation.', permissions: ['ORG_STORAGE'], page: 'storage', options: [
        { value: 'admins', desc: 'Les administrateurs et le propriétaire.', recommended: true },
        { value: 'none', label: 'Seulement le propriétaire', desc: 'Les administrateurs ne la voient pas.' },
    ] }),
];

const EFFORT_WORD: Record<ReasoningEffort, string> = { low: 'Légère', medium: 'Moyenne', high: 'Poussée' };

const AI: SetupQuestion[] = [
    { id: 'a-where', kind: 'ai-where', title: 'Où l’IA doit-elle tourner ?', help: 'Vous pouvez en garder plusieurs ; chaque membre choisit ensuite. Votre propre serveur se branche depuis la page Fournisseurs.', sets: 'Synco AI › Fournisseurs', lock: aiLock },
    {
        id: 'a-effort', kind: 'choice', title: 'Quelle réflexion par défaut ?', help: 'Chaque membre peut la changer pour lui dans l’assistant.', sets: 'Synco AI › Fournisseurs › Réflexion', lock: aiLock,
        options: () => [
            { value: 'low', label: 'Légère', desc: 'Réponses rapides, moins de jetons.' },
            { value: 'medium', label: 'Moyenne', desc: 'Un équilibre entre rapidité et pertinence.', recommended: true },
            { value: 'high', label: 'Poussée', desc: 'Plus réfléchie, plus lente et plus coûteuse.' },
        ],
        current: ctx => ctx.ai.reasoningEffort,
        changes: (answer, ctx) => (answer === ctx.ai.reasoningEffort ? [] : [{
            key: 'ai:effort', page: 'ai-providers', label: 'Réflexion par défaut', target: 'Synco AI',
            from: EFFORT_WORD[ctx.ai.reasoningEffort], to: EFFORT_WORD[answer as ReasoningEffort], op: { type: 'ai-effort', value: answer as ReasoningEffort },
        }]),
    },
    { id: 'a-web', kind: 'web', title: 'L’agent peut-il chercher sur internet ?', help: 'Les recherches sortent de Synco vers un service de recherche, avec la clé de l’organisation.', sets: 'Synco AI › Recherche web', lock: aiLock },
    policyQuestion({ id: 'a-private', title: 'Les membres peuvent-ils brancher leur propre IA ?', help: 'Leur clé ou leur serveur ; leurs conversations partent alors chez ce fournisseur.', feature: 'personal_ai_providers', label: 'Fournisseurs IA privés', page: 'ai-member-keys', options: [
        { value: 'none', desc: 'Seuls les fournisseurs de l’organisation.', recommended: true },
        { value: 'all', desc: 'Chacun peut ajouter les siens ; vous pourrez les bloquer.' },
    ] }),
    {
        id: 'a-autonomy', kind: 'choice', title: 'Jusqu’où l’agent agit-il seul ?', help: 'Une action (créer une tâche, un salon…) se valide par la personne, sauf réglage contraire.', sets: 'Synco AI › Sécurité › « Toujours accepter », Mode autonome', lock: aiLock,
        options: () => [
            { value: 'prudent', label: 'Prudent', desc: 'Chaque action se valide.' },
            { value: 'balanced', label: 'Équilibré', desc: '« Toujours accepter » permis pour une action déjà validée ; pas de mode autonome.', recommended: true },
            { value: 'free', label: 'Libre', desc: 'Les deux ouverts, pour qui les active.' },
        ],
        current: (ctx) => {
            const tool = policyOf(ctx, 'tool_auto_accept')?.mode, auto = policyOf(ctx, 'autonomous_mode')?.mode;
            if (tool === 'none' && auto === 'none') return 'prudent';
            if (tool === 'all' && auto === 'none') return 'balanced';
            if (tool === 'all' && auto === 'all') return 'free';
            return null;
        },
        changes: (answer, ctx) => {
            const [tool, auto]: [PolicyMode, PolicyMode] = answer === 'prudent' ? ['none', 'none'] : answer === 'free' ? ['all', 'all'] : ['all', 'none'];
            return [
                ...policyChange(ctx, 'tool_auto_accept', tool, '« Toujours accepter » une action', 'ai-security'),
                ...policyChange(ctx, 'autonomous_mode', auto, 'Mode autonome', 'ai-security'),
            ];
        },
    },
    policyQuestion({ id: 'a-memory', title: 'L’agent garde-t-il des souvenirs d’une conversation à l’autre ?', help: 'Des souvenirs chiffrés, propres à chaque personne.', feature: 'agent_memory', label: 'Mémoire de l’agent', page: 'ai-security', options: [
        { value: 'none', desc: 'Chaque conversation repart de zéro.', recommended: true },
        { value: 'all', desc: 'Chacun peut l’activer pour lui.' },
    ] }),
    policyQuestion({ id: 'a-transcription', title: 'Les appels peuvent-ils être transcrits ?', help: 'Sur l’appareil de chacun, chiffrée, avec l’accord de chaque participant.', feature: 'call_transcription', label: 'Transcription des appels', page: 'ai-security', options: [
        { value: 'all', desc: 'Chacun peut transcrire sa voix dans un appel.', recommended: true },
        { value: 'none', desc: 'Aucune transcription.' },
    ] }),
];

export interface ParcoursDef {
    id: ParcoursId;
    name: string;
    icon: string;
    summary: string;
    /** Module dont le parcours dépend (absent : Général). */
    module?: ModuleKey;
    questions: SetupQuestion[];
}

export const PARCOURS: ParcoursDef[] = [
    { id: 'general', name: 'Général', icon: 'bi-building', summary: 'Nom, modules, invitations, espaces, salons, modération', questions: GENERAL },
    { id: 'todo', name: 'Tâches', icon: 'bi-list-check', summary: 'Qui crée, modifie, termine et supprime les tâches', module: 'todo', questions: TODO },
    { id: 'files', name: 'Fichiers', icon: 'bi-file-earmark', summary: 'Dépôt, rangement, suppression, suivi du stockage', module: 'files', questions: FILES },
    { id: 'ai', name: 'Synco AI', icon: 'bi-robot', summary: 'Où tourne l’IA, recherche web, règles de l’agent', module: 'ai', questions: AI },
];

/** Modules sans parcours : rien à régler aujourd'hui au niveau de l'organisation. */
export const NO_PARCOURS: Array<{ module: ModuleKey; icon: string }> = [
    { module: 'agenda', icon: 'bi-calendar3' },
    { module: 'whiteboard', icon: 'bi-easel' },
];

export const parcoursOf = (id: unknown): ParcoursDef | null => PARCOURS.find(p => p.id === id) ?? null;

// ---------- Questions à réponse composée ----------

/** Fournisseurs proposés dans le parcours : le local et les services cloud (le serveur propre reste sur sa page). */
export const AI_WHERE_PROVIDERS: AiProviderId[] = AI_PROVIDERS.filter(p => p.id === 'local' || p.category === 'cloud').map(p => p.id);

export function aiWhereCurrent(ctx: SetupContext): AiWhereAnswer {
    return { providers: AI_WHERE_PROVIDERS.filter(id => ctx.ai.providers[id]?.enabled), keys: {}, consent: {} };
}

/** Ce qui manque à un fournisseur choisi pour être activé (clé, accord), ou null. */
export function aiWhereMissing(ctx: SetupContext, a: AiWhereAnswer, id: AiProviderId): string | null {
    const meta = AI_PROVIDERS.find(p => p.id === id)!;
    const entry = ctx.ai.providers[id];
    if (entry?.enabled) return null;
    if (meta.needsKey && !entry?.hasApiKey && (a.keys[id] ?? '').trim().length < 8) return `Collez la clé de ${meta.name}`;
    if (meta.category === 'cloud' && !a.consent[id] && !entry?.acceptedCloud) return `Acceptez l’envoi des conversations à ${meta.name}`;
    return null;
}

export function aiWhereChanges(a: AiWhereAnswer, ctx: SetupContext): SetupChange[] {
    const out: SetupChange[] = [];
    for (const id of a.providers) {
        const meta = AI_PROVIDERS.find(p => p.id === id)!;
        if (ctx.ai.providers[id]?.enabled || aiWhereMissing(ctx, a, id)) continue;
        out.push({
            key: `ai:provider:${id}`, page: 'ai-providers', label: meta.name, target: 'Synco AI', from: 'Non activé', to: 'Activé',
            op: { type: 'ai-provider', id, apiKey: (a.keys[id] ?? '').trim(), acceptedCloud: !!a.consent[id] || !!ctx.ai.providers[id]?.acceptedCloud },
        });
    }
    // Le défaut : le premier choisi, si le défaut actuel n'est pas (ou plus) activé.
    const enabledNow = AI_PROVIDERS.filter(p => ctx.ai.providers[p.id]?.enabled).map(p => p.id);
    const first = a.providers.find(id => enabledNow.includes(id) || out.some(c => c.key === `ai:provider:${id}`));
    if (first && !enabledNow.includes(ctx.ai.defaultProvider) && ctx.ai.defaultProvider !== first) {
        out.push({
            key: 'ai:default', page: 'ai-providers', label: 'Fournisseur par défaut', target: 'Synco AI',
            from: '—', to: AI_PROVIDERS.find(p => p.id === first)!.name, op: { type: 'ai-default', id: first },
        });
    }
    return out;
}

export function webCurrent(ctx: SetupContext): WebAnswer {
    return { mode: policyOf(ctx, 'web_access')?.mode ?? 'none', provider: ctx.web?.provider ?? null, apiKey: '' };
}

export function webMissing(ctx: SetupContext, a: WebAnswer): string | null {
    if (a.mode === 'none') return null;
    if (!a.provider) return 'Choisissez un service de recherche';
    const stored = ctx.web?.provider === a.provider && ctx.web.hasApiKey;
    if (!stored && a.apiKey.trim().length < 8) return 'Collez la clé du service';
    return null;
}

export function webChanges(a: WebAnswer, ctx: SetupContext, serviceName: (p: OrgWebSearchProvider) => string): SetupChange[] {
    const out = a.mode === 'list' ? [] : policyChange(ctx, 'web_access', a.mode as PolicyMode, 'Accès web de l’agent', 'ai-web');
    if (a.mode !== 'none' && a.provider && !webMissing(ctx, a) && (ctx.web?.provider !== a.provider || a.apiKey.trim())) {
        out.push({
            key: 'ai:web', page: 'ai-web', label: 'Service de recherche', target: 'Synco AI',
            from: ctx.web ? serviceName(ctx.web.provider) : 'Aucun', to: serviceName(a.provider), op: { type: 'ai-web', provider: a.provider, apiKey: a.apiKey.trim() },
        });
    }
    return out;
}

export function nameChanges(value: string, ctx: SetupContext): SetupChange[] {
    const v = value.trim();
    if (!v || v === ctx.org.name) return [];
    return [{ key: 'org:name', page: 'profile', label: 'Nom de l’organisation', target: 'Organisation', from: ctx.org.name, to: v, op: { type: 'name', value: v } }];
}

export function modulesChanges(on: string[], ctx: SetupContext): SetupChange[] {
    return MODULE_KEYS.filter(k => ctx.org.features?.includes(k)).flatMap((k): SetupChange[] => {
        const now = moduleOn(ctx.org, k), want = on.includes(k);
        return now === want ? [] : [{
            key: `module:${k}`, page: 'modules', label: MODULE_NAMES[k], target: 'Module',
            from: now ? 'Activé' : 'Désactivé', to: want ? 'Activé' : 'Désactivé', op: { type: 'module', key: k, on: want },
        }];
    });
}

/** Adresses e-mail d'un champ libre (virgules, espaces, retours à la ligne), sans doublon. */
export const parseEmails = (text: string): string[] =>
    [...new Set(text.split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)))];

export function inviteChanges(a: InviteAnswer): SetupChange[] {
    if (a.mode === 'link') {
        const days = Math.round(a.hours / 24);
        return [{
            key: 'invite:link', page: 'invitations', label: 'Lien d’invitation', target: 'Organisation', from: '—',
            to: `Valable ${days} jour${days > 1 ? 's' : ''}, ${a.uses > 0 ? `${a.uses} personnes` : 'sans limite'}`, op: { type: 'invite-link', hours: a.hours, uses: a.uses },
        }];
    }
    if (a.mode === 'emails') {
        const emails = parseEmails(a.emails);
        if (!emails.length) return [];
        return [{
            key: 'invite:emails', page: 'invitations', label: 'Invitations par e-mail', target: 'Organisation', from: '—',
            to: `${emails.length} adresse${emails.length > 1 ? 's' : ''}`, op: { type: 'invite-emails', emails },
        }];
    }
    return [];
}

// ---------- Par question ----------

/** Réponse de départ : le réglage actuel, sinon la réponse recommandée. */
export function initialAnswer(q: SetupQuestion, ctx: SetupContext): SetupAnswer {
    switch (q.kind) {
        case 'choice': {
            const opts = q.options(ctx);
            const cur = q.current(ctx);
            return (cur && opts.some(o => o.value === cur) ? cur : null) ?? opts.find(o => o.recommended)?.value ?? opts[0]!.value;
        }
        case 'name': return ctx.org.name;
        case 'modules': return MODULE_KEYS.filter(k => moduleOn(ctx.org, k));
        case 'invite': return { mode: 'later', hours: 24 * 7, uses: 10, emails: '' } satisfies InviteAnswer;
        case 'ai-where': return aiWhereCurrent(ctx);
        case 'web': return webCurrent(ctx);
    }
}

/** Ce qui empêche de passer à la question suivante, ou null. */
export function missingFor(q: SetupQuestion, a: SetupAnswer, ctx: SetupContext): string | null {
    if (q.kind === 'name' && !(a as string).trim()) return 'Le nom ne peut pas être vide';
    if (q.kind === 'ai-where') {
        const w = a as AiWhereAnswer;
        for (const id of w.providers) { const m = aiWhereMissing(ctx, w, id); if (m) return m; }
    }
    if (q.kind === 'web') return webMissing(ctx, a as WebAnswer);
    if (q.kind === 'invite' && (a as InviteAnswer).mode === 'emails' && !parseEmails((a as InviteAnswer).emails).length) return 'Saisissez au moins une adresse';
    return null;
}

export function changesFor(q: SetupQuestion, a: SetupAnswer, ctx: SetupContext, serviceName: (p: OrgWebSearchProvider) => string): SetupChange[] {
    if (q.lock(ctx)) return [];
    switch (q.kind) {
        case 'choice': return q.changes(a as string, ctx);
        case 'name': return nameChanges(a as string, ctx);
        case 'modules': return modulesChanges(a as string[], ctx);
        case 'invite': return inviteChanges(a as InviteAnswer);
        case 'ai-where': return aiWhereChanges(a as AiWhereAnswer, ctx);
        case 'web': return webChanges(a as WebAnswer, ctx, serviceName);
    }
}

/** Parcours visibles pour l'organisation : Général, puis ceux des modules du forfait. */
export const visibleParcours = (org: SetupContext['org']): ParcoursDef[] =>
    PARCOURS.filter(p => !p.module || !!org.features?.includes(p.module));

/** Droits qui ouvrent chaque parcours (miroir de SETUP_PERMISSIONS dans synco_api orgSetup.ts). */
export const PARCOURS_PERMISSIONS: Record<ParcoursId, Permission[]> = {
    general: ['ORG_GENERAL', 'ORG_MEMBERS', 'ORG_ROLES'],
    todo: ['ORG_ROLES'],
    files: ['ORG_ROLES', 'ORG_STORAGE'],
    ai: ['ORG_AI'],
};

/** Parcours que ce membre peut faire (accueil, sans charger les rôles) : propriétaire, ou l'un des droits du parcours. */
export const parcoursFor = (org: SetupContext['org'], isOwner: boolean, can: (p: Permission) => boolean): ParcoursDef[] =>
    visibleParcours(org).filter(p => isOwner || PARCOURS_PERMISSIONS[p.id].some(can));

/** Un administrateur peut ouvrir un parcours s'il peut en régler au moins une question. */
export const canRunParcours = (p: ParcoursDef, ctx: SetupContext): boolean => p.questions.some(q => !q.lock(ctx));
