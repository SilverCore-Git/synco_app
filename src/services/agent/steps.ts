// Étapes visibles de l'agent (`update_steps`, 15 §1) : lecture tolérante des arguments d'un appel et calcul de
// l'avancement. Les étapes sont informatives (jamais un accord) ; le texte vient du modèle et n'est affiché que
// comme texte (jamais v-html).

export const STEP_STATES = ['pending', 'in_progress', 'done', 'skipped', 'failed'] as const;
export type StepState = (typeof STEP_STATES)[number];

export interface Step { id: string; title: string; state: StepState }
export interface StepsProgress { done: number; total: number }

/** Contrôle, invisibles, bidirectionnels, retours à la ligne et plage « tag » (PC111) : même filtre que `update_steps` côté API. */
// eslint-disable-next-line no-control-regex
const HIDDEN_CHARS = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/u;

/** Étapes d'un appel `update_steps` (objet ou chaîne JSON) ; une entrée mal formée est ignorée, jamais un plantage. */
export function parseSteps(args: unknown): Step[] {
    let value: unknown = args;
    if (typeof value === 'string') {
        try { value = JSON.parse(value); } catch { return []; }
    }
    const list = (value as { steps?: unknown } | null)?.steps;
    if (!Array.isArray(list)) return [];
    const out: Step[] = [];
    for (const raw of list.slice(0, 20)) {
        const s = raw as Partial<Step> | null;
        if (!s || typeof s.id !== 'string' || typeof s.title !== 'string') continue;
        if (HIDDEN_CHARS.test(s.title) || HIDDEN_CHARS.test(s.id)) continue;
        if (!(STEP_STATES as readonly string[]).includes(s.state as string)) continue;
        out.push({ id: s.id, title: s.title.slice(0, 120), state: s.state as StepState });
    }
    return out;
}

export const progressOf = (steps: readonly Step[]): StepsProgress => ({
    done: steps.filter(s => s.state === 'done' || s.state === 'skipped').length,
    total: steps.length,
});

/** « étape 3/7 » tant que ça avance, « 7/7 étapes » à la fin ; rien sans liste. */
export function progressLabel(p: StepsProgress | undefined | null): string {
    if (!p || p.total === 0) return '';
    if (p.done >= p.total) return `${p.total}/${p.total} étapes`;
    return `étape ${p.done + 1}/${p.total}`;
}

/** Dernière liste d'étapes d'une suite de messages (parties `tool` `update_steps` réussies), du plus récent au plus ancien. */
export function latestSteps(messages: ReadonlyArray<{ parts?: ReadonlyArray<{ type: string; tool?: { name: string; status: string; args?: unknown } }> }>): Step[] {
    for (let i = messages.length - 1; i >= 0; i--) {
        const parts = messages[i]?.parts ?? [];
        for (let j = parts.length - 1; j >= 0; j--) {
            const p = parts[j];
            if (p?.type === 'tool' && p.tool?.name === 'update_steps' && p.tool.status === 'done') return parseSteps(p.tool.args);
        }
    }
    return [];
}

/** Étapes du tour en cours seulement : celles qui suivent le dernier message de l'utilisateur. */
export function currentTurnSteps(messages: ReadonlyArray<{ role?: string; parts?: ReadonlyArray<{ type: string; tool?: { name: string; status: string; args?: unknown } }> }>): Step[] {
    let from = 0;
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i]?.role === 'user') { from = i + 1; break; }
    return latestSteps(messages.slice(from));
}
