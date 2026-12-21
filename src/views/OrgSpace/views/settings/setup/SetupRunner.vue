<template>
    <div>
        <div>
            <h1 class="text-2xl font-bold text-(--text)">{{ parcours.name }}</h1>
            <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
        </div>

        <div class="mt-6">
            <section class="set-sec">
                <!-- Les questions du parcours ; une question passée reste ouverte en cliquant dessus. -->
                <div class="min-w-0">
                    <h2 class="set-title">{{ stage === 'questions' ? 'Questions' : stage === 'summary' ? 'Récapitulatif' : 'Résultat' }}</h2>
                    <ol v-if="stage === 'questions'" class="mt-4 flex flex-col gap-0.5">
                        <li v-for="(q, i) in parcours.questions" :key="q.id">
                            <button type="button" class="sr-step" :class="{ 'sr-step-on': i === index, 'sr-step-ok': i < index }" :aria-current="i === index ? 'step' : undefined" @click="go(i)">
                                <span class="sr-n"><i v-if="i < index" class="bi bi-check-lg" /><template v-else>{{ i + 1 }}</template></span>
                                <span class="min-w-0 truncate">{{ stepLabel(q.title) }}</span>
                                <i v-if="q.lock(ctx)" class="bi bi-lock-fill ml-auto text-xs text-(--text2)" />
                            </button>
                        </li>
                    </ol>
                    <p v-else-if="stage === 'summary'" class="set-desc">Chaque ligne mène à la page où elle se règle. Une ligne déjà à la bonne valeur n’est pas listée.</p>
                    <p v-else class="set-desc">Ce qui a été appliqué, ligne par ligne.</p>
                </div>

                <!-- ============ Une question ============ -->
                <div v-if="stage === 'questions' && question" class="set-panel sr-panel">
                    <h3 class="sr-q">{{ question.title }}</h3>
                    <p class="mt-1.5 text-sm text-(--text2)">{{ question.help }}</p>

                    <p v-if="lock" class="mt-5 set-panel flex items-center gap-2.5 text-[13px] text-(--text2)" role="status"><i class="bi bi-lock-fill" />{{ lock }} : cette question est passée.</p>

                    <div v-else class="mt-5">
                        <div v-if="question.kind === 'choice'" class="flex flex-col gap-2" role="radiogroup" :aria-label="question.title">
                            <SetupOptionRow v-for="o in question.options(ctx)" :key="o.value" :option="o" :name="`setup-${question.id}`"
                                :checked="answers[question.id] === o.value" :current="question.current(ctx) === o.value" @select="answers[question.id] = o.value" />
                        </div>

                        <div v-else-if="question.kind === 'name'">
                            <label for="setup-name" class="sr-only">Nom de l’organisation</label>
                            <input id="setup-name" v-model="answers[question.id]" type="text" maxlength="64" class="sr-input" autocomplete="off" />
                        </div>

                        <div v-else-if="question.kind === 'modules'" class="flex flex-col gap-2">
                            <SetupOptionRow v-for="m in includedModules" :key="m.key" multiple :name="`setup-module-${m.key}`" :option="{ value: m.key, label: m.name, desc: m.short }"
                                :checked="(answers[question.id] as string[]).includes(m.key)" :current="false" @select="toggleModule(m.key)" />
                            <p v-if="missingModules.length" class="mt-1 text-[13px] text-(--text2)"><i class="bi bi-lock-fill mr-1" />Hors forfait : {{ missingModules.join(', ') }} (le propriétaire les ajoute dans Modules).</p>
                        </div>

                        <div v-else-if="question.kind === 'invite'" class="flex flex-col gap-2" role="radiogroup" :aria-label="question.title">
                            <SetupOptionRow v-for="o in INVITE_OPTIONS" :key="o.value" :option="o" name="setup-invite" :checked="invite.mode === o.value" @select="invite.mode = o.value as InviteAnswer['mode']" />
                            <div v-if="invite.mode === 'link'" class="mt-2 flex flex-wrap items-center gap-3">
                                <SelectMenu v-model="invite.hours" :options="LINK_HOURS" prefix="Valable" aria-label="Durée du lien" />
                                <SelectMenu v-model="invite.uses" :options="LINK_USES" aria-label="Nombre de personnes" />
                            </div>
                            <div v-else-if="invite.mode === 'emails'" class="mt-2">
                                <label for="setup-emails" class="sr-only">Adresses e-mail</label>
                                <textarea id="setup-emails" v-model="invite.emails" rows="3" class="sr-input sr-area" placeholder="Une ou plusieurs adresses, séparées par une virgule ou un retour à la ligne" />
                            </div>
                        </div>

                        <SetupAiWhere v-else-if="question.kind === 'ai-where'" v-model="answers[question.id] as AiWhereAnswer" :ctx="ctx" />
                        <SetupWeb v-else-if="question.kind === 'web'" v-model="answers[question.id] as WebAnswer" :ctx="ctx" :current="(initial[question.id] as WebAnswer).mode" />
                    </div>

                    <p class="mt-4 text-[13px] text-(--text2)"><i class="bi bi-sliders mr-1.5" />Règle {{ question.sets }}.</p>
                    <p v-if="missing" class="mt-2 text-[13px] text-amber-500" role="status">{{ missing }}.</p>

                    <div class="mt-6 flex flex-wrap items-center justify-between gap-2">
                        <button type="button" class="set-btn" @click="index === 0 ? emit('exit') : go(index - 1)"><i class="bi bi-arrow-left" />{{ index === 0 ? 'Configuration' : 'Précédent' }}</button>
                        <div class="flex items-center gap-2">
                            <button v-if="!lock" type="button" class="set-btn sr-ghost" @click="skip">Passer</button>
                            <button type="button" class="primary sr-primary" :disabled="!!missing" @click="next">
                                {{ index === parcours.questions.length - 1 ? 'Voir le récapitulatif' : 'Suivant' }}<i class="bi bi-arrow-right" />
                            </button>
                        </div>
                    </div>
                </div>

                <!-- ============ Récapitulatif ============ -->
                <div v-else-if="stage === 'summary'" class="min-w-0">
                    <div v-if="changes.length" class="set-list">
                        <template v-for="g in groups" :key="g.page">
                            <RouterLink :to="{ name: SETUP_PAGES[g.page].route }" class="block px-5 pt-3.5 pb-1 text-[13px] font-semibold text-(--text2) hover:text-(--text)">{{ SETUP_PAGES[g.page].name }}</RouterLink>
                            <div v-for="c in g.changes" :key="c.key" class="sr-diff">
                                <div class="min-w-0"><p class="text-sm text-(--text) truncate">{{ c.label }}</p><p class="text-xs text-(--text2)">{{ c.target }}</p></div>
                                <span class="sr-from">{{ c.from }}</span>
                                <i class="bi bi-arrow-right text-xs text-(--text2)" />
                                <span class="text-[13px] font-semibold text-(--text)">{{ c.to }}</span>
                            </div>
                        </template>
                    </div>
                    <p v-else class="set-panel text-sm text-(--text2)">Rien à changer : vos réglages correspondent déjà à vos réponses.</p>
                    <div class="mt-6 flex flex-wrap items-center justify-between gap-2">
                        <button type="button" class="set-btn" :disabled="applying" @click="stage = 'questions'"><i class="bi bi-arrow-left" />Revoir les réponses</button>
                        <button type="button" class="primary sr-primary" :disabled="applying" @click="apply">
                            <i class="bi" :class="applying ? ['bi-arrow-repeat', { 'animate-spin': animationsEnabled }] : 'bi-check-lg'" />
                            {{ changes.length ? `Appliquer ${changes.length > 1 ? `les ${changes.length} réglages` : 'le réglage'}` : 'Marquer comme fait' }}
                        </button>
                    </div>
                </div>

                <!-- ============ Résultat ============ -->
                <div v-else class="min-w-0">
                    <div v-if="inviteLink" class="set-panel mb-4 space-y-2">
                        <p class="text-sm font-semibold text-(--text)">Lien d’invitation à partager</p>
                        <div class="flex items-center gap-2">
                            <code class="sr-link">{{ inviteLink }}</code>
                            <button type="button" class="set-btn" @click="copyLink"><i class="bi bi-copy" />Copier</button>
                        </div>
                    </div>
                    <div v-if="changes.length" class="set-list">
                        <div v-for="c in changes" :key="c.key" class="sr-res">
                            <i class="bi" :class="resultOf(c.key)?.ok ? 'bi-check-circle-fill text-(--primary)' : 'bi-exclamation-circle-fill text-red-500'" />
                            <div class="min-w-0">
                                <p class="text-sm text-(--text) truncate">{{ c.label }} <span class="text-(--text2)">· {{ c.target }}</span></p>
                                <p v-if="!resultOf(c.key)?.ok" class="text-xs text-red-500">{{ resultOf(c.key)?.error }}</p>
                            </div>
                            <span class="text-[13px] text-(--text2)">{{ c.to }}</span>
                        </div>
                    </div>
                    <div class="mt-6 flex flex-wrap items-center justify-end gap-2">
                        <button v-if="failed" type="button" class="set-btn" @click="stage = 'summary'">Réessayer</button>
                        <button type="button" class="primary sr-primary" @click="emit('exit')">Retour à la configuration</button>
                    </div>
                </div>
            </section>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import useMotion from '@/composables/useMotion';
