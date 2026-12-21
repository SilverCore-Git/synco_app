<template>
    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">
            <div class="mx-auto max-w-5xl space-y-5">

                <!-- La question de l'écran : qu'est-ce qui sort de Synco en ce moment ? -->
                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Liens de partage</h1>
                    <p class="mt-2 text-sm text-(--text2)">
                        <template v-if="!counts">Les liens qui donnent accès à des fichiers de {{ openedOrg?.name || "l'organisation" }}.</template>
                        <template v-else-if="!counts.live">Aucun lien ne donne accès à des fichiers de {{ openedOrg?.name || "l'organisation" }} en ce moment.</template>
                        <template v-else>
                            {{ fmt(counts.live) }} lien{{ counts.live > 1 ? 's donnent' : ' donne' }} accès à des fichiers de {{ openedOrg?.name || "l'organisation" }},
                            {{ counts.public ? `dont ${fmt(counts.public)} ouvert${counts.public > 1 ? 's' : ''} à tous.` : 'aucun ouvert à tous.' }}
                        </template>
                    </p>
                </div>

                <!-- Ce qui demande d'agir : un lien suspendu après trop de mots de passe faux. -->
                <div v-for="s in suspended" :key="s.id" class="lk-alert" role="alert">
                    <span class="lk-alert-ic"><i class="bi bi-shield-exclamation" /></span>
                    <p class="flex-1 min-w-0 text-[13px] leading-relaxed text-(--text)">
                        <b class="font-semibold">{{ s.targetName ?? 'Un fichier' }}</b> est suspendu : trop de mots de passe faux ont été essayés.
                        <span class="text-(--text2)">Lien de {{ s.createdById === user?.id ? 'vous' : $p(s.createdBy.name) }}, bloqué {{ formatRelativeTime(s.suspendedAt!) }}.</span>
                    </p>
                    <div class="flex gap-2 shrink-0">
                        <button type="button" class="lk-alert-btn" @click="openJournal(s)">Journal</button>
                        <button type="button" class="lk-alert-btn lk-alert-btn-danger" @click="askRevoke(s)">Révoquer</button>
                    </div>
                </div>

                <section data-setting="links-list" class="lk-card">
                    <!-- Onglets : les niveaux d'exposition, avec leur nombre. -->
                    <div class="lk-tabs" role="tablist" aria-label="Liens affichés">
                        <button
                            v-for="t in TABS"
                            :key="t.id"
                            type="button"
                            role="tab"
                            class="lk-tab"
                            :class="{ 'lk-tab-on': tab === t.id }"
                            :aria-selected="tab === t.id"
                            @click="tab = t.id"
                        >
                            <i v-if="t.id === 'public'" class="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            {{ t.label }}
                            <span v-if="counts" class="lk-tab-n">{{ fmt(counts[t.count]) }}</span>
                        </button>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 px-5 py-3">
                        <div class="relative flex-1 basis-56 max-w-xs">
                            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" />
                            <label for="links-search" class="sr-only">Rechercher un fichier</label>
                            <input id="links-search" v-model="query" type="search" placeholder="Rechercher un fichier"
                                class="w-full h-9 bg-(--bg) border border-(--border-color) rounded-xl pl-9 pr-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)" />
                        </div>
                        <SelectMenu v-model="space" :options="spaceOptions" aria-label="Espace" />
                        <span v-if="member" class="lk-member">
                            <img :src="member.avatar" alt="" class="w-5 h-5 rounded-full object-cover" />
                            <span class="truncate max-w-36">{{ member.name }}</span>
                            <button type="button" class="text-(--text2) hover:text-(--text) cursor-pointer" aria-label="Retirer le filtre par membre" @click="member = null"><i class="bi bi-x-lg text-xs" /></button>
                        </span>
                        <MemberPicker v-else :exclude="noOne" label="Un membre" @pick="id => member = personOf(id)" />
                        <span class="flex-1" />
                        <SelectMenu v-model="sort" :options="SORTS" align="right" aria-label="Ordre" />
                    </div>

                    <div class="lk-head" aria-hidden="true">
                        <span>Fichier</span><span>Accès</span><span class="text-right">Téléchargements</span><span>{{ tab === 'ended' ? 'État' : 'Expire' }}</span><span />
                    </div>

                    <p v-if="loading && !links.length" class="px-5 py-10 text-center text-sm text-(--text2)">Chargement des liens…</p>
                    <p v-else-if="error && !links.length" class="px-5 py-10 text-center text-sm text-(--text2)">
                        {{ error }} <button type="button" class="underline underline-offset-2 cursor-pointer" @click="reload">Réessayer</button>
                    </p>
                    <p v-else-if="!shown.length && !hasMore" class="px-5 py-10 text-center text-sm text-(--text2)">
                        {{ query.trim() || space || member ? 'Aucun lien ne correspond.' : tab === 'ended' ? 'Aucun lien terminé.' : 'Aucun lien dans cette catégorie.' }}
                    </p>

                    <ul>
                        <ShareLinkRow
                            v-for="link in shown"
                            :key="link.id"
                            :link="link"
                            :org-id="orgId"
                            :menu-open="openMenu === link.id"
                            :menu-up="menuUp"
                            :recipients-open="recipientsOf === link.id"
                            :busy="busy === link.id"
                            @toggle-menu="e => toggleMenu(link.id, e)"
                            @copy="act(() => copy(link))"
                            @sync="act(() => sync(link))"
                            @journal="act(() => openJournal(link))"
                            @revoke="act(() => askRevoke(link))"
                            @recipients="act(() => recipientsOf = recipientsOf === link.id ? null : link.id)"
                            @extend="until => act(() => extend(link, until))"
                            @remove-recipient="(uid, name) => askRemoveRecipient(link, uid, name)"
                            @add-recipients="list => giveAccess(link, list)"
                        />
                    </ul>
                    <div ref="sentinel" aria-hidden="true" class="h-px" />
                </section>
            </div>
        </main>

        <Popup :is-open="!!journalOf" @close="journalOf = null">
            <template #title>Journal des accès</template>
            <p class="text-sm text-(--text2) mb-3">{{ journalOf?.targetName ?? 'Lien' }}</p>
            <p v-if="!journal" class="text-sm text-(--text2)">Chargement…</p>
            <p v-else-if="!journal.length" class="text-sm text-(--text2)">Aucun accès pour l'instant.</p>
            <ul v-else class="space-y-2 max-h-80 overflow-y-auto">
                <li v-for="(e, i) in journal" :key="i" class="flex items-center justify-between gap-4 text-sm">
                    <span class="text-(--text)"><i class="bi mr-2" :class="EVENTS[e.type]?.icon" />{{ EVENTS[e.type]?.label ?? e.type }}<template v-if="e.userId && journalOf"> · {{ nameIn(journalOf, e.userId) }}</template></span>
                    <span class="text-xs text-(--text2) tabular-nums shrink-0">{{ dateTime(e.createdAt) }}</span>
                </li>
            </ul>
            <template #footer>
                <button type="button" class="primary" @click="journalOf = null">Fermer</button>
            </template>
        </Popup>

        <ConfirmDelete
            :show="!!pending"
            :item-name="pending?.itemName ?? ''"
            :title="pending?.title"
            :message="pending?.message"
            :button-text="pending?.button"
            :loading="pendingBusy"
            @cancel="pending = null"
            @confirm="runPending"
        />
    </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { openedOrg, user } from '@/assets/var';
