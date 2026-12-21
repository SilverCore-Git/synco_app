<template>
    <div class="flex flex-col h-full w-full overflow-hidden text-(--text)" :class="spaceId ? 'bg-(--bg)' : 'bg-(--bg3)'">
        <main ref="scroller" class="flex-1 overflow-y-auto" :class="spaceId ? 'p-4 sm:p-6' : 'p-4 sm:p-6 lg:p-10'">
            <div class="mx-auto max-w-5xl space-y-5">

                <!-- La question de l'écran : qui poste dans nos salons, et qui ne passe plus ? -->
                <div class="flex flex-wrap items-start gap-x-6 gap-y-3">
                    <div class="flex-1 min-w-60">
                        <h1 class="text-2xl font-bold text-(--text)">Webhooks</h1>
                        <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                    </div>
                    <button
                        type="button"
                        class="primary flex items-center gap-2 shrink-0"
                        :disabled="!scopeSpaces.length"
                        data-setting="webhooks-create"
                        @click="showCreate = true"
                    >
                        <i class="bi bi-plus-lg" />Nouveau webhook
                    </button>
                </div>

                <!-- Ce qui demande d'agir : un webhook dont les envois sont refusés depuis son dernier message reçu. -->
                <div v-for="w in failing.slice(0, 3)" :key="w.id" class="wh-alert" role="alert">
                    <span class="wh-alert-ic"><i class="bi bi-exclamation-octagon" /></span>
                    <p class="flex-1 min-w-0 text-[13px] leading-relaxed text-(--text)">
                        <b class="font-semibold">{{ w.name }}</b> ne poste plus{{ channelNameOf(w) ? ` dans #${channelNameOf(w)}` : '' }} :
                        {{ fmt(w.refusals!.count) }} envoi{{ w.refusals!.count > 1 ? 's' : '' }} refusé{{ w.refusals!.count > 1 ? 's' : '' }}
                        en {{ refusalWindowDays }} jours, le dernier {{ relative(w.refusals!.lastAt) }} ({{ REFUSAL_TEXT[w.refusals!.lastReason].what }}).
                        <span class="text-(--text2)">{{ REFUSAL_TEXT[w.refusals!.lastReason].why }}</span>
                    </p>
                    <div class="flex gap-2 shrink-0">
                        <button type="button" class="wh-alert-btn" @click="openFromAlert(w)">Ouvrir</button>
                        <button
                            v-if="isCreator(w) && w.refusals!.lastReason === 'signature_missing'"
                            type="button"
                            class="wh-alert-btn"
                            :disabled="busyId === w.id"
                            @click="dropSignature(w)"
                        >
                            Ne plus exiger la signature
                        </button>
                    </div>
                </div>
                <p v-if="failing.length > 3" class="text-xs text-(--text2) -mt-2">
                    Et {{ failing.length - 3 }} autre{{ failing.length - 3 > 1 ? 's' : '' }} : onglet Tous, état « Refusé ».
                </p>

                <section data-setting="webhooks-list" class="wh-card">
                    <!-- Onglets : les états de la liste, avec leur nombre (dans le filtre courant). -->
                    <div class="wh-tabs" role="tablist" aria-label="Webhooks affichés">
                        <button
                            v-for="t in TABS"
                            :key="t.id"
                            type="button"
                            role="tab"
                            class="wh-tab"
                            :class="{ 'wh-tab-on': tab === t.id }"
                            :aria-selected="tab === t.id"
                            @click="tab = t.id"
                        >
                            {{ t.label }}
                            <span class="wh-tab-n">{{ fmt(tabCounts[t.id]) }}</span>
                        </button>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 px-5 py-3">
                        <div class="relative flex-1 basis-56 max-w-xs">
                            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" />
                            <label :for="`wh-search-${scopeKey}`" class="sr-only">Rechercher un webhook</label>
                            <input
                                :id="`wh-search-${scopeKey}`"
                                v-model="query"
                                type="search"
                                placeholder="Rechercher un webhook"
                                class="w-full h-9 bg-(--bg) border border-(--border-color) rounded-xl pl-9 pr-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)"
                            />
                        </div>
                        <SpacePicker v-if="isMultiSpace" v-model="space" :spaces="scopeSpaces" />
                        <span class="flex-1" />
                        <span class="text-xs text-(--text2) tabular-nums">{{ fmt(visible.length) }} webhook{{ visible.length > 1 ? 's' : '' }} · dernier message d'abord</span>
                    </div>

                    <div class="wh-head" aria-hidden="true">
                        <span>Webhook</span><span>Poste dans</span><span>État</span><span class="text-right">Messages</span><span>Dernier message</span><span />
                    </div>

                    <p v-if="!loaded" class="wh-empty">Chargement des webhooks…</p>
                    <p v-else-if="loadError" class="wh-empty">
                        {{ loadError }} <button type="button" class="underline underline-offset-2 cursor-pointer" @click="reload">Réessayer</button>
                    </p>
                    <p v-else-if="!webhooks.length" class="wh-empty">
                        Aucun webhook. Créez-en un pour qu'un outil extérieur (GitHub, Grafana, un script) poste dans un salon.
                    </p>
                    <p v-else-if="!visible.length" class="wh-empty">
                        {{ query.trim() || space ? 'Aucun webhook ne correspond.' : 'Aucun webhook dans cette catégorie.' }}
                    </p>

                    <ul>
                        <WebhookRow
                            v-for="w in shown"
                            :key="w.id"
                            :ref="el => setRowEl(w.id, el)"
                            :webhook="w"
                            :state="webhookState(w)"
                            :open="openId === w.id"
                            :channel-name="channelNameOf(w)"
                            :space="spaceOf(w)"
                            :show-space="isMultiSpace"
                            :creator-label="creatorLabel(w)"
                            :creator-avatar="creatorAvatar(w)"
                            @toggle="toggle(w)"
                        >
                            <WebhookDetails
                                :ref="el => setDetails(w.id, el)"
                                :webhook="w"
                                :channels="channelsOf(w.spaceId)"
                                :is-creator="isCreator(w)"
                                :creator-name="creatorName(w)"
                                :space-name="isMultiSpace ? spaceOf(w)?.name : undefined"
                                :fresh-secret="freshSecrets[w.id] ?? null"
                                :refusal-window-days="refusalWindowDays"
                                @regenerate="regenerating = w"
                                @delete="deleting = w"
                            />
                        </WebhookRow>
                    </ul>
                    <div ref="sentinel" aria-hidden="true" class="h-px" />
                </section>
            </div>
        </main>

        <WebhookCreate
            v-if="showCreate"
            :spaces="scopeSpaces"
            :channels-by-space="channelsBySpace"
            :initial-space-id="space"
            @close="showCreate = false"
            @created="onCreated"
        />

        <ConfirmDelete
            :show="!!deleting"
            item-type="le webhook"
            :item-name="deleting?.name ?? ''"
            :loading="busyId === deleting?.id"
            extra-warning="L'adresse d'envoi cessera de fonctionner immédiatement et l'historique des appels sera supprimé."
            @cancel="deleting = null"
            @confirm="confirmDelete"
        />

        <ConfirmDelete
            :show="!!regenerating"
            item-type="l'adresse"
            :item-name="regenerating?.name ?? ''"
            title="Remplacer l'adresse et le secret ?"
            message="L'adresse et le secret actuels cessent aussitôt de fonctionner : l'outil qui s'en sert ne pourra plus poster tant que vous ne lui aurez pas donné les nouveaux, affichés juste après."
            button-text="Remplacer"
            :loading="busyId === regenerating?.id"
            @cancel="regenerating = null"
            @confirm="confirmRegenerate"
        />

        <SaveUpdateOverlay
            :show="!!openDetails?.dirty"
            :saving="saving"
            :message="openDetails?.problem ?? null"
            :attention="attention"
            :teleport="!spaceId"
            @close="openDetails?.reset()"
            @save="saveOpen"
        />
    </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, watch, type ComponentPublicInstance } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SpacePicker from '@/components/common/SpacePicker.vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { useWebhooks } from '@/composables/useWebhooks';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import useSettingsItem from '@/composables/useSettingsItem';
