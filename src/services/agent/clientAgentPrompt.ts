import { assemblePrompt } from "./prompt/assemble";
import { PROPOSE_MEMORY } from "./proposeMemoryTool";

/** Une entrée du manifeste GET /api/orgs/:orgId/ai/tools (source unique, partagée avec les providers serveur). */
export interface AgentToolSpec {
    name: string;
    description: string;
    category: 'server' | 'client';
    mutating: boolean;
    interactive: boolean;
    /** Champs du catalogue (L15-0), absents d'un ancien manifeste. */
    domain?: string | null;
    risk?: string | null;
    sensitive?: boolean;
    defaultPolicy?: 'auto' | 'ask' | 'interactive' | null;
    core?: boolean;
    /** Étiquette `source` de l'enveloppe `<untrusted>` à poser autour du résultat (texte de tiers). */
    untrusted?: string | null;
    runtime?: 'yes' | 'device_only';
    /** JSON Schema issu de zod. */
    parameters: any;
}

const MAX_DESCRIPTION = 400;
const MAX_SIGNATURE = 700;

const typeOf = (schema: any, depth = 0): string => {
    if (!schema || typeof schema !== 'object') return 'any';
    if (Array.isArray(schema.enum)) return schema.enum.map((v: unknown) => JSON.stringify(v)).join('|');
    if (Array.isArray(schema.anyOf)) {
        const parts = schema.anyOf.map((s: any) => typeOf(s, depth)).filter((t: string) => t !== 'null');
        return parts.join('|') || 'any';
    }
    const type = Array.isArray(schema.type) ? schema.type.find((t: string) => t !== 'null') : schema.type;
    if (type === 'array') {
        const inner = typeOf(schema.items, depth + 1);
        return inner.includes('|') && !inner.startsWith('{') ? `(${inner})[]` : `${inner}[]`;
    }
    if (type === 'object') return depth >= 2 ? 'object' : objectOf(schema, depth + 1);
    return type ?? 'any';
};

const objectOf = (schema: any, depth: number): string => {
    const props = Object.entries(schema?.properties ?? {});
    if (props.length === 0) return '{}';
    const required = new Set<string>(schema.required ?? []);
    return `{${props.map(([k, v]) => `${k}${required.has(k) ? '' : '?'}: ${typeOf(v, depth)}`).join(', ')}}`;
};

const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max - 1) + '…' : s);

/** `- nom({param: type, optionnel?: type}): description`, bornée pour tenir dans le contexte d'un petit modèle. */
export const describeTool = (tool: AgentToolSpec): string =>
    `- ${tool.name}(${cut(objectOf(tool.parameters, 0), MAX_SIGNATURE)}): ${cut(tool.description.replace(/\s+/g, ' '), MAX_DESCRIPTION)}`;

/**
 * Prompt système du régime `client` (moteurs pilotés par le navigateur, appel d'outils en texte `<tool_call>`) :
 * blocs communs de `prompt/prompt-blocks.json` (source unique, 15 §5), puis la liste d'outils issue du manifeste
 * (donnée dynamique, hors empreinte). Le manifeste est chargé en entier : aucun outil à la demande.
 */
export const buildClientAgentSystemPrompt = (
    tools: AgentToolSpec[],
    effort: 'low' | 'medium' | 'high' = 'medium',
    /** Mémoire injectée (15 §4.3) : le bloc `memory` s'ajoute aux blocs, le texte des souvenirs suit hors de l'empreinte. */
    memory?: { count: number; block: string } | null,
    /** Pièces jointes réelles du transcript (blocs `resources` et `dm_excerpt`, 15 §5.2) ; absent = aucune. */
    attachments?: { resources: number; dmExcerpts: number },
): string => {
    const head = assemblePrompt({
        role: 'parent',
        regime: 'client',
        toolFormat: 'text',
        mode: null,
        effort,
        profile: null,
        hasDeferredTools: false,
        subagentsAllowed: false,
        resources: attachments?.resources ?? 0,
        dmExcerpts: attachments?.dmExcerpts ?? 0,
        memoriesInjected: memory?.count ?? 0,
        // Le bloc `memory` invite à appeler `propose_memory` : il suit l'offre réelle de l'outil.
        memoryOffered: tools.some(t => t.name === PROPOSE_MEMORY),
    });
    return `${head}${memory ? `\n\n${memory.block}` : ''}\n\n[OUTILS DISPONIBLES]\n${tools.map(describeTool).join('\n')}`;
};