import { formatRelativeTime } from '@/assets/utils/relativeTime';
import { useToast } from '@/composables/useToast';
import useSettingsItem from '@/composables/useSettingsItem';
import Popup from '@/components/Popup.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import MemberPicker from './components/MemberPicker.vue';
import ShareLinkRow from './components/ShareLinkRow.vue';
import { personOf, type DirectoryPerson } from './components/policyMembers';
import { shareLinksApi, type RecipientCandidate, type ShareLinkEvent, type ShareLinkMode, type ShareLinkSummary, type ShareLinksOverview } from '@/services/shareLinks/api';
import { addRecipients, revealLinkUrl, syncLinkItems } from '@/services/shareLinks/manage';

const route = useRoute();
const toast = useToast();
const orgId = computed(() => String(route.params.orgId));
const fmt = (n: number) => n.toLocaleString('fr-FR');
const dateTime = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const { Item: privacyMode } = useSettingsItem('privacyMode', false);
const priv = (name: string) => (privacyMode.value ? name.charAt(0).toUpperCase() : name);
const PAGE_SIZE = 30;

type Tab = 'live' | 'public' | 'password' | 'users' | 'ended';
const TABS: Array<{ id: Tab; label: string; count: keyof ShareLinksOverview['counts'] }> = [
    { id: 'live', label: 'Actifs', count: 'live' },
    { id: 'public', label: 'Publics', count: 'public' },
    { id: 'password', label: 'Mot de passe', count: 'password' },
    { id: 'users', label: 'Utilisateurs Synco', count: 'users' },
    { id: 'ended', label: 'Terminés', count: 'ended' },
];
const TAB_MODE: Partial<Record<Tab, ShareLinkMode>> = { public: 'PUBLIC', password: 'PASSWORD', users: 'USERS' };
const SORTS: Array<{ value: 'expires' | 'created'; label: string }> = [
    { value: 'expires', label: 'Expire bientôt d\'abord' },
    { value: 'created', label: 'Plus récents d\'abord' },
];
const EVENTS: Record<string, { label: string; icon: string }> = {
    OPEN: { label: 'Ouvert', icon: 'bi-eye' },
    DOWNLOAD: { label: 'Fichier téléchargé', icon: 'bi-download' },
    AUTH_FAILED: { label: 'Mot de passe faux', icon: 'bi-x-octagon text-red-500' },
    SUSPENDED: { label: 'Suspendu après trop de tentatives', icon: 'bi-pause-circle text-red-500' },
    REVOKED: { label: 'Révoqué', icon: 'bi-slash-circle' },
};

