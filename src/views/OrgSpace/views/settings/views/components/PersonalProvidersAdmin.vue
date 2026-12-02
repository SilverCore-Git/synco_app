<template>
    <section class="space-y-5">

        <div>
            <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2)">Fournisseurs privés ajoutés par les membres</h4>
            <p class="text-xs text-(--text2) leading-relaxed mt-2 max-w-2xl">
                Vous voyez qui a ajouté quoi, jamais la clé ni l'usage. Bloquer un fournisseur l'interdit aussitôt et efface sa clé ;
                le membre voit seulement qu'il est interdit par l'administrateur, et peut le supprimer.
                Qui peut en ajouter se règle dans l'onglet Sécurité.
            </p>
        </div>

        <div class="flex flex-wrap gap-3 items-start">
            <select v-model="kindFilter" class="field !w-auto" aria-label="Filtrer par type" @change="reload">
                <option value="">Tous les types</option>
                <option v-for="k in PERSONAL_PROVIDER_KINDS" :key="k" :value="k">{{ PERSONAL_KIND_META[k].name }}</option>
            </select>

            <div class="relative min-w-0 flex-1 basis-60 max-w-sm">
                <div v-if="memberFilter" class="field flex items-center gap-2">
                    <img :src="memberFilter.avatar" alt="" class="w-5 h-5 rounded-full" />
                    <span class="flex-1 truncate">{{ memberFilter.name }}</span>
                    <button type="button" class="text-(--text2) hover:text-(--text)" aria-label="Retirer le filtre par membre" @click="clearMember"><i class="bi bi-x-lg"></i></button>
                </div>
                <template v-else>
                    <input v-model="query" type="search" class="field" placeholder="Chercher un membre…" aria-label="Chercher un membre" @input="onQuery" />
                    <ul v-if="people.length" class="absolute z-10 mt-1 w-full rounded-xl bg-(--bg) border border-(--border-color) shadow-xl overflow-hidden">
                        <li v-for="p in people" :key="p.userId">
                            <button type="button" class="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-(--bg2)" @click="pickMember(p)">
                                <img :src="p.avatar" alt="" class="w-6 h-6 rounded-full" /><span class="truncate">{{ p.name }}</span>
                            </button>
                        </li>
                    </ul>
                </template>
            </div>
        </div>

        <div v-if="error" class="card flex items-center gap-3" role="alert">
            <p class="flex-1 text-sm">La liste n'a pas pu être chargée.</p>
            <button class="default px-4 py-2 rounded-xl text-sm" @click="reload">Réessayer</button>
        </div>
        <div v-else-if="loading && !rows.length" class="space-y-3" aria-busy="true">
            <div v-for="n in 3" :key="n" class="h-16 rounded-2xl bg-(--bg2) animate-pulse"></div>
        </div>
        <p v-else-if="!rows.length" class="rounded-2xl border border-(--border-color) bg-(--bg2) p-5 text-sm text-(--text2)">
            Aucun fournisseur privé{{ kindFilter || memberFilter ? ' pour ce filtre' : " pour l'instant" }}.
        </p>

        <div v-if="rows.length" class="space-y-3">
            <p class="text-xs text-(--text2)" aria-live="polite">{{ rows.length }} fournisseur{{ rows.length > 1 ? 's' : '' }} affiché{{ rows.length > 1 ? 's' : '' }}<template v-if="next"> · la liste continue</template></p>
            <ul class="rounded-2xl border border-(--border-color) bg-(--bg2) divide-y divide-(--border-color) overflow-hidden">
                <li v-for="r in rows" :key="r.id" class="row" :class="r.state === 'blocked' ? 'bg-red-500/5' : ''">
                    <img :src="personOf(r.userId).avatar" alt="" class="w-9 h-9 rounded-full shrink-0" />
                    <div class="min-w-0">
                        <p class="text-sm font-bold text-(--text) truncate">{{ personOf(r.userId).name }}</p>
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

        <button v-if="next" type="button" class="default px-5 py-2.5 rounded-xl text-sm font-medium" :disabled="loading" @click="more">Voir plus</button>

        <ConfirmDelete :show="!!toBlock" :itemName="toBlock?.label || ''" itemType="le fournisseur" buttonText="Bloquer" title="Bloquer ce fournisseur ?"
            :message="blockMessage" @confirm="confirmBlock" @cancel="toBlock = null" />
    </section>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import { runtimeDeps } from '@/services/aiRuntimeUi';
import { PERSONAL_PROVIDER_KINDS, type PersonalProviderKind } from '@/services/aiProviders';
import {
    PERSONAL_KIND_META, PersonalProviderApiError, blockPersonalProvider, listPersonalProvidersAdmin,
    personalProviderErrorMessage, unblockPersonalProvider, type PersonalProviderAdminRow, type PersonalState,
} from '@/services/aiPersonalProviders';
import { personOf, searchPeople, type DirectoryPerson } from './policyMembers';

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

// Recherche de membre côté serveur (PC121) : jamais l'org entière.
const query = ref('');
const people = ref<DirectoryPerson[]>([]);
let timer: ReturnType<typeof setTimeout> | undefined;
const onQuery = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
        const r = await searchPeople(orgId.value, query.value, new Set());
        people.value = r.people;
    }, 250);
};
const pickMember = (p: DirectoryPerson) => { memberFilter.value = p; people.value = []; query.value = ''; void reload(); };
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
.btn-row { font-size: 0.75rem; font-weight: 600; line-height: 1; padding: 0.5rem 0.875rem; border-radius: 0.625rem; border: 1px solid var(--border-color); background: var(--bg); color: var(--text); cursor: pointer; transition: background-color .15s, border-color .15s; }
.btn-row:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 8%, var(--bg)); }
.btn-row:disabled { opacity: .5; cursor: default; }
.btn-danger { color: #f87171; border-color: color-mix(in srgb, #ef4444 40%, transparent); }
.btn-danger:hover:not(:disabled) { background: color-mix(in srgb, #ef4444 12%, var(--bg)); }
.row { display: grid; grid-template-columns: 2.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.5rem 1rem; padding: 0.75rem 1rem; }
.chip { font-size: 0.6875rem; font-weight: 600; padding: 0.125rem 0.625rem; border-radius: 9999px; justify-self: start; }
.date { display: none; }
.act-cell { grid-column: 2 / -1; display: flex; }
@media (min-width: 768px) {
    .row { grid-template-columns: 2.25rem minmax(0, 1fr) 5rem 6.5rem 6rem; }
    .chip { justify-self: start; text-align: center; }
    .date { display: block; }
    .act-cell { grid-column: auto; justify-content: flex-end; }
}
.field {
    width: 100%;
    background: var(--bg);
    border: 1px solid var(--border-color);
    padding: 0.7rem 1rem;
    font-size: 0.875rem;
    border-radius: 0.75rem;
    color: var(--text);
}
.field:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
</style>
