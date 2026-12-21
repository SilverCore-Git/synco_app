<template>
    <!-- Les IA branchées par les membres : qui, quoi, depuis quand ; bloquer depuis le menu ⋯. Jamais la clé. -->
    <div data-setting="ai-members-providers" class="set-list">

        <div class="flex flex-wrap items-center gap-2 px-5 py-3">
            <SelectMenu v-model="kindFilter" :options="kindOptions" aria-label="Filtrer par type" />
            <span v-if="memberFilter" class="member-chip">
                <img :src="memberFilter.avatar" alt="" class="w-6 h-6 rounded-full object-cover" />
                <span class="truncate max-w-40">{{ $p(memberFilter.name) }}</span>
                <button type="button" class="text-(--text2) hover:text-(--text) cursor-pointer" aria-label="Retirer le filtre par membre" @click="clearMember"><i class="bi bi-x-lg text-xs" /></button>
            </span>
            <MemberPicker v-else :exclude="noOne" label="Filtrer par membre" @pick="pickMember" />
            <span class="ml-auto text-[13px] text-(--text2) tabular-nums" aria-live="polite">
                <template v-if="rows.length">{{ rows.length }}{{ next ? '+' : '' }} {{ kindFilter || memberFilter ? 'pour ce filtre' : 'en tout' }}</template>
            </span>
        </div>

        <div v-if="error" class="flex items-center gap-3 px-5 py-4" role="alert">
            <p class="flex-1 text-sm text-(--text)">La liste n'a pas pu être chargée.</p>
            <button type="button" class="set-btn" @click="reload">Réessayer</button>
        </div>
        <div v-else-if="loading && !rows.length" aria-busy="true">
            <div v-for="n in 3" :key="n" class="h-12 mx-5 my-2 rounded-xl bg-(--text)/5" :class="{ 'animate-pulse': animationsEnabled }" />
        </div>
        <p v-else-if="!rows.length" class="px-5 py-5 text-sm text-(--text2)">
            Aucun fournisseur privé{{ kindFilter || memberFilter ? ' pour ce filtre' : " pour l'instant" }}.
        </p>

        <div v-for="r in rows" :key="r.id" class="pp-row">
            <img :src="personOf(r.userId).avatar" alt="" class="w-8 h-8 rounded-full object-cover" />
            <div class="min-w-0">
                <p class="flex items-center gap-2 min-w-0 text-sm font-semibold text-(--text)"><span class="truncate">{{ $p(personOf(r.userId).name) }}</span><DevId :id="r.id" /></p>
                <p class="set-sub">
                    {{ r.label }} · {{ kindName(r.kind) }}<template v-if="r.host || r.models.length"> · <span class="set-mono">{{ r.host || r.models[0] }}</span><template v-if="!r.host && r.models.length > 1"> +{{ r.models.length - 1 }}</template></template>
                </p>
            </div>
            <span>
                <span v-if="r.state === 'blocked'" class="set-pill set-pill-red">Bloqué</span>
                <span v-else-if="r.state === 'withdrawn'" class="set-pill pp-pill-off">Retiré</span>
            </span>
            <span class="pp-date">{{ formatDate(r.createdAt) }}</span>
            <DropDown v-if="r.state !== 'withdrawn'" align="right" content-iner-t-w="min-w-[200px]">
                <template #trigger>
                    <button type="button" class="set-kebab" :disabled="busyId === r.id" :aria-label="`Actions pour ${r.label}`"><i class="bi bi-three-dots" /></button>
                </template>
                <template #content>
                    <button v-if="r.state === 'active'" type="button" class="dropdown-item-style gap-2.5 text-red-500!" @click="toBlock = r">
                        <i class="bi bi-slash-circle" />Bloquer…
                    </button>
                    <button v-else type="button" class="dropdown-item-style gap-2.5" @click="unblock(r)">
                        <i class="bi bi-arrow-counterclockwise text-(--text2)" />Débloquer
                    </button>
                </template>
            </DropDown>
            <span v-else />
        </div>

        <div v-if="next" class="px-5 py-3 flex justify-end">
            <button type="button" class="set-btn" :disabled="loading" @click="more">Afficher plus</button>
        </div>

        <ConfirmDelete :show="!!toBlock" :itemName="toBlock?.label || ''" itemType="le fournisseur" buttonText="Bloquer" title="Bloquer ce fournisseur ?"
            :message="blockMessage" @confirm="confirmBlock" @cancel="toBlock = null" />
    </div>
</template>