// ---------- Filtres ----------

const tab = ref<Tab>('live');
const query = ref('');
const space = ref('');
const member = ref<DirectoryPerson | null>(null);
const sort = ref<'expires' | 'created'>('expires');
const noOne: ReadonlySet<string> = new Set();
const spaceOptions = computed(() => [{ value: '', label: 'Tous les espaces' }, ...(openedOrg.value?.spaces ?? []).map(s => ({ value: s.id, label: s.name }))]);

// ---------- Données ----------

const counts = ref<ShareLinksOverview['counts'] | null>(null);
const suspended = ref<ShareLinkSummary[]>([]);
const links = ref<ShareLinkSummary[]>([]);
const next = ref<string | null>(null);
const loading = ref(true);
const error = ref('');
/** API antérieure à synco_api 80a8d6f : liste entière (500 au plus), comptée, filtrée et triée ici. */
const legacy = ref(false);
const legacyShown = ref(PAGE_SIZE);

const matches = (l: ShareLinkSummary) => {
    const live = l.live;
    if (tab.value === 'ended' ? live : !live) return false;
    if (TAB_MODE[tab.value] && l.mode !== TAB_MODE[tab.value]) return false;
    if (space.value && l.workspaceId !== space.value) return false;
    if (member.value && l.createdById !== member.value.userId) return false;
    const q = query.value.trim().toLowerCase();
    return !q || (l.targetName ?? '').toLowerCase().includes(q);
};
const legacyFiltered = computed(() => {
    const list = links.value.filter(matches);
    return sort.value === 'expires' ? [...list].sort((a, b) => +new Date(a.expiresAt) - +new Date(b.expiresAt)) : list;
});
const shown = computed(() => (legacy.value ? legacyFiltered.value.slice(0, legacyShown.value) : links.value));
const hasMore = computed(() => (legacy.value ? legacyShown.value < legacyFiltered.value.length : !!next.value));

