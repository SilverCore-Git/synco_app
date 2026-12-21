<template>
    <section data-setting="ai-members-providers" class="pp-card">

        <header class="pp-head">
            Fournisseurs ajoutés
            <span class="text-xs font-normal text-(--text2) tabular-nums" aria-live="polite">
                <template v-if="rows.length">{{ rows.length }}{{ next ? '+' : '' }} {{ kindFilter || memberFilter ? 'pour ce filtre' : 'en tout' }}</template>
            </span>
        </header>

        <div class="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-(--border-color)">
            <SelectMenu v-model="kindFilter" :options="kindOptions" aria-label="Filtrer par type" />
            <span v-if="memberFilter" class="member-chip">
                <img :src="memberFilter.avatar" alt="" class="w-5 h-5 rounded-full object-cover" />
                <span class="truncate max-w-40">{{ memberFilter.name }}</span>
                <button type="button" class="text-(--text2) hover:text-(--text) cursor-pointer" aria-label="Retirer le filtre par membre" @click="clearMember"><i class="bi bi-x-lg text-xs" /></button>
            </span>
            <MemberPicker v-else :exclude="noOne" label="Filtrer par membre" @pick="pickMember" />
        </div>

        <div v-if="error" class="flex items-center gap-3 px-5 py-4" role="alert">
            <p class="flex-1 text-sm text-(--text)">La liste n'a pas pu être chargée.</p>
            <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" @click="reload">Réessayer</button>
        </div>
        <div v-else-if="loading && !rows.length" class="divide-y divide-(--border-color)" aria-busy="true">
            <div v-for="n in 3" :key="n" class="h-16 mx-5 my-2 rounded-xl bg-(--text)/5 animate-pulse" />
        </div>
        <p v-else-if="!rows.length" class="px-5 py-8 text-center text-sm text-(--text2)">
            Aucun fournisseur privé{{ kindFilter || memberFilter ? ' pour ce filtre' : " pour l'instant" }}.
        </p>

        <div v-if="rows.length">
            <ul class="divide-y divide-(--border-color)">
                <li v-for="r in rows" :key="r.id" class="row" :class="r.state === 'blocked' ? 'bg-red-500/5' : ''">
                    <img :src="personOf(r.userId).avatar" alt="" class="w-9 h-9 rounded-full shrink-0" />
                    <div class="min-w-0">
                        <p class="flex items-center gap-2 min-w-0 text-sm font-semibold text-(--text)"><span class="truncate">{{ personOf(r.userId).name }}</span><DevId :id="r.id" /></p>
                        <p class="text-xs text-(--text2) truncate">
                            <i class="bi mr-1" :class="PERSONAL_KIND_META[r.kind as PersonalProviderKind]?.icon ?? 'bi-cpu'"></i>{{ r.label }} · {{ PERSONAL_KIND_META[r.kind as PersonalProviderKind]?.name ?? r.kind }}<template v-if="r.host"> · {{ r.host }}</template>
                        </p>
                        <p v-if="r.models.length" class="text-[11px] text-(--text2) font-mono truncate">{{ r.models.join(', ') }}</p>
                    </div>
                    <span class="chip"
                        :class="r.state === 'active' ? 'bg-green-500/10 text-green-500' : r.state === 'blocked' ? 'bg-red-500/10 text-red-400' : 'bg-(--text)/10 text-(--text2)'">
                        {{ STATE_LABEL[r.state] }}
                    </span>
                    <span class="date text-xs text-(--text2)">{{ formatDate(r.createdAt) }}</span>
                    <span class="act-cell">
                        <button v-if="r.state === 'active'" type="button" class="btn-row btn-danger" :disabled="busyId === r.id" @click="toBlock = r">Bloquer</button>
                        <button v-else-if="r.state === 'blocked'" type="button" class="btn-row" :disabled="busyId === r.id" @click="unblock(r)">Débloquer</button>
                    </span>
                </li>
            </ul>
        </div>

        <div v-if="next" class="px-5 py-3 border-t border-(--border-color) flex justify-end">
            <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" :disabled="loading" @click="more">Afficher plus</button>
        </div>

        <ConfirmDelete :show="!!toBlock" :itemName="toBlock?.label || ''" itemType="le fournisseur" buttonText="Bloquer" title="Bloquer ce fournisseur ?"
            :message="blockMessage" @confirm="confirmBlock" @cancel="toBlock = null" />
    </section>
</template>

<script lang="ts" setup>
import DevId from '@/components/common/DevId.vue';
import { computed, onMounted, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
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

const toast = useToast();
const api = runtimeDeps().api;
const orgId = computed(() => openedOrg.value?.id ?? '');

const STATE_LABEL: Record<PersonalState, string> = { active: 'Actif', blocked: 'Bloqué', withdrawn: 'Retiré' };
const formatDate = (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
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

const setState = (id: string, state: PersonalState) => { rows.value = rows.value.map(r => (r.id === id ? { ...r, state } : r)); };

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
.pp-card { border: 1px solid var(--border-color); border-radius: 1rem; background: var(--bg2); }
.pp-head { min-height: 3rem; padding: 0 1.25rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; border-bottom: 1px solid var(--border-color); font-size: 0.875rem; font-weight: 600; }
.member-chip { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 0.625rem 0 0.375rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; font-weight: 500; color: var(--text); }
.btn-row { font-size: 0.75rem; font-weight: 600; line-height: 1; padding: 0.5rem 0.875rem; border-radius: 0.625rem; border: 1px solid var(--border-color); background: var(--bg); color: var(--text); cursor: pointer; transition: background-color .15s, border-color .15s; }
.btn-row:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 8%, var(--bg)); }
.btn-row:disabled { opacity: .5; cursor: default; }
.btn-danger { color: #f87171; border-color: color-mix(in srgb, #ef4444 40%, transparent); }
.btn-danger:hover:not(:disabled) { background: color-mix(in srgb, #ef4444 12%, var(--bg)); }
.row { display: grid; grid-template-columns: 2.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.5rem 1rem; padding: 0.75rem 1.25rem; }
.chip { font-size: 0.6875rem; font-weight: 600; padding: 0.125rem 0.625rem; border-radius: 9999px; justify-self: start; }
.date { display: none; }
.act-cell { grid-column: 2 / -1; display: flex; }
@media (min-width: 768px) {
    .row { grid-template-columns: 2.25rem minmax(0, 1fr) 5rem 6.5rem 6rem; }
    .chip { justify-self: start; text-align: center; }
    .date { display: block; }
    .act-cell { grid-column: auto; justify-content: flex-end; }
}
</style>
