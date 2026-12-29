<template>

    <!-- Sondage dans un message (composables/polls.ts). La question est le contenu déchiffré du message ;
         l'état (options, décomptes, votes) est chargé à part et suivi en direct. -->
    <div
        class="mt-1 w-full max-w-md rounded-xl border border-(--text)/10 bg-(--text)/3 p-4"
        role="group"
        :aria-label="`Sondage : ${question}`"
    >

        <p class="text-[15px] font-semibold text-(--text) leading-snug wrap-break-word">{{ question }}</p>
        <p v-if="poll" class="mt-0.5 text-xs text-(--text2)">{{ modeLine }}</p>

        <!-- Hors conversation (aperçu de l'assistant…) : la question seule. -->
        <p v-if="!context" class="mt-2 text-xs text-(--text2)">Ouvrez la conversation pour voir et voter.</p>

        <div v-else-if="loading && !poll" class="mt-3 flex flex-col gap-1.5" aria-label="Chargement du sondage">
            <div v-for="i in 3" :key="i" class="h-10 rounded-lg bg-(--text)/5 animate-pulse" />
        </div>

        <div v-else-if="loadError && !poll" role="alert" class="mt-3 flex items-center gap-2 text-sm text-(--text2)">
            <i class="bi bi-exclamation-circle text-red-400" />
            <span class="flex-1">Sondage indisponible.</span>
            <button type="button" class="font-semibold text-(--text) hover:underline" @click="load">Réessayer</button>
        </div>

        <template v-else-if="poll">

            <ul class="mt-3 flex flex-col gap-1.5">
                <li v-for="o in poll.options" :key="o.id" class="flex items-center gap-2">

                    <button
                        type="button"
                        class="relative flex-1 min-w-0 min-h-10 overflow-hidden rounded-lg border px-3 py-2 flex items-center gap-2.5 text-left transition-colors disabled:cursor-default"
                        :class="[
                            isMine(o.id) ? 'border-(--primary)/60' : 'border-(--text)/10',
                            canVote ? 'hover:border-(--primary)/40 active:scale-[0.99] transition-transform' : ''
                        ]"
                        :disabled="!canVote || busy"
                        :aria-pressed="isMine(o.id)"
                        :aria-label="`${labelOf(o.id)} : ${o.count} vote${o.count > 1 ? 's' : ''}, ${percentOf(o.count)} %`"
                        @click="toggle(o.id)"
                    >
                        <span
                            class="absolute inset-y-0 left-0 pointer-events-none"
                            :class="[isMine(o.id) ? 'bg-(--primary)/20' : 'bg-(--text)/8', animationsEnabled ? 'transition-[width] duration-500 ease-out' : '']"
                            :style="{ width: `${percentOf(o.count)}%` }"
                            aria-hidden="true"
                        />
                        <i
                            class="relative bi text-sm shrink-0"
                            :class="indicatorOf(o.id)"
                            aria-hidden="true"
                        />
                        <span
                            class="relative flex-1 min-w-0 text-sm wrap-break-word"
                            :class="labels.get(o.id) === null ? 'italic text-(--text2)' : 'text-(--text)'"
                        >{{ labelOf(o.id) }}</span>
                        <span class="relative shrink-0 text-xs font-medium tabular-nums text-(--text2)">{{ percentOf(o.count) }} %</span>
                    </button>

                    <!-- Votants : trois avatars au plus, la liste entière à la demande (orgs de 1000 membres). -->
                    <!-- Colonne de largeur fixe : les barres gardent toutes la même longueur, avec ou sans votant. -->
                    <div v-if="!poll.anonymous" class="w-[4.5rem] shrink-0 flex justify-end">
                    <DropDown
                        v-if="o.count > 0"
                        align="right"
                        content-iner-t-w="w-64"
                        @toggled="(open: boolean) => open && loadVoters(o.id)"
                    >
                        <template #trigger>
                            <button
                                type="button"
                                class="flex items-center gap-1.5 pl-1 pr-1.5 py-1 rounded-lg hover:bg-(--text)/5 transition-colors"
                                :title="`Voir les ${o.count} votant${o.count > 1 ? 's' : ''}`"
                                :aria-label="`Voir les ${o.count} votant${o.count > 1 ? 's' : ''} de « ${labelOf(o.id)} »`"
                            >
                                <span class="flex -space-x-1.5">
                                    <img
                                        v-for="uid in o.voters ?? []"
                                        :key="uid"
                                        :src="personOf(uid).avatar"
                                        alt=""
                                        class="w-5 h-5 rounded-full object-cover ring-2 ring-(--bg)"
                                        @error="(e: Event) => ((e.target as HTMLImageElement).src = defaultAvatar(personOf(uid).name))"
                                    />
                                </span>
                                <span class="text-xs tabular-nums text-(--text2)">{{ o.count }}</span>
                            </button>
                        </template>
                        <template #content>
                            <p class="px-2 pt-1 pb-1.5 text-xs text-(--text2) truncate">{{ labelOf(o.id) }}</p>
                            <div v-if="voters[o.id] === undefined" class="flex justify-center py-3"><SpinLoader /></div>
                            <p v-else-if="voters[o.id] === null" class="px-2 py-2 text-sm text-(--text2)">Liste indisponible.</p>
                            <ul v-else class="max-h-64 overflow-y-auto">
                                <li
                                    v-for="uid in voters[o.id]"
                                    :key="uid"
                                    class="flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-sm text-(--text)"
                                >
                                    <img :src="personOf(uid).avatar" alt="" class="w-6 h-6 rounded-full object-cover shrink-0" />
                                    <span class="truncate">{{ $p(personOf(uid).name) }}</span>
                                </li>
                            </ul>
                        </template>
                    </DropDown>
                    </div>

                </li>
            </ul>

            <!-- « Autre » : n'importe qui ajoute sa proposition et vote pour elle. -->
            <template v-if="canAddOther">
                <form v-if="otherOpen" class="mt-1.5 flex items-center gap-2" @submit.prevent="submitOther">
                    <input
                        ref="otherInput"
                        v-model="otherText"
                        type="text"
                        :maxlength="POLL_LIMITS.maxOptionLength"
                        autocomplete="off"
                        placeholder="Votre proposition"
                        aria-label="Votre proposition"
                        :disabled="busy"
                        class="flex-1 min-w-0 min-h-10 bg-(--bg) border border-(--text)/10 rounded-lg px-3 py-2 text-sm text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 transition-colors"
                        @keydown.esc.prevent="closeOther"
                    />
                    <button
                        type="submit"
                        class="shrink-0 px-3 py-2 rounded-lg bg-(--primary) text-white text-sm font-medium hover:opacity-90 disabled:opacity-40 transition-opacity"
                        :disabled="busy || !otherText.trim()"
                    >
                        Ajouter
                    </button>
                </form>
                <button
                    v-else
                    type="button"
                    class="mt-1.5 w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg border border-dashed border-(--text)/15 text-sm text-(--text2) hover:text-(--text) hover:border-(--text)/30 transition-colors"
                    :disabled="busy"
                    @click="openOther"
                >
                    <i class="bi bi-plus-lg text-sm" aria-hidden="true" /> Autre…
                </button>
            </template>

            <div class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--text2)">
                <span class="tabular-nums whitespace-nowrap">{{ poll.totalVoters }} votant{{ poll.totalVoters > 1 ? 's' : '' }}</span>
                <span aria-hidden="true">·</span>
                <span class="whitespace-nowrap" :class="open ? '' : 'font-semibold text-(--text)'" :title="endTitle">{{ statusLine }}</span>
                <button
                    v-if="open && poll.creatorId === user?.id"
                    type="button"
                    class="ml-auto font-semibold text-(--text2) hover:text-(--text) transition-colors"
                    :disabled="busy"
                    @click="confirmClose = true"
                >
                    Clore
                </button>
            </div>

        </template>

    </div>

    <ConfirmDelete
        :show="confirmClose"
        item-name="ce sondage"
        title="Clore le sondage ?"
        message="Plus personne ne pourra voter ni ajouter d'option. Les résultats restent visibles."
        button-text="Clore le sondage"
        @confirm="closePoll"
        @cancel="confirmClose = false"
    />