const legacyCounts = (list: ShareLinkSummary[]) => {
    const live = list.filter(l => l.live);
    return { live: live.length, users: live.filter(l => l.mode === 'USERS').length, password: live.filter(l => l.mode === 'PASSWORD').length, public: live.filter(l => l.mode === 'PUBLIC').length, ended: list.length - live.length };
};

async function loadOverview() {
    if (legacy.value) return;
    try {
        const o = await shareLinksApi.overview(orgId.value);
        counts.value = o.counts;
        suspended.value = o.suspended;
    } catch { /* ancienne API : compté à partir de la liste entière */ }
}

let generation = 0;
async function fetchPage(cursor?: string) {
    const mine = ++generation;
    loading.value = true;
    error.value = '';
    try {
        if (!legacy.value) {
            try {
                const page = await shareLinksApi.listPage(orgId.value, {
                    limit: PAGE_SIZE, cursor,
                    state: tab.value === 'ended' ? 'ended' : 'live',
                    mode: TAB_MODE[tab.value],
                    workspaceId: space.value || undefined,
                    createdBy: member.value?.userId,
                    sort: tab.value === 'ended' ? 'created' : sort.value,
                    q: query.value.trim() || undefined,
                });
                if (mine !== generation) return;
                links.value = cursor ? [...links.value, ...page.items] : page.items;
                next.value = page.next;
                return;
            } catch {
                if (mine !== generation) return;
                legacy.value = true;
            }
        }
        const all = await shareLinksApi.list(orgId.value, { scope: 'all' });
        if (mine !== generation) return;
        links.value = all;
        next.value = null;
        counts.value = legacyCounts(all);
        suspended.value = all.filter(l => l.suspendedAt && !l.revokedAt).slice(0, 3);
    } catch (e) {
        if (mine === generation) error.value = e instanceof Error ? e.message : 'Les liens n\'ont pas pu être chargés.';
    } finally {
        if (mine === generation) loading.value = false;
        void nextTick(maybeLoadMore);
    }
}
function reload() {
    next.value = null;
    legacyShown.value = PAGE_SIZE;
    openMenu.value = null;
    void loadOverview();
    return fetchPage();
}

let queryTimer: ReturnType<typeof setTimeout> | undefined;
watch([tab, space, member, sort], () => { if (legacy.value) legacyShown.value = PAGE_SIZE; else { next.value = null; void fetchPage(); } });
watch(query, () => {
    if (legacy.value) { legacyShown.value = PAGE_SIZE; return; }
    clearTimeout(queryTimer);
    queryTimer = setTimeout(() => { next.value = null; void fetchPage(); }, 300);
});
watch(orgId, () => { legacy.value = false; void reload(); });

// ---------- Chargement progressif (défilement de la page) ----------

const sentinel = ref<HTMLElement | null>(null);
function maybeLoadMore() {
    const end = sentinel.value;
    if (!end || !hasMore.value || loading.value) return;
    if (end.getBoundingClientRect().top > window.innerHeight + 400) return;
    if (legacy.value) legacyShown.value += PAGE_SIZE;
    else if (next.value) void fetchPage(next.value);
}
let observer: IntersectionObserver | null = null;
onMounted(() => {
    void reload();
    observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) maybeLoadMore(); }, { rootMargin: '0px 0px 400px 0px' });
    if (sentinel.value) observer.observe(sentinel.value);
    document.addEventListener('click', closeMenuOutside);
    document.addEventListener('keydown', closeMenuOnEscape);
});
onBeforeUnmount(() => {
    observer?.disconnect();
    clearTimeout(queryTimer);
    document.removeEventListener('click', closeMenuOutside);
    document.removeEventListener('keydown', closeMenuOnEscape);
});
watch(legacyShown, () => { void nextTick(maybeLoadMore); });

