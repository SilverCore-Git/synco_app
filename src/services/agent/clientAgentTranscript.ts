// Reconstruit, pour un moteur piloté par le navigateur, l'historique à lui envoyer à partir des
// messages affichés. Ces derniers sont la seule source de vérité : un tour d'assistant y est une liste
// de `parts` (texte, raisonnement, outils avec leur résultat) qu'on rejoue ici sous forme de messages
// `assistant` (texte + bloc <tool_call>) puis `user` (résultat de l'outil).

import { wrapUntrusted } from './untrusted';

export interface EngineMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

const MAX_RESULT_CHARS = 4000;
/** Une chaîne base64 plus longue n'apporte rien au modèle. */
const BASE64_MIN_CHARS = 512;
const BASE64_RE = /^[A-Za-z0-9+/=\r\n]+$/;

/**
 * Le modèle ne reçoit que l'utile (comme `toolResultForModel` côté API) : images et binaire (`data:`, base64 :
 * logos d'espaces, avatars) remplacés par une mention, avant la coupe à `MAX_RESULT_CHARS`. Sans cela, la coupe
 * tombait au milieu d'un logo et le modèle ne voyait que du binaire. L'affichage garde le résultat complet.
 */
export function stripBinary(value: unknown, depth = 0): unknown {
    if (typeof value === 'string') {
        if (value.startsWith('data:') && value.length > 64) {
            const mime = /^data:([^;,]+)/.exec(value)?.[1] ?? '';
            return `[${mime.startsWith('image/') ? 'image' : 'donnée binaire'} omise${mime ? ` : ${mime}` : ''}]`;
        }
        if (value.length >= BASE64_MIN_CHARS && !/\s{2}/.test(value) && BASE64_RE.test(value)) return '[donnée binaire omise]';
        return value;
    }
    if (depth > 20 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(v => stripBinary(v, depth + 1));
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripBinary(v, depth + 1)]));
}

const asObject = (v: unknown): any => {
    if (typeof v === 'string') {
        try { return JSON.parse(v); } catch { return {}; }
    }
    return v ?? {};
};

/** Nom d'outil → étiquette `source` de l'enveloppe `<untrusted>` (champ `untrusted` du manifeste). */
export type UntrustedSources = ReadonlyMap<string, string>;

export const formatToolResult = (name: string, status: string, result: unknown, untrusted?: string | null): string => {
    let body: string;
    if (status === 'rejected') body = JSON.stringify({ error: "Action refusée par l'utilisateur." });
    else {
        const slim = stripBinary(result);
        body = typeof slim === 'string' ? slim : JSON.stringify(slim ?? {});
        if (body.length > MAX_RESULT_CHARS) body = body.slice(0, MAX_RESULT_CHARS) + '…[tronqué]';
        // Après la troncature : l'enveloppe se referme toujours. Texte de tiers = donnée, jamais consigne.
        if (untrusted) body = wrapUntrusted(untrusted, body);
    }
    return `[Résultat de l'outil ${name}]\n${body}\nUtilise ce résultat pour répondre à l'utilisateur, ou appelle un autre outil si nécessaire.`;
};

const stripReasoning = (text: string) => text
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '')
    .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/g, '');

export const buildTranscript = (messages: any[], untrustedSources?: UntrustedSources): EngineMessage[] => {
    const out: EngineMessage[] = [];
    // Deux messages consécutifs de même rôle sont fusionnés : plusieurs gabarits de chat l'exigent.
    const push = (role: 'user' | 'assistant', content: string | null | undefined) => {
        if (!content || !content.trim()) return;
        const last = out[out.length - 1];
        if (last && last.role === role) last.content += '\n\n' + content;
        else out.push({ role, content });
    };

    for (const m of messages) {
        if (m.role === 'user') {
            push('user', m.content);
        } else if (m.role === 'assistant') {
            if (!m.viaAgentLoop) {
                push('assistant', stripReasoning(m.content || ''));
                continue;
            }
            let text = '';
            for (const part of m.parts ?? []) {
                if (part.type === 'text') {
                    text += part.text;
                } else if (part.type === 'tool') {
                    const t = part.tool;
                    push('assistant', `${text}${text ? '\n' : ''}<tool_call>\n${JSON.stringify({ name: t.name, arguments: asObject(t.args) })}\n</tool_call>`);
                    text = '';
                    // Un outil encore en attente n'a pas de résultat à rejouer.
                    if (t.status === 'done' || t.status === 'error' || t.status === 'rejected') {
                        push('user', formatToolResult(t.name, t.status, t.result, untrustedSources?.get(t.name)));
                    }
                }
            }
            push('assistant', text);
        }
    }
    return out;
};