import { useToast } from '@/composables/useToast';
import { ORG_WEB_SEARCH_META } from '@/services/orgWebSearch';
import { ORG_MODULES } from '../orgModules';
import SetupOptionRow from './SetupOptionRow.vue';
import SetupAiWhere from './SetupAiWhere.vue';
import SetupWeb from './SetupWeb.vue';
import { applyChanges, type ApplyResult } from './setupApply';
import {
    MODULE_KEYS, MODULE_NAMES, SETUP_PAGES, changesFor, initialAnswer, missingFor,
    type AiWhereAnswer, type InviteAnswer, type ParcoursDef, type SetupAnswer, type SetupChange, type SetupContext, type SetupPage, type WebAnswer,
} from './setupModel';

const props = defineProps<{ parcours: ParcoursDef; ctx: SetupContext; startAt?: number }>();
/** `progress` : question atteinte (état en cours) ; `done` : appliqué sans erreur ; `exit` : retour à la liste. */
const emit = defineEmits<{ progress: [step: number]; done: []; exit: [] }>();

const toast = useToast();
const { animationsEnabled } = useMotion();

// Réponses : le réglage actuel, sinon la recommandée.
const initial: Record<string, SetupAnswer> = Object.fromEntries(props.parcours.questions.map(q => [q.id, initialAnswer(q, props.ctx)]));
const answers = reactive<Record<string, SetupAnswer>>(JSON.parse(JSON.stringify(initial)));

