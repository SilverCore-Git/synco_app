<template>
    <!-- Choix de membres pour des organisations de 1000 personnes : on cherche (personnes et rôles dans la même
         liste), on n'affiche jamais tout l'annuaire. Les choix deviennent des puces ; au-delà de 5 personnes, le
         reste se replie. -->
    <div class="flex flex-col gap-2.5">

        <div class="relative">
            <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" aria-hidden="true" />
            <input
                ref="input"
                v-model="query"
                type="text"
                autocomplete="off"
                role="combobox"
                :aria-expanded="showResults"
                :aria-label="ariaLabel"
                :placeholder="placeholder"
                :disabled="disabled"
                class="w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl pl-9 pr-4 py-2.5 text-sm text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20 transition-all"
                @keydown.down.prevent="move(1)"
                @keydown.up.prevent="move(-1)"
                @keydown.enter.prevent="pickActive"
                @keydown.esc.stop.prevent="query = ''"
            />
        </div>

        <ul v-if="showResults" role="listbox" class="flex flex-col p-1.5 rounded-xl bg-(--bg) border border-(--border-color) shadow-lg">
            <li v-for="(r, i) in rows" :key="r.key" role="option" :aria-selected="i === active">
                <button
                    type="button"
                    class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-left transition-colors"
                    :class="i === active ? 'bg-(--primary)/12 text-(--primary)' : 'text-(--text) hover:bg-(--text)/5'"
                    @mouseenter="active = i"
                    @click="pick(r)"
                >
                    <template v-if="r.kind === 'role'">
                        <span class="w-7 h-7 rounded-full bg-(--primary)/15 text-(--primary) flex items-center justify-center shrink-0"><i class="bi bi-people-fill text-xs" /></span>
                        <span class="flex-1 min-w-0 truncate font-medium">Rôle {{ r.label }}</span>
                        <span class="text-xs text-(--text2)">{{ r.count }}</span>
                    </template>
                    <template v-else>
                        <img :src="r.avatar" alt="" class="w-7 h-7 rounded-full object-cover shrink-0" />
                        <span class="flex-1 min-w-0 truncate font-medium">{{ r.label }}</span>
                        <span v-if="warnNoKey && r.noKey" class="text-xs text-amber-400 shrink-0">sans clé</span>
                        <span v-else class="text-xs text-(--text2) truncate max-w-32">{{ r.role }}</span>
                    </template>
                </button>
            </li>
            <li v-if="hint" class="px-3 py-2.5 text-sm text-(--text2)">{{ hint }}</li>
        </ul>

        <div class="flex flex-wrap gap-1.5">
            <span v-if="fixedLabel" class="h-8 inline-flex items-center gap-2 pl-1 pr-3 rounded-full bg-(--text)/6 text-[13px] text-(--text)">
                <img v-if="me" :src="me.avatar" alt="" class="w-6 h-6 rounded-full object-cover" />
                {{ fixedLabel }}
            </span>

            <span v-for="r in chosenRoles" :key="r.id" class="h-8 inline-flex items-center gap-1.5 pl-3 pr-1 rounded-full bg-(--primary)/12 text-(--primary) text-[13px] font-medium">
                {{ r.name }} · {{ r.count }}
                <button type="button" class="w-6 h-6 rounded-full flex items-center justify-center hover:bg-(--primary)/15" :aria-label="`Retirer le rôle ${r.name}`" :disabled="disabled" @click="removeRole(r.id)">
                    <i class="bi bi-x text-base" />
                </button>
            </span>

            <span
                v-for="p in visiblePeople"
                :key="p.userId"
                class="h-8 inline-flex items-center gap-2 pl-1 pr-1 rounded-full text-[13px]"
                :class="warnNoKey && p.noKey ? 'bg-amber-500/12 text-amber-400' : 'bg-(--text)/6 text-(--text)'"
            >
                <img :src="p.avatar" alt="" class="w-6 h-6 rounded-full object-cover" />
                <i v-if="warnNoKey && p.noKey" class="bi bi-lock -ml-0.5" aria-hidden="true" />
                {{ p.name }}
                <button type="button" class="w-6 h-6 rounded-full flex items-center justify-center text-(--text2) hover:text-(--text) hover:bg-(--text)/10" :aria-label="`Retirer ${p.name}`" :disabled="disabled" @click="removePerson(p.userId)">
                    <i class="bi bi-x text-base" />
                </button>
            </span>

            <button
                v-if="hiddenCount > 0"
                type="button"
                class="h-8 px-3 rounded-full border border-dashed border-(--text)/20 text-[13px] font-semibold text-(--text) hover:border-(--primary)/50 hover:text-(--primary) transition-colors"
                @click="expanded = true"
            >
                + {{ hiddenCount }} autre{{ hiddenCount > 1 ? 's' : '' }}
            </button>
        </div>

        <p v-if="warnNoKey && noKeyCount > 0" class="flex items-center gap-2 text-xs text-amber-400">
            <i class="bi bi-lock" aria-hidden="true" />
            {{ noKeyCount === 1 && noKeyName ? `${noKeyName} n'a pas encore de clé de chiffrement` : `${noKeyCount} membres sans clé de chiffrement` }}
        </p>
    </div>