</template>

<script setup lang="ts">

import { computed, inject, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { user } from '@/assets/var';
import { personOf } from '@/assets/utils/memberDirectory';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { useToast } from '@/composables/useToast';
import useMotion from '@/composables/useMotion';
import {
    POLL_CONTEXT_KEY, POLL_LIMITS, findSameLabel, isPollOpen, nextSelection, optionPercent,
    type PollMessage, type PollState,
} from '@/composables/polls';
import DropDown from '@/components/DropDown.vue';
import SpinLoader from '@/components/SpinLoader.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';

const props = defineProps<{
    msg: PollMessage;
    /** Contenu déchiffré du message. */
    question: string;
}>();

const context = inject(POLL_CONTEXT_KEY, null);
const toast = useToast();
const { animationsEnabled } = useMotion();

const poll = ref<PollState | null>(null);
const myVotes = ref<string[]>([]);
const loading = ref(false);
const loadError = ref(false);
const busy = ref(false);
/** Libellés déchiffrés ; null : indéchiffrable. */
const labels = reactive(new Map<string, string | null>());
/** Votants complets par option, chargés à l'ouverture de la liste ; null : échec. */
const voters = reactive<Record<string, string[] | null | undefined>>({});
const otherOpen = ref(false);
const otherText = ref('');
const otherInput = ref<HTMLInputElement | null>(null);
const confirmClose = ref(false);
const now = ref(Date.now());

const open = computed(() => !!poll.value && isPollOpen(poll.value, now.value));
const canVote = computed(() => open.value);
const canAddOther = computed(() => !!poll.value?.allowOther && open.value && poll.value.canAddOption !== false
    && poll.value.options.length < POLL_LIMITS.maxTotalOptions);

const modeLine = computed(() => {
    if (!poll.value) return '';
    return [poll.value.multipleChoice ? 'Plusieurs choix' : 'Un seul choix', poll.value.anonymous ? 'anonyme' : 'votes visibles'].join(' · ');
});

const isMine = (id: string) => myVotes.value.includes(id);
const labelOf = (id: string) => {
    const l = labels.get(id);
    return l === undefined ? '…' : l === null ? 'Option illisible' : l;
};
const percentOf = (count: number) => optionPercent(count, poll.value?.totalVoters ?? 0);
const indicatorOf = (id: string) => {
    const mine = isMine(id);
    if (poll.value?.multipleChoice) return mine ? 'bi-check-square-fill text-(--primary)' : 'bi-square text-(--text2)';
    return mine ? 'bi-record-circle-fill text-(--primary)' : 'bi-circle text-(--text2)';
};

const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const endTitle = computed(() => (poll.value?.endsAt ? dateFmt.format(new Date(poll.value.endsAt)) : undefined));

const statusLine = computed(() => {
    const p = poll.value;
    if (!p) return '';
    if (p.closedAt) return 'Terminé';
    if (!p.endsAt) return 'Sans date de fin';
    const end = new Date(p.endsAt).getTime();
    if (end <= now.value) return 'Terminé';
    const mins = Math.round((end - now.value) / 60000);
    if (mins < 1) return 'Se termine dans moins d\'une minute';
    if (mins < 60) return `Se termine dans ${mins} min`;
    if (mins < 24 * 60) {
        const h = Math.round(mins / 60);
        return `Se termine dans ${h} h`;
    }
    return `Se termine le ${dateFmt.format(new Date(end))}`;
});

// ── Déchiffrement des libellés ──────────────────────────────────────────

const decrypting = new Set<string>();

const decryptLabels = async (state: PollState) => {
    if (!context) return;
    await Promise.all(state.options.map(async (o) => {
        if (labels.has(o.id) || decrypting.has(o.id)) return;
        decrypting.add(o.id);
        try { labels.set(o.id, await context.decryptOption(props.msg, o)); }
        catch { labels.set(o.id, null); }
        finally { decrypting.delete(o.id); }
    }));
};

const apply = (state: PollState) => {
    poll.value = { ...state, canAddOption: state.canAddOption ?? poll.value?.canAddOption };
    if (state.myVotes) myVotes.value = state.myVotes;
    // Une liste de votants déjà ouverte se recharge à sa prochaine ouverture.
    for (const k of Object.keys(voters)) delete voters[k];
    void decryptLabels(state);
    scheduleEndTick();
};

// ── Chargement et temps réel ────────────────────────────────────────────

const load = async () => {
    if (!context) return;
    loading.value = true;
    loadError.value = false;
    try { apply(await context.api.get(props.msg.id)); }
    catch { loadError.value = true; }
    finally { loading.value = false; }
};

let unsubscribe: (() => void) | null = null;
let tick: ReturnType<typeof setInterval> | null = null;
let endTimer: ReturnType<typeof setTimeout> | null = null;

/** Passe à « Terminé » à l'heure dite, sans attendre le serveur. */
const scheduleEndTick = () => {
    if (endTimer) clearTimeout(endTimer);
    endTimer = null;
    const end = poll.value?.endsAt ? new Date(poll.value.endsAt).getTime() : null;
    // setTimeout plafonne à ~24,8 jours : au-delà, la minuterie de chaque minute suffit.
    if (end && end > Date.now() && end - Date.now() < 2 ** 31 - 1) {
        endTimer = setTimeout(() => { now.value = Date.now(); }, end - Date.now() + 50);
    }
};

onMounted(() => {
    if (!context) return;
    void load();
    unsubscribe = context.api.subscribe(props.msg.id, apply, (mine) => { myVotes.value = mine; });
    tick = setInterval(() => { now.value = Date.now(); }, 60000);
});

onUnmounted(() => {
    unsubscribe?.();
    if (tick) clearInterval(tick);
    if (endTimer) clearTimeout(endTimer);
});

// Message remplacé (même composant réutilisé pour un autre id) : on recharge.
watch(() => props.msg.id, (id, prev) => {
    if (!context || id === prev) return;
    unsubscribe?.();
    poll.value = null;
    labels.clear();
    void load();
    unsubscribe = context.api.subscribe(id, apply, (mine) => { myVotes.value = mine; });
});

// ── Actions ─────────────────────────────────────────────────────────────

const run = async (action: () => Promise<PollState>) => {
    if (busy.value) return false;
    busy.value = true;
    try { apply(await action()); return true; }
    catch (e) { toast.show(e instanceof Error ? e.message : 'Action impossible.', 'error'); return false; }
    finally { busy.value = false; }
};

const toggle = (optionId: string) => {
    if (!context || !poll.value || !canVote.value) return;
    const next = nextSelection(myVotes.value, optionId, poll.value.multipleChoice);
    void run(() => context.api.vote(props.msg.id, next));
};

const openOther = () => {
    otherOpen.value = true;
    otherText.value = '';
    nextTick(() => otherInput.value?.focus());
};
const closeOther = () => { otherOpen.value = false; otherText.value = ''; };

const submitOther = async () => {
    const text = otherText.value.trim();
    if (!context || !poll.value || !text) return;
    // Proposition déjà présente : on vote pour elle au lieu d'un doublon.
    const known = new Map([...labels].filter((e): e is [string, string] => typeof e[1] === 'string'));
    const same = findSameLabel(known, text);
    if (same) {
        if (!isMine(same)) toggle(same);
        closeOther();
        return;
    }
    const ok = await run(async () => {
        const encrypted = await context.encryptOption(props.msg, text);
        return context.api.addOption(props.msg.id, { label: encrypted.label, iv: encrypted.iv }, 'keyVersion' in encrypted ? encrypted.keyVersion : undefined);
    });
    if (ok) closeOther();
};

const closePoll = async () => {
    confirmClose.value = false;
    if (!context) return;
    await run(() => context.api.close(props.msg.id));
};

const loadVoters = async (optionId: string) => {
    if (!context || voters[optionId]) return;
    voters[optionId] = undefined;
    try { voters[optionId] = await context.api.voters(props.msg.id, optionId); }
    catch { voters[optionId] = null; }
};

</script>