const index = ref(Math.min(props.startAt ?? 0, props.parcours.questions.length - 1));
const stage = ref<'questions' | 'summary' | 'result'>('questions');
const question = computed(() => props.parcours.questions[index.value]);
const lock = computed(() => (question.value ? question.value.lock(props.ctx) : null));
const missing = computed(() => (question.value && !lock.value ? missingFor(question.value, answers[question.value.id]!, props.ctx) : null));

const headline = computed(() => {
    if (stage.value === 'summary') return changes.value.length ? `Ce qui va changer : ${changes.value.length} réglage${changes.value.length > 1 ? 's' : ''}. Rien n’est appliqué avant « Appliquer ».` : 'Rien ne change.';
    if (stage.value === 'result') return failed.value ? `${failed.value} réglage${failed.value > 1 ? 's n’ont' : ' n’a'} pas pu être appliqué${failed.value > 1 ? 's' : ''}.` : 'C’est fait.';
    return `Question ${index.value + 1} sur ${props.parcours.questions.length} · vos réponses s’appliquent à la fin, après un récapitulatif.`;
});
/** Le titre court d'une question dans la liste : sans « Qui peut » ni point d'interrogation. */
const stepLabel = (t: string) => { const s = t.replace(/^Qui (peut |voit |modère |suit )/, '').replace(/\s*\?$/, ''); return s.charAt(0).toUpperCase() + s.slice(1); };

const go = (i: number) => { index.value = i; };
watch(index, i => emit('progress', i));
const next = () => {
    if (missing.value) return;
    if (index.value < props.parcours.questions.length - 1) index.value++;
    else stage.value = 'summary';
};
/** Passer : la question garde le réglage actuel. */
const skip = () => {
    const q = question.value;
    if (q) answers[q.id] = JSON.parse(JSON.stringify(initial[q.id]));
    if (index.value < props.parcours.questions.length - 1) index.value++;
    else stage.value = 'summary';
};

// Modules du forfait (et ceux hors forfait, nommés).
const includedModules = computed(() => ORG_MODULES.filter(m => props.ctx.org.features?.includes(m.key)).map(m => ({ key: m.key, name: m.name, short: m.short })));
const missingModules = computed(() => MODULE_KEYS.filter(k => !props.ctx.org.features?.includes(k)).map(k => MODULE_NAMES[k]));
const toggleModule = (key: string) => {
    const list = answers['g-modules'] as string[];
    answers['g-modules'] = list.includes(key) ? list.filter(k => k !== key) : [...list, key];
};