import WebhookCreate from './WebhookCreate.vue';
import WebhookDetails from './WebhookDetails.vue';
import WebhookRow from './WebhookRow.vue';
import { personOf } from './policyMembers';
import { REFUSAL_TEXT, byLastMessage, isFailing, webhookState } from './webhookStatus';
import type { Webhook, WebhookScopeSpace, WebhookTargetChannel } from '@/types/webhooks';

// Deux points d'entrée, qui ne diffèrent que par leur périmètre : Paramètres › Webhooks de l'organisation
// (`orgId`, tous ses espaces) et l'onglet Webhooks de la fenêtre Paramètres d'un espace (`spaceId`).
const props = defineProps<{ spaceId?: string; orgId?: string }>();

const {
    webhooks, listWebhooks, listOrgWebhooks, getWebhook, updateWebhook, deleteWebhook, regenerateWebhookToken,
    getSpaceChannels, replaceInState,
} = useWebhooks();
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const fmt = (n: number) => n.toLocaleString('fr-FR');
const relative = (d: string | Date) => formatRelativeTime(d);
const PAGE_SIZE = 40;

// ---------- Périmètre ----------

const scopeKey = computed(() => props.spaceId ?? props.orgId ?? '');
const scopeSpaces = computed<Array<WebhookScopeSpace & { logo?: string | null }>>(() => {
    const spaces = openedOrg.value?.spaces ?? [];
    if (props.spaceId) {
        const s = spaces.find(x => x.id === props.spaceId);
        return [{ id: props.spaceId, name: s?.name || 'Cet espace', logo: s?.logo ?? null }];
    }
    return spaces.map(s => ({ id: s.id, name: s.name, logo: s.logo ?? null }));
});
const isMultiSpace = computed(() => scopeSpaces.value.length > 1);
const spaceOf = (w: Webhook) => scopeSpaces.value.find(s => s.id === w.spaceId) ?? null;