<script lang="ts" setup>
import DevId from '@/components/common/DevId.vue';
import { computed, onMounted, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import DropDown from '@/components/DropDown.vue';
import useMotion from '@/composables/useMotion';
import MemberPicker from './MemberPicker.vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { PERSONAL_PROVIDER_KINDS, type PersonalProviderKind } from '@/services/aiProviders';
import {
    PERSONAL_KIND_META, PersonalProviderApiError, blockPersonalProvider, listPersonalProvidersAdmin,
    personalProviderErrorMessage, unblockPersonalProvider, type PersonalProviderAdminRow, type PersonalState,
} from '@/services/aiPersonalProviders';
import { personOf, type DirectoryPerson } from './policyMembers';

const emit = defineEmits<{ summary: [s: { count: number; more: boolean; blocked: number }] }>();
const toast = useToast();
const api = runtimeDeps().api;
const orgId = computed(() => openedOrg.value?.id ?? '');

const { animationsEnabled } = useMotion();
const kindName = (kind: string) => PERSONAL_KIND_META[kind as PersonalProviderKind]?.name ?? kind;
const formatDate = (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};

const rows = ref<PersonalProviderAdminRow[]>([]);
const next = ref<string | null>(null);
const loading = ref(false);
const error = ref(false);
const kindFilter = ref('');
const memberFilter = ref<DirectoryPerson | null>(null);

// Un chargement plus récent invalide le précédent (changement de filtre en cours de requête).
let generation = 0;
const fetchPage = async (cursor?: string) => {
    if (!orgId.value) return;
    const mine = ++generation;
    loading.value = true;
    error.value = false;
    try {
        const page = await listPersonalProvidersAdmin(api, orgId.value, {
            cursor, kind: kindFilter.value || undefined, memberId: memberFilter.value?.userId,
        });
        if (mine !== generation) return;
        rows.value = cursor ? [...rows.value, ...page.items] : page.items;
        next.value = page.next;
        emitSummary();
    } catch {
        if (mine === generation) error.value = true;
    } finally {
        if (mine === generation) loading.value = false;
    }
};
const reload = () => { rows.value = []; next.value = null; return fetchPage(); };
const more = () => { if (next.value) void fetchPage(next.value); };

onMounted(reload);
watch(orgId, reload);
watch(kindFilter, () => { void reload(); });
const kindOptions = [{ value: '', label: 'Tous les types' }, ...PERSONAL_PROVIDER_KINDS.map(k => ({ value: k as string, label: PERSONAL_KIND_META[k].name }))];

// Filtre par membre : le sélecteur partagé (liste immédiate des membres, recherche serveur en complément).
const noOne: ReadonlySet<string> = new Set();
const pickMember = (userId: string) => { memberFilter.value = personOf(userId); void reload(); };
const clearMember = () => { memberFilter.value = null; void reload(); };

const toBlock = ref<PersonalProviderAdminRow | null>(null);
const busyId = ref('');
const blockMessage = computed(() => toBlock.value
    ? `${personOf(toBlock.value.userId).name} ne pourra plus utiliser ce fournisseur et sa clé sera effacée tout de suite. Il verra seulement qu'il est interdit par l'administrateur, et devra ressaisir sa clé si vous le débloquez.`
    : '');

const setState = (id: string, state: PersonalState) => { rows.value = rows.value.map(r => (r.id === id ? { ...r, state } : r)); emitSummary(); };
/** Pour la phrase d'en-tête : seulement sans filtre (sinon les nombres ne vaudraient que pour le filtre). */
const emitSummary = () => {
    if (kindFilter.value || memberFilter.value) return;
    const live = rows.value.filter(r => r.state !== 'withdrawn');
    emit('summary', { count: live.length, more: !!next.value, blocked: live.filter(r => r.state === 'blocked').length });
};

const confirmBlock = async () => {
    const r = toBlock.value;
    toBlock.value = null;
    if (!r) return;
    busyId.value = r.id;
    try {
        await blockPersonalProvider(api, orgId.value, r.id);
        setState(r.id, 'blocked');
    } catch (e) {
        toast.show(personalProviderErrorMessage(e instanceof PersonalProviderApiError ? e.code : ''), 'error');
    } finally { busyId.value = ''; }
};

const unblock = async (r: PersonalProviderAdminRow) => {
    busyId.value = r.id;
    try {
        await unblockPersonalProvider(api, orgId.value, r.id);
        setState(r.id, 'active');
    } catch (e) {
        toast.show(personalProviderErrorMessage(e instanceof PersonalProviderApiError ? e.code : ''), 'error');
    } finally { busyId.value = ''; }
};
</script>

<style scoped>
.member-chip { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 0.625rem 0 0.375rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.pp-row { display: grid; grid-template-columns: 2rem minmax(0, 1fr) auto auto 2rem; align-items: center; gap: 0.875rem; min-height: 4rem; padding: 0.625rem 1rem 0.625rem 1.25rem; }
.pp-date { min-width: 4.5rem; text-align: right; font-size: 0.8125rem; color: var(--text2); font-variant-numeric: tabular-nums; }
.pp-pill-off { color: var(--text2); background: color-mix(in srgb, var(--text) 8%, transparent); }
@media (max-width: 639px) { .pp-date { display: none; } .pp-row { grid-template-columns: 2rem minmax(0, 1fr) auto 0 2rem; } }
</style>