</template>

<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { openedOrg, user } from '@/assets/var';
import { usePermissions } from '@/composables/usePermissions';
import type { RoleData } from '@/config/permissions.config';
import {
    MIN_QUERY, memberIdsWithRole, personOf, resolveMemberSelection, searchAmong, searchPeople,
    type DirectoryPerson, type MemberSelection,
} from '@/assets/utils/memberDirectory';
import { hasUsableKey } from '@/assets/utils/threadKeySealing';

const props = withDefaults(defineProps<{
    modelValue: MemberSelection;
    /** Seuls ces membres peuvent être choisis (ceux d'un espace) ; absent : toute l'organisation, recherche côté serveur. */
    candidates?: string[] | null;
    /** Première puce, non retirable : l'utilisateur courant (« Vous ») ou un groupe toujours inclus. */
    fixedLabel?: string;
    /** Signale les membres sans clé de chiffrement (salons). */
    warnNoKey?: boolean;
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
}>(), {
    candidates: null,
    fixedLabel: 'Vous',
    warnNoKey: false,
    placeholder: 'Ajouter un membre ou un rôle',
    ariaLabel: 'Ajouter un membre ou un rôle',
});

const emit = defineEmits<{ 'update:modelValue': [value: MemberSelection] }>();

const VISIBLE_PEOPLE = 5;
const DEBOUNCE_MS = 250;

const query = ref('');
const active = ref(0);
const expanded = ref(false);
const input = ref<HTMLInputElement | null>(null);

const myId = computed(() => user.value?.id ?? '');
const me = computed(() => (myId.value ? personOf(myId.value) : null));
const within = computed(() => (props.candidates ? new Set(props.candidates) : null));

// ── Rôles ──────────────────────────────────────────────────────────────
const roles = ref<RoleData[]>([]);
const orgId = computed(() => openedOrg.value?.id);
const { fetchRoles } = usePermissions(orgId);
onMounted(async () => { roles.value = await fetchRoles(); });

/** Porteurs d'un rôle dans le périmètre (l'espace, ou toute l'organisation). */
const roleScopeCount = (roleId: string) => {
    const ids = memberIdsWithRole(roleId);
    return within.value ? ids.filter(id => within.value!.has(id)).length : ids.length;
};

const chosenRoles = computed(() => props.modelValue.roleIds
    .map(id => roles.value.find(r => r.id === id))
    .filter((r): r is RoleData => !!r)
    .map(r => ({ id: r.id, name: r.name, count: roleScopeCount(r.id) })));

// ── Personnes choisies ─────────────────────────────────────────────────
const noKeyOf = (userId: string) => {
    const u = openedOrg.value?.members?.find(m => m.userId === userId)?.user;
    return !hasUsableKey(u ? { id: u.id, publicKey: u.publicKey } : null);
};

const chosenPeople = computed(() => props.modelValue.userIds
    .filter(id => id !== myId.value)
    .map(id => ({ ...personOf(id), noKey: noKeyOf(id) })));