// Salons par espace, tirés du store local (openedOrg, alimenté par le WebSocket).
const channelsBySpace = ref<Record<string, WebhookTargetChannel[]>>({});
const channelsOf = (spaceId?: string) => (spaceId && channelsBySpace.value[spaceId]) || [];
const channelNameOf = (w: Webhook) => {
    const id = w.targetChannelId || w.defaultThreadId;
    return channelsOf(w.spaceId).find(c => c.id === id)?.name ?? '';
};
const loadChannels = async () => {
    const entries = await Promise.all(scopeSpaces.value.map(async s => [s.id, (await getSpaceChannels(s.id)) || []] as const));
    channelsBySpace.value = Object.fromEntries(entries);
};
watch(() => scopeSpaces.value.map(s => s.id).join(','), loadChannels);

// ---------- Personnes ----------

const meId = computed(() => user.value?.id);
const isCreator = (w: Webhook) => w.creatorId === meId.value;
const creatorPerson = (w: Webhook) => {
    if (w.creator) return { name: w.creator.name, avatar: w.creator.avatarUrl || defaultAvatar(priv(w.creator.name)) };
    const p = personOf(w.creatorId);
    return { name: p.name, avatar: p.avatar };
};
const creatorName = (w: Webhook) => priv(creatorPerson(w).name);
const creatorLabel = (w: Webhook) => (isCreator(w) ? 'Vous' : priv(creatorPerson(w).name.split(/\s+/)[0] || creatorPerson(w).name));
const creatorAvatar = (w: Webhook) => (privacyMode.value ? defaultAvatar(creatorName(w)) : creatorPerson(w).avatar);

// ---------- Chargement ----------

const loaded = ref(false);
const loadError = ref('');
/** Fenêtre des refus rendue par l'API ; 0 avec une API antérieure à synco_api 498ff8e (pas de refus). */
const refusalWindowDays = ref(0);

const reload = async () => {
    loadError.value = '';
    const result = props.spaceId
        ? await listWebhooks(props.spaceId, { summary: true })
        : props.orgId ? await listOrgWebhooks(props.orgId, { summary: true }) : null;
    if (!result?.success) loadError.value = 'Impossible de charger les webhooks.';
    refusalWindowDays.value = result?.refusalWindowDays ?? 0;
    loaded.value = true;
};

const loadScope = async () => {
    loaded.value = false;
    webhooks.value = [];
    openId.value = null;
    await Promise.all([loadChannels(), reload()]);
};
onMounted(loadScope);
watch(() => [props.spaceId, props.orgId], loadScope);

// ---------- Filtres ----------

type Tab = 'all' | 'active' | 'paused' | 'mine';
const TABS: Array<{ id: Tab; label: string }> = [
    { id: 'all', label: 'Tous' },
    { id: 'active', label: 'Actifs' },
    { id: 'paused', label: 'En pause' },
    { id: 'mine', label: 'Les miens' },
];
const tab = ref<Tab>('all');
const query = ref('');
const space = ref<string | null>(null);

