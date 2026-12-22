import { reactive, ref, watch } from 'vue';
import { useMessageDraft, type DraftCipher } from '@/composables/useMessageDraft';
import { POLL_LIMITS, draftProblem, type PollDraft } from '@/composables/polls';

/**
 * Mode sondage de la zone de saisie (vibe/features/POLLS_FEATURE.md) : la question est le texte du champ de saisie,
 * options et réglages vivent dans le panneau PollComposer.vue, empilé au-dessus. Le sondage en cours est un
 * second brouillon chiffré de la conversation (useMessageDraft, clé `<conversation>:poll`) : on le retrouve en
 * revenant.
 */

export type PollEnding = 'none' | '1h' | '24h' | '3d' | '1w' | 'custom';

export interface PollComposerState {
    options: string[];
    anonymous: boolean;
    multipleChoice: boolean;
    allowOther: boolean;
    ending: PollEnding;
    /** `AAAA-MM-JJ` et `HH:MM` (champs natifs), pour `ending: 'custom'`. */
    customDate: string;
    customTime: string;
}

const HOUR = 60 * 60 * 1000;
export const ENDING_DURATIONS: Record<Exclude<PollEnding, 'none' | 'custom'>, number> = {
    '1h': HOUR, '24h': 24 * HOUR, '3d': 3 * 24 * HOUR, '1w': 7 * 24 * HOUR,
};

const pad = (n: number) => String(n).padStart(2, '0');
export const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Date personnalisée proposée : demain, à l'heure pleine suivante. */
export const defaultCustomEnd = (now: number = Date.now()) => {
    const d = new Date(now + 24 * HOUR);
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    return { customDate: toDateInput(d), customTime: `${pad(d.getHours())}:00` };
};

export const defaultPollState = (now: number = Date.now()): PollComposerState => ({
    options: ['', ''],
    anonymous: false,
    multipleChoice: false,
    allowOther: false,
    ending: 'none',
    ...defaultCustomEnd(now),
});

/** Fin du sondage ; `undefined` : date personnalisée incomplète ou invalide. */
export const pollEndsAt = (state: PollComposerState, now: number = Date.now()): Date | null | undefined => {
    if (state.ending === 'none') return null;
    if (state.ending !== 'custom') return new Date(now + ENDING_DURATIONS[state.ending]);
    if (!state.customDate || !state.customTime) return undefined;
    const d = new Date(`${state.customDate}T${state.customTime}`);
    return Number.isNaN(d.getTime()) ? undefined : d;
};

/** Brouillon à publier, ou le problème à afficher. */
export const buildPollDraft = (question: string, state: PollComposerState, now: number = Date.now()): { draft: PollDraft } | { error: string } => {
    const endsAt = pollEndsAt(state, now);
    if (endsAt === undefined) return { error: 'Choisissez une date et une heure de fin.' };
    if (question.trim().length > POLL_LIMITS.maxQuestionLength) return { error: `La question dépasse ${POLL_LIMITS.maxQuestionLength} caractères.` };
    const draft: PollDraft = {
        question: question.trim(),
        options: state.options.map(o => o.trim()).filter(Boolean),
        anonymous: state.anonymous,
        multipleChoice: state.multipleChoice,
        allowOther: state.allowOther,
        endsAt,
    };
    const problem = draftProblem(draft, now);
    return problem ? { error: problem } : { draft };
};

/** Quelque chose serait perdu en refermant (options remplies ou réglages changés). */
export const pollStateDirty = (state: PollComposerState): boolean => {
    const d = defaultPollState();
    return state.options.some(o => o.trim() !== '') || state.anonymous !== d.anonymous || state.multipleChoice !== d.multipleChoice
        || state.allowOther !== d.allowOther || state.ending !== d.ending;
};

/** Brouillon relu : seuls les champs connus et bien typés sont repris (ancien format ou valeur corrompue tolérés). */
export const parsePollState = (raw: string): PollComposerState | null => {
    try {
        const v = JSON.parse(raw);
        if (!v || typeof v !== 'object' || !Array.isArray(v.options)) return null;
        const base = defaultPollState();
        const options = v.options.filter((o: unknown): o is string => typeof o === 'string').slice(0, POLL_LIMITS.maxOptions);
        while (options.length < POLL_LIMITS.minOptions) options.push('');
        const ending = ['none', '1h', '24h', '3d', '1w', 'custom'].includes(v.ending) ? v.ending as PollEnding : base.ending;
        return {
            options,
            anonymous: v.anonymous === true,
            multipleChoice: v.multipleChoice === true,
            allowOther: v.allowOther === true,
            ending,
            customDate: typeof v.customDate === 'string' ? v.customDate : base.customDate,
            customTime: typeof v.customTime === 'string' ? v.customTime : base.customTime,
        };
    } catch {
        return null;
    }
};

export function usePollComposer(getConversationId: () => string | null, getCipher: () => DraftCipher | null) {
    const active = ref(false);
    const state = reactive<PollComposerState>(defaultPollState());
    const error = ref<string | null>(null);
    const submitting = ref(false);

    // Brouillon : JSON de l'état tant que le mode est ouvert, vide sinon (useMessageDraft efface alors le stocké).
    const serialized = ref('');
    useMessageDraft(serialized, () => {
        const id = getConversationId();
        return id ? `${id}:poll` : null;
    }, getCipher);

    const assign = (next: PollComposerState) => {
        state.options = [...next.options];
        state.anonymous = next.anonymous;
        state.multipleChoice = next.multipleChoice;
        state.allowOther = next.allowOther;
        state.ending = next.ending;
        state.customDate = next.customDate;
        state.customTime = next.customTime;
    };

    watch([active, state], () => {
        const json = active.value ? JSON.stringify(state) : '';
        if (json !== serialized.value) serialized.value = json;
        error.value = null;
    }, { deep: true });

    // Brouillon chargé (retour dans la conversation) ou vidé (changement de conversation).
    watch(serialized, (raw) => {
        if (raw === (active.value ? JSON.stringify(state) : '')) return;
        const parsed = raw ? parsePollState(raw) : null;
        if (parsed) { assign(parsed); active.value = true; }
        else { assign(defaultPollState()); active.value = false; }
    });

    return {
        active,
        state,
        error,
        submitting,
        open: () => { error.value = null; active.value = true; },
        /** Referme et oublie le sondage ; le texte du champ (la question) reste un message ordinaire. */
        close: () => { active.value = false; assign(defaultPollState()); error.value = null; },
        dirty: () => pollStateDirty(state),
        build: (question: string) => buildPollDraft(question, state),
    };
}

export type PollComposer = ReturnType<typeof usePollComposer>;