// ---------- Menu ⋯ ----------

const openMenu = ref<string | null>(null);
const menuUp = ref(false);
function toggleMenu(id: string, e: MouseEvent) {
    if (openMenu.value === id) { openMenu.value = null; return; }
    menuUp.value = (e.currentTarget as HTMLElement).getBoundingClientRect().top > window.innerHeight * 0.55;
    openMenu.value = id;
}
const closeMenuOutside = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-link-menu]')) openMenu.value = null; };
const closeMenuOnEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') openMenu.value = null; };
const act = (fn: () => unknown) => { openMenu.value = null; void fn(); };

// ---------- Actions ----------

const busy = ref<string | null>(null);
const recipientsOf = ref<string | null>(null);

async function copy(link: ShareLinkSummary) {
    try {
        await navigator.clipboard.writeText(await revealLinkUrl(link));
        toast.show(link.mode === 'PASSWORD' ? 'Lien copié (le mot de passe n\'est pas inclus).' : 'Lien copié.', 'success');
    } catch (e) {
        toast.show(e instanceof Error ? e.message : 'Le lien n\'a pas pu être copié.', 'error');
    }
}

async function sync(link: ShareLinkSummary) {
    busy.value = link.id;
    try {
        const { updated, removed, failed } = await syncLinkItems(orgId.value, link);
        toast.show(updated || removed ? `Lien mis à jour : ${updated} fichier${updated > 1 ? 's' : ''} rafraîchi${updated > 1 ? 's' : ''}, ${removed} retiré${removed > 1 ? 's' : ''}.` : 'Le lien était déjà à jour.', failed.length ? 'warning' : 'success', 4000);
        void reload();
    } catch (e) {
        toast.show(e instanceof Error ? e.message : 'La mise à jour n\'a pas abouti.', 'error');
    } finally {
        busy.value = null;
    }
}

async function extend(link: ShareLinkSummary, until: Date) {
    try {
        await shareLinksApi.update(orgId.value, link.id, { expiresAt: until.toISOString() });
        toast.show(`Lien prolongé jusqu'au ${until.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`, 'success');
        const i = links.value.findIndex(l => l.id === link.id);
        if (i >= 0) links.value[i] = { ...links.value[i]!, expiresAt: until.toISOString() };
    } catch (e) {
        toast.show(e instanceof Error ? e.message : 'Le lien n\'a pas pu être prolongé.', 'error');
    }
}

async function giveAccess(link: ShareLinkSummary, list: RecipientCandidate[]) {
    busy.value = link.id;
    try {
        await addRecipients(orgId.value, link, list);
        toast.show('Accès donné. Les destinataires ont été prévenus.', 'success');
        recipientsOf.value = null;
        void reload();
    } catch (e) {
        toast.show(e instanceof Error ? e.message : 'L\'accès n\'a pas pu être donné.', 'error');
    } finally {
        busy.value = null;
    }
}

const journalOf = ref<ShareLinkSummary | null>(null);
const journal = ref<ShareLinkEvent[] | null>(null);
async function openJournal(link: ShareLinkSummary) {
    journalOf.value = link;
    journal.value = null;
    try {
        journal.value = (await shareLinksApi.get(orgId.value, link.id)).events;
    } catch {
        journal.value = [];
    }
}
const nameIn = (link: ShareLinkSummary, userId: string) =>
    priv(link.recipients.find(r => r.userId === userId)?.name ?? (link.createdBy.id === userId ? link.createdBy.name : 'Utilisateur'));