const fold = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Recherche et espace ; les onglets comptent dans ce filtre. */
const filtered = computed(() => {
    const q = fold(query.value.trim());
    return webhooks.value
        .filter(w => !space.value || w.spaceId === space.value)
        .filter(w => !q || fold(w.name).includes(q) || fold(w.description ?? '').includes(q) || fold(channelNameOf(w)).includes(q))
        .sort(byLastMessage);
});
const inTab = (w: Webhook, t: Tab) => (t === 'all' ? true : t === 'active' ? w.isActive : t === 'paused' ? !w.isActive : isCreator(w));
const tabCounts = computed(() => Object.fromEntries(TABS.map(t => [t.id, filtered.value.filter(w => inTab(w, t.id)).length])) as Record<Tab, number>);
const visible = computed(() => filtered.value.filter(w => inTab(w, tab.value)));

const failing = computed(() => webhooks.value.filter(isFailing).sort(byLastMessage));

const headline = computed(() => {
    const n = webhooks.value.length;
    const where = props.spaceId ? 'cet espace' : (openedOrg.value?.name || "l'organisation");
    if (!loaded.value) return `Les outils extérieurs qui postent dans les salons de ${where}.`;
    if (!n) return `Aucun webhook ne poste dans les salons de ${where} pour l'instant.`;
    const k = failing.value.length;
    const base = `${fmt(n)} webhook${n > 1 ? 's postent' : ' poste'} dans les salons de ${where}`;
    if (!k) return `${base}.`;
    return `${base} ; ${k > 1 ? `${k} voient leurs envois refusés` : 'l\'un voit ses envois refusés'}.`;
});

// Affichage progressif : PAGE_SIZE rangées, puis la suite quand on approche du bas.
const pageCount = ref(1);
const shown = computed(() => visible.value.slice(0, pageCount.value * PAGE_SIZE));
watch([tab, query, space], () => { pageCount.value = 1; });
const scroller = ref<HTMLElement | null>(null);
const sentinel = ref<HTMLElement | null>(null);
let observer: IntersectionObserver | null = null;
onMounted(() => {
    observer = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting) && shown.value.length < visible.value.length) pageCount.value++;
    }, { root: scroller.value, rootMargin: '400px' });
    if (sentinel.value) observer.observe(sentinel.value);
});
onBeforeUnmount(() => observer?.disconnect());

// ---------- Rangée dépliée ----------

const openId = ref<string | null>(null);
/** Secret rendu par la création ou un remplacement : montré dans la ligne Secret tant que la rangée reste ouverte. */
const freshSecrets = reactive<Record<string, string>>({});
/** La fiche de la rangée ouverte (une seule à la fois) : son formulaire pilote la barre d'enregistrement. */
const detailsById = shallowReactive(new Map<string, InstanceType<typeof WebhookDetails>>());
const setDetails = (id: string, el: Element | ComponentPublicInstance | null) => {
    if (el) detailsById.set(id, el as InstanceType<typeof WebhookDetails>);
    else detailsById.delete(id);
};
const openDetails = computed(() => (openId.value ? detailsById.get(openId.value) ?? null : null));
const rowEls = new Map<string, HTMLElement>();
const setRowEl = (id: string, el: Element | ComponentPublicInstance | null) => {
    const node = el && '$el' in el ? (el.$el as HTMLElement) : (el as HTMLElement | null);
    if (node) rowEls.set(id, node); else rowEls.delete(id);
};

// Le garde de sortie ne vaut que pour la page de l'organisation (une route) ; la fenêtre d'un espace n'en est pas une.
const guard = props.orgId ? useUnsavedChanges(() => !!openDetails.value?.dirty) : null;
const nudges = ref(0);
const attention = computed(() => nudges.value + (guard?.attention.value ?? 0));

/** Le lecteur obtient l'adresse complète (au créateur seulement) et la clé publique par la lecture détaillée. */
const refresh = async (w: Webhook) => {
    const result = await getWebhook(w.id);
    if (result?.success && result.webhook) replaceInState(result.webhook);
};

const open = async (w: Webhook) => {
    if (openDetails.value?.dirty) {
        nudges.value++;
        return false;
    }
    if (openId.value) delete freshSecrets[openId.value];
    openId.value = w.id;
    void refresh(w);
    return true;
};
const toggle = (w: Webhook) => {
    if (openId.value !== w.id) return void open(w);
    if (openDetails.value?.dirty) { nudges.value++; return; }
    delete freshSecrets[w.id];
    openId.value = null;
};