const visiblePeople = computed(() => (expanded.value ? chosenPeople.value : chosenPeople.value.slice(0, VISIBLE_PEOPLE)));
const hiddenCount = computed(() => chosenPeople.value.length - visiblePeople.value.length);

const noKeyIds = computed(() => (props.warnNoKey
    ? resolveMemberSelection(props.modelValue, within.value).filter(id => id !== myId.value && noKeyOf(id))
    : []));
const noKeyCount = computed(() => noKeyIds.value.length);
const noKeyName = computed(() => (noKeyIds.value.length === 1 ? personOf(noKeyIds.value[0]!).name : ''));

// ── Recherche ──────────────────────────────────────────────────────────
type Row =
    | { kind: 'role'; key: string; id: string; label: string; count: number }
    | { kind: 'person'; key: string; id: string; label: string; avatar: string; role: string; noKey: boolean };

const people = ref<{ people: DirectoryPerson[]; truncated: boolean; failed: boolean }>({ people: [], truncated: false, failed: false });
const loading = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;
let ctrl: AbortController | null = null;

const excluded = computed(() => new Set([...props.modelValue.userIds, myId.value]));

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const roleRows = computed<Row[]>(() => {
    const q = fold(query.value.trim());
    if (!q) return [];
    return roles.value
        .filter(r => !props.modelValue.roleIds.includes(r.id) && fold(r.name).includes(q))
        .map(r => ({ kind: 'role' as const, key: `r:${r.id}`, id: r.id, label: r.name, count: roleScopeCount(r.id) }))
        .filter(r => r.count > 0)
        .slice(0, 3);
});

const rows = computed<Row[]>(() => [
    ...roleRows.value,
    ...people.value.people.map(p => ({ kind: 'person' as const, key: `p:${p.userId}`, id: p.userId, label: p.name, avatar: p.avatar, role: p.role, noKey: noKeyOf(p.userId) })),
]);

const showResults = computed(() => query.value.trim().length > 0);

const hint = computed(() => {
    const q = query.value.trim();
    if (rows.value.length) return people.value.truncated ? 'Tapez plus de lettres pour affiner.' : '';
    if (q.length < MIN_QUERY) return `Tapez au moins ${MIN_QUERY} lettres.`;
    if (loading.value) return 'Recherche…';
    if (people.value.failed) return 'Recherche indisponible, réessayez.';
    return 'Aucun membre trouvé.';
});

const runServer = async () => {
    ctrl?.abort();
    ctrl = new AbortController();
    const mine = ctrl;
    const r = await searchPeople(orgId.value ?? '', query.value, excluded.value, mine.signal);
    if (mine !== ctrl) return; // une frappe plus récente a pris le relais
    people.value = r;
    loading.value = false;
};

watch(query, () => {
    active.value = 0;
    if (timer) clearTimeout(timer);
    if (within.value) {
        people.value = searchAmong(within.value, query.value, excluded.value);
        return;
    }
    people.value = { people: [], truncated: false, failed: false };
    if (query.value.trim().length < MIN_QUERY) { ctrl?.abort(); ctrl = null; loading.value = false; return; }
    loading.value = true;
    timer = setTimeout(() => { void runServer(); }, DEBOUNCE_MS);
});

onBeforeUnmount(() => { if (timer) clearTimeout(timer); ctrl?.abort(); });

const update = (patch: Partial<MemberSelection>) => emit('update:modelValue', { ...props.modelValue, ...patch });

const pick = (r: Row) => {
    if (r.kind === 'role') update({ roleIds: [...props.modelValue.roleIds, r.id] });
    else update({ userIds: [...props.modelValue.userIds, r.id] });
    query.value = '';
    input.value?.focus();
};
const move = (d: number) => {
    const n = rows.value.length;
    if (n) active.value = (active.value + d + n) % n;
};
const pickActive = () => {
    const r = rows.value[active.value];
    if (r) pick(r);
};
const removeRole = (id: string) => update({ roleIds: props.modelValue.roleIds.filter(x => x !== id) });
const removePerson = (id: string) => update({ userIds: props.modelValue.userIds.filter(x => x !== id) });

defineExpose({ focus: () => input.value?.focus() });

</script>