// Confirmations : jamais confirm() natif.
const pending = ref<{ title: string; message: string; itemName: string; button: string; run: () => Promise<unknown>; done: string } | null>(null);
const pendingBusy = ref(false);
function askRevoke(link: ShareLinkSummary) {
    pending.value = {
        title: 'Révoquer ce lien ?',
        message: 'Plus personne ne pourra l\'ouvrir, et les téléchargements en cours seront interrompus. C\'est définitif.',
        itemName: link.targetName ?? 'ce lien',
        button: 'Révoquer',
        run: () => shareLinksApi.revoke(orgId.value, link.id),
        done: 'Lien révoqué.',
    };
}
function askRemoveRecipient(link: ShareLinkSummary, userId: string, name: string) {
    pending.value = {
        title: `Retirer l'accès de ${priv(name)} ?`,
        message: 'Cette personne ne pourra plus ouvrir le lien, et un téléchargement en cours sera interrompu.',
        itemName: priv(name),
        button: 'Retirer',
        run: () => shareLinksApi.update(orgId.value, link.id, { recipients: { remove: [userId] } }),
        done: 'Accès retiré.',
    };
}
async function runPending() {
    const p = pending.value;
    if (!p) return;
    pendingBusy.value = true;
    try {
        await p.run();
        toast.show(p.done, 'success');
        void reload();
    } catch (e) {
        toast.show(e instanceof Error ? e.message : 'L\'action n\'a pas abouti.', 'error');
    } finally {
        pendingBusy.value = false;
        pending.value = null;
    }
}
</script>

<style scoped>
/* Même surface que les autres cartes des paramètres (dash-card de l'accueil) ; pas d'overflow: hidden (menu ⋯). */
.lk-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); }
.lk-alert { display: flex; flex-wrap: wrap; align-items: center; gap: 0.875rem; padding: 0.875rem 1.125rem; border-radius: 0.875rem; background: rgb(239 68 68 / 0.08); border: 1px solid rgb(239 68 68 / 0.28); }
.lk-alert-ic { width: 2.125rem; height: 2.125rem; border-radius: 0.625rem; display: grid; place-items: center; font-size: 1rem; color: #ef4444; background: rgb(239 68 68 / 0.15); flex-shrink: 0; }
.lk-alert-btn { height: 2rem; padding: 0 0.875rem; border-radius: 0.625rem; font-size: 0.8125rem; font-weight: 500; color: var(--text); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); cursor: pointer; }
.lk-alert-btn:hover { background: color-mix(in srgb, var(--text) 10%, transparent); }
.lk-alert-btn-danger { color: #ef4444; border-color: transparent; background: rgb(239 68 68 / 0.12); }
.lk-alert-btn-danger:hover { background: rgb(239 68 68 / 0.2); }
.lk-tabs { display: flex; gap: 1.5rem; padding: 0 1.25rem; border-bottom: 1px solid var(--border-color); overflow-x: auto; scrollbar-width: none; }
.lk-tab { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.875rem; margin-bottom: -1px; border-bottom: 2px solid transparent; font-size: 0.8125rem; font-weight: 500; color: var(--text2); white-space: nowrap; cursor: pointer; }
.lk-tab:hover { color: var(--text); }
.lk-tab-on { color: var(--text); border-bottom-color: var(--primary); }
.lk-tab-n { font-size: 0.6875rem; font-weight: 600; padding: 0.0625rem 0.4375rem; border-radius: 999px; background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text2); font-variant-numeric: tabular-nums; }
.lk-tab-on .lk-tab-n { background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); }
.lk-member { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 0.625rem 0 0.375rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.lk-head { display: none; }
@media (min-width: 900px) {
    .lk-head {
        display: grid;
        grid-template-columns: minmax(0, 2.3fr) minmax(0, 1.5fr) 6.5rem 7rem 2.5rem;
        gap: 1rem;
        padding: 0.5rem 1.25rem;
        font-size: 0.75rem;
        color: var(--text2);
        border-top: 1px solid var(--border-color);
        border-bottom: 1px solid var(--border-color);
    }
}
</style>