const openFromAlert = async (w: Webhook) => {
    tab.value = 'all';
    query.value = '';
    space.value = null;
    if (openId.value !== w.id && !(await open(w))) return;
    const index = visible.value.findIndex(x => x.id === w.id);
    if (index >= shown.value.length) pageCount.value = Math.ceil((index + 1) / PAGE_SIZE);
    await nextTick();
    rowEls.get(w.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};

const saving = ref(false);
const saveOpen = async () => {
    if (!openDetails.value || saving.value) return;
    saving.value = true;
    try {
        await openDetails.value.save();
    } finally {
        saving.value = false;
    }
};

// ---------- Actions ----------

const busyId = ref<string | null>(null);

const dropSignature = async (w: Webhook) => {
    busyId.value = w.id;
    try {
        await updateWebhook(w.id, { requireSignature: false });
    } finally {
        busyId.value = null;
    }
};

const deleting = ref<Webhook | null>(null);
const confirmDelete = async () => {
    const w = deleting.value;
    if (!w) return;
    busyId.value = w.id;
    const ok = await deleteWebhook(w.id);
    busyId.value = null;
    if (!ok) return;
    if (openId.value === w.id) openId.value = null;
    delete freshSecrets[w.id];
    deleting.value = null;
};

const regenerating = ref<Webhook | null>(null);
const confirmRegenerate = async () => {
    const w = regenerating.value;
    if (!w) return;
    busyId.value = w.id;
    const result = await regenerateWebhookToken(w.id);
    busyId.value = null;
    if (result?.success && result.webhook?.secret) freshSecrets[w.id] = result.webhook.secret;
    regenerating.value = null;
};

const showCreate = ref(false);
const onCreated = (w: Webhook) => {
    showCreate.value = false;
    tab.value = 'all';
    query.value = '';
    // `createWebhook` l'a déjà ajouté au state, avec son adresse complète.
    if (w.secret && w.secret !== '***') freshSecrets[w.id] = w.secret;
    openId.value = w.id;
    void nextTick(() => rowEls.get(w.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
};

</script>

<style scoped>
/* Même surface que les autres cartes des paramètres ; pas d'overflow: hidden (listes déroulantes dedans). */
.wh-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); container-type: inline-size; container-name: wh; }
.wh-alert { display: flex; flex-wrap: wrap; align-items: center; gap: 0.875rem; padding: 0.875rem 1.125rem; border-radius: 0.875rem; background: rgb(239 68 68 / 0.08); border: 1px solid rgb(239 68 68 / 0.28); }
.wh-alert-ic { width: 2.125rem; height: 2.125rem; border-radius: 0.625rem; display: grid; place-items: center; font-size: 1rem; color: #ef4444; background: rgb(239 68 68 / 0.15); flex-shrink: 0; }
.wh-alert-btn { height: 2rem; padding: 0 0.875rem; border-radius: 0.625rem; font-size: 0.8125rem; font-weight: 500; color: var(--text); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); cursor: pointer; white-space: nowrap; }
.wh-alert-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 10%, transparent); }
.wh-tabs { display: flex; gap: 1.5rem; padding: 0 1.25rem; border-bottom: 1px solid var(--border-color); overflow-x: auto; scrollbar-width: none; }
.wh-tab { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.875rem; margin-bottom: -1px; border-bottom: 2px solid transparent; font-size: 0.8125rem; font-weight: 500; color: var(--text2); white-space: nowrap; cursor: pointer; }
.wh-tab:hover { color: var(--text); }
.wh-tab-on { color: var(--text); border-bottom-color: var(--primary); }
.wh-tab-n { font-size: 0.6875rem; font-weight: 600; padding: 0.0625rem 0.4375rem; border-radius: 999px; background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text2); font-variant-numeric: tabular-nums; }
.wh-tab-on .wh-tab-n { background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); }
.wh-empty { padding: 2.5rem 1.25rem; text-align: center; font-size: 0.875rem; color: var(--text2); border-top: 1px solid var(--border-color); }
.wh-head { display: none; }
@container wh (min-width: 860px) {
    .wh-head {
        display: grid;
        grid-template-columns: minmax(0, 2.2fr) minmax(0, 1.7fr) 5.75rem 5.25rem 7.375rem 2.5rem;
        gap: 1rem;
        padding: 0.5rem 1.25rem;
        font-size: 0.75rem;
        color: var(--text2);
        border-top: 1px solid var(--border-color);
    }
}
</style>