// Invitations.
const invite = computed(() => answers['g-invite'] as InviteAnswer);
const INVITE_OPTIONS = [
    { value: 'later', label: 'Plus tard', desc: 'Vous inviterez depuis la page Invitations.' },
    { value: 'link', label: 'Un lien d’invitation', desc: 'Un lien à partager, valable un temps et pour un nombre de personnes.' },
    { value: 'emails', label: 'Des invitations par e-mail', desc: 'Chaque adresse reçoit son invitation.' },
];
const LINK_HOURS = [{ value: 24, label: '1 jour' }, { value: 24 * 7, label: '7 jours' }, { value: 24 * 30, label: '30 jours' }];
const LINK_USES = [{ value: 10, label: '10 personnes' }, { value: 50, label: '50 personnes' }, { value: 0, label: 'Sans limite' }];

// Récapitulatif.
const changes = computed<SetupChange[]>(() => {
    const seen = new Set<string>();
    return props.parcours.questions.flatMap(q => changesFor(q, answers[q.id]!, props.ctx, p => ORG_WEB_SEARCH_META[p].name))
        .filter(c => (seen.has(c.key) ? false : (seen.add(c.key), true)));
});
const groups = computed(() => {
    const map = new Map<SetupPage, SetupChange[]>();
    for (const c of changes.value) map.set(c.page, [...(map.get(c.page) ?? []), c]);
    return [...map].map(([page, list]) => ({ page, changes: list }));
});

// Application.
const applying = ref(false);
const results = ref<ApplyResult[]>([]);
const inviteLink = ref<string | null>(null);
const resultOf = (key: string) => results.value.find(r => r.key === key);
const failed = computed(() => results.value.filter(r => !r.ok).length);
const apply = async () => {
    applying.value = true;
    try {
        const outcome = await applyChanges(changes.value, props.ctx);
        results.value = outcome.results;
        inviteLink.value = outcome.inviteLink;
        stage.value = 'result';
        if (!failed.value) emit('done');
    } finally {
        applying.value = false;
    }
};
const copyLink = async () => {
    if (!inviteLink.value) return;
    try { await navigator.clipboard.writeText(inviteLink.value); toast.show('Lien copié.', 'success'); } catch { toast.show('Le lien n’a pas pu être copié.', 'error'); }
};
</script>

<style scoped>
.sr-panel { padding: 1.5rem; }
.sr-q { font-size: 1.25rem; font-weight: 600; letter-spacing: -0.01em; color: var(--text); }
.sr-step { width: 100%; display: flex; align-items: center; gap: 0.625rem; padding: 0.4375rem 0.625rem; border-radius: 0.625rem; font-size: 0.8125rem; color: var(--text2); text-align: left; cursor: pointer; transition: background-color 150ms, color 150ms; }
.sr-step:hover { color: var(--text); background: color-mix(in srgb, var(--text) 4%, transparent); }
.sr-step-on, .sr-step-on:hover { color: var(--text); font-weight: 500; background: color-mix(in srgb, var(--primary) 10%, transparent); }
.sr-n { flex: none; width: 1.25rem; height: 1.25rem; border-radius: 999px; display: grid; place-items: center; font-size: 0.6875rem; font-weight: 600; color: var(--text2); background: color-mix(in srgb, var(--text) 6%, transparent); }
.sr-step-ok .sr-n { color: var(--primary); background: color-mix(in srgb, var(--primary) 16%, transparent); }
.sr-step-on .sr-n { color: #fff; background: var(--primary); }
.sr-input { width: 100%; height: 2.75rem; padding: 0 0.875rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.9375rem; color: var(--text); outline: none; }
.sr-input:focus { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
.sr-area { height: auto; padding: 0.75rem 0.875rem; font-size: 0.875rem; resize: vertical; }
.sr-area::placeholder { color: var(--text2); }
.sr-ghost { background: transparent; border-color: transparent; color: var(--text2); }
.sr-primary { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; font-size: 0.875rem; }
.sr-diff { display: grid; grid-template-columns: minmax(0, 1fr) auto 0.875rem auto; align-items: center; gap: 0.75rem; min-height: 3.25rem; padding: 0.5rem 1.25rem; }
.sr-from { font-size: 0.8125rem; color: var(--text2); text-decoration: line-through; }
.sr-res { display: grid; grid-template-columns: 1rem minmax(0, 1fr) auto; align-items: center; gap: 0.75rem; min-height: 3.25rem; padding: 0.5rem 1.25rem; }
.sr-link { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0.5rem 0.75rem; border-radius: 0.625rem; background: var(--bg); border: 1px solid var(--border-color); font-size: 0.8125rem; }
</style>
