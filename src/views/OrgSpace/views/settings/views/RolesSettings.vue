<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl space-y-6">

                <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                        <h1 class="text-2xl font-bold text-(--text)">Rôles et permissions</h1>
                        <p class="mt-2 text-sm text-(--text2)">Ce que chaque rôle peut faire dans {{ openedOrg?.name || "l'organisation" }} et, par défaut, dans ses espaces.</p>
                    </div>
                    <button
                        type="button"
                        class="primary flex items-center justify-center gap-2 whitespace-nowrap self-start sm:self-auto disabled:opacity-50 disabled:cursor-not-allowed"
                        :disabled="!!createBlock"
                        :title="createBlock || undefined"
                        @click="openCreate"
                    >
                        <i class="bi" :class="createBlock ? 'bi-lock-fill' : 'bi-plus-lg'" />
                        Créer un rôle
                    </button>
                </div>

                <div class="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] items-start">

                    <!-- ============ Liste, du rang le plus haut au plus bas ============ -->
                    <section data-setting="roles-list" class="roles-card lg:sticky lg:top-0">
                        <header class="roles-card-header">
                            Rôles
                            <span class="text-xs font-normal text-(--text2) tabular-nums">{{ roles.length || '' }}</span>
                        </header>
                        <p class="px-5 pt-3 pb-2 text-xs text-(--text2) leading-relaxed">
                            Du plus haut au plus bas. On n'agit que sur les rôles en dessous du sien.
                        </p>

                        <div v-if="loading && !roles.length" class="px-5 py-6 text-sm text-(--text2)">Chargement…</div>

                        <ul class="px-2 pb-2" @dragover.prevent>
                            <li
                                v-for="(role, index) in roles"
                                :key="role.id"
                                :draggable="canMove(role)"
                                class="role-item"
                                :class="{
                                    'role-item-active': role.id === selectedRoleId,
                                    'role-item-over': dragOverIndex === index && dragIndex !== index,
                                    'opacity-40': dragIndex === index,
                                }"
                                @dragstart="onDragStart(index, $event)"
                                @dragenter="canMove(role) && (dragOverIndex = index)"
                                @drop="onDrop(index)"
                                @dragend="dragIndex = dragOverIndex = null"
                            >
                                <button
                                    type="button"
                                    class="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                                    :aria-current="role.id === selectedRoleId ? 'true' : undefined"
                                    @click="selectRole(role.id)"
                                >
                                    <i
                                        class="bi bi-grip-vertical text-(--text2) text-sm w-3 shrink-0"
                                        :class="canMove(role) ? 'cursor-grab opacity-60' : 'opacity-0'"
                                        :title="canMove(role) ? 'Glisser pour changer le rang' : undefined"
                                        aria-hidden="true"
                                    />
                                    <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ backgroundColor: role.color || DEFAULT_COLOR }" />
                                    <span class="text-sm font-medium text-(--text) truncate">{{ roleLabel(role) }}</span>
                                </button>
                                <span class="text-xs text-(--text2) tabular-nums shrink-0" :title="`${role.memberCount} membre${role.memberCount > 1 ? 's' : ''}`">{{ fmt(role.memberCount) }}</span>
                            </li>
                        </ul>
                    </section>

                    <!-- ============ Rôle choisi ============ -->
                    <div v-if="selectedRole && draft" class="space-y-6 min-w-0">

                        <p v-if="roleLock" class="flex items-start gap-3 rounded-2xl border border-(--border-color) bg-(--bg2) px-5 py-4 text-sm text-(--text2)" role="status">
                            <i class="bi bi-lock-fill mt-0.5" />
                            <span>{{ roleLock }}</span>
                        </p>

                        <section data-setting="roles-identity" class="roles-card">
                            <header class="roles-card-header">
                                <span class="flex items-center gap-2.5 min-w-0">
                                    <span class="w-3 h-3 rounded-full shrink-0" :style="{ backgroundColor: draft.color || DEFAULT_COLOR }" />
                                    <span class="truncate">{{ isSystemRole(selectedRole) ? roleLabel(selectedRole) : (draft.name.trim() || roleLabel(selectedRole)) }}</span>
                                    <span v-if="isSystemRole(selectedRole)" class="role-tag">Système</span>
                                </span>
                            </header>
                            <dl>
                                <div class="role-row">
                                    <dt><label for="role-name">Nom</label></dt>
                                    <dd class="flex-1 max-w-80">
                                        <input
                                            id="role-name"
                                            v-model="draft.name"
                                            type="text"
                                            :maxlength="NAME_MAX"
                                            :disabled="!!roleLock || isSystemRole(selectedRole)"
                                            :title="isSystemRole(selectedRole) ? 'Le nom d\'un rôle système est fixe' : undefined"
                                            class="w-full h-9 rounded-xl border bg-(--bg) px-3 text-sm text-(--text) focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                                            :class="nameError ? 'border-red-500' : 'border-(--border-color) focus:border-(--primary)'"
                                            :aria-invalid="!!nameError"
                                            aria-describedby="role-name-hint"
                                        />
                                        <p id="role-name-hint" class="mt-1.5 text-xs text-right" :class="nameError ? 'text-red-500' : 'text-(--text2)'">
                                            {{ nameError || (isSystemRole(selectedRole) ? 'Nom fixe pour un rôle système' : `${draft.name.length} / ${NAME_MAX}`) }}
                                        </p>
                                    </dd>
                                </div>
                                <div class="role-row">
                                    <dt>Couleur</dt>
                                    <dd class="flex flex-wrap items-center justify-end gap-1.5">
                                        <button
                                            v-for="c in PRESET_COLORS"
                                            :key="c"
                                            type="button"
                                            class="swatch"
                                            :class="{ 'swatch-on': draft.color?.toLowerCase() === c }"
                                            :style="{ backgroundColor: c }"
                                            :disabled="!!roleLock"
                                            :aria-label="`Couleur ${c}`"
                                            :aria-pressed="draft.color?.toLowerCase() === c"
                                            @click="draft.color = c"
                                        />
                                        <ColorWheelPicker v-if="!roleLock" v-model="colorModel" />
                                    </dd>
                                </div>
                                <div class="role-row">
                                    <dt>Membres</dt>
                                    <dd class="flex items-center gap-3">
                                        <span class="tabular-nums">{{ fmt(selectedRole.memberCount) }} membre{{ selectedRole.memberCount > 1 ? 's' : '' }}</span>
                                        <button
                                            v-if="selectedRole.memberCount > 0 && canSeeRoute('OrgSettingsMembers')"
                                            type="button"
                                            class="inline-flex items-center gap-1 text-[13px] font-medium text-(--primary) hover:underline underline-offset-2 cursor-pointer"
                                            @click="router.push({ name: 'OrgSettingsMembers', query: { role: selectedRole.id } })"
                                        >
                                            Voir les membres
                                            <i class="bi bi-arrow-right text-xs" />
                                        </button>
                                    </dd>
                                </div>
                            </dl>
                        </section>

                        <section data-setting="roles-permissions" class="roles-card">
                            <header class="roles-card-header flex-wrap py-2.5">
                                Permissions
                                <div class="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                                    <div class="scope-seg" role="tablist" aria-label="Niveau des permissions">
                                        <button
                                            v-for="tab in SCOPE_TABS"
                                            :key="tab.id"
                                            type="button"
                                            role="tab"
                                            :aria-selected="scopeTab === tab.id && !searchQuery"
                                            :class="{ 'scope-seg-on': scopeTab === tab.id && !searchQuery }"
                                            @click="scopeTab = tab.id; searchQuery = ''"
                                        >
                                            {{ tab.label }}
                                        </button>
                                    </div>
                                    <div class="relative sm:w-56">
                                        <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs" />
                                        <label for="roles-perm-search" class="sr-only">Rechercher une permission</label>
                                        <input
                                            id="roles-perm-search"
                                            v-model="searchQuery"
                                            type="search"
                                            placeholder="Rechercher une permission"
                                            class="w-full h-8 bg-(--bg) border border-(--border-color) rounded-xl pl-8 pr-3 text-xs text-(--text) font-normal focus:outline-none focus:border-(--primary) placeholder:text-(--text2)"
                                        />
                                    </div>
                                </div>
                            </header>

                            <!-- Les trois valeurs et leur règle de combinaison (DENY > ALLOW > INHERIT, resolvePermission.ts). -->
                            <div class="px-5 py-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-(--text2) border-b border-(--border-color)">
                                <span class="inline-flex items-center gap-1.5"><i class="bi bi-check-lg text-(--primary)" />Accordée</span>
                                <span class="inline-flex items-center gap-1.5"><i class="bi bi-dash-lg" />Non accordée : un autre rôle du membre peut l'accorder</span>
                                <span class="inline-flex items-center gap-1.5"><i class="bi bi-slash-circle text-red-500" />Interdite : l'emporte sur tous ses autres rôles</span>
                            </div>
                            <p v-if="scopeTab === 'space' && !searchQuery" class="px-5 pt-3 text-xs text-(--text2) leading-relaxed">
                                Valeurs par défaut dans tous les espaces et à l'accueil. Chaque espace peut les redéfinir dans ses propres paramètres.
                            </p>

                            <template v-for="group in visibleGroups" :key="group.name">
                                <h3 class="px-5 pt-4 pb-1.5 text-xs font-semibold text-(--text2)">{{ group.name }}</h3>
                                <ul>
                                    <li v-for="key in group.keys" :key="key" class="perm-row">
                                        <div class="min-w-0">
                                            <p class="text-sm font-medium text-(--text)">{{ PERMISSION_REGISTRY[key].label }}</p>
                                            <p class="mt-0.5 text-xs text-(--text2) leading-relaxed">{{ PERMISSION_REGISTRY[key].description }}</p>
                                        </div>
                                        <div class="flex items-center gap-2 shrink-0">
                                            <i v-if="permLock(key)" class="bi bi-lock-fill text-xs text-(--text2) opacity-70" :title="permLock(key)" />
                                            <div class="tri" role="radiogroup" :aria-label="PERMISSION_REGISTRY[key].label" :title="permLock(key) || undefined">
                                                <button
                                                    v-for="opt in TRI"
                                                    :key="opt.value"
                                                    type="button"
                                                    role="radio"
                                                    :aria-checked="draft.perms[key] === opt.value"
                                                    :aria-label="opt.label"
                                                    :title="permLock(key) ? undefined : opt.label"
                                                    :disabled="!!roleLock || !!permLock(key)"
                                                    :class="draft.perms[key] === opt.value ? opt.on : ''"
                                                    @click="draft.perms[key] = opt.value"
                                                >
                                                    <i class="bi" :class="opt.icon" />
                                                </button>
                                            </div>
                                        </div>
                                    </li>
                                </ul>
                            </template>
                            <p v-if="!visibleGroups.length" class="px-5 py-8 text-center text-sm text-(--text2)">
                                Aucune permission ne correspond à « {{ searchQuery }} ».
                            </p>
                            <div class="h-2" />
                        </section>

                        <!-- Suppression : refusée par l'API pour un rôle système ou de rang égal ou supérieur. -->
                        <section data-setting="roles-delete" class="rounded-2xl border border-red-500/25 bg-red-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                            <div>
                                <h2 class="text-sm font-bold text-red-500">Supprimer le rôle</h2>
                                <p class="mt-1.5 text-[13px] text-(--text2) leading-relaxed">
                                    <template v-if="deleteBlock">{{ deleteBlock }}</template>
                                    <template v-else-if="selectedRole.memberCount">Les {{ fmt(selectedRole.memberCount) }} membre{{ selectedRole.memberCount > 1 ? 's' : '' }} qui l'ont le perdront, avec les permissions qu'il leur donnait.</template>
                                    <template v-else>Aucun membre n'a ce rôle.</template>
                                </p>
                            </div>
                            <button v-if="!deleteBlock" type="button" class="danger flex items-center justify-center gap-2 whitespace-nowrap" @click="roleToDelete = selectedRole">
                                <i class="bi bi-trash-fill" />
                                Supprimer
                            </button>
                            <button v-else type="button" class="danger flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed" disabled>
                                <i class="bi bi-lock-fill" />
                                Impossible
                            </button>
                        </section>
                    </div>

                    <p v-else-if="!loading" class="roles-card px-5 py-8 text-center text-sm text-(--text2)">Choisissez un rôle dans la liste.</p>
                </div>

            </div>
        </main>

        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :attention="attention" @close="resetDraft" @save="save" />

        <Popup :is-open="showCreate" @close="showCreate = false">
            <template #title>Créer un rôle</template>
            <div class="flex flex-col gap-5">
                <div>
                    <div class="flex items-baseline justify-between">
                        <label for="new-role-name" class="text-sm font-medium text-(--text)">Nom</label>
                        <span class="text-xs tabular-nums" :class="createError ? 'text-red-500' : 'text-(--text2)'">{{ newRole.name.length }} / {{ NAME_MAX }}</span>
                    </div>
                    <input
                        id="new-role-name"
                        ref="newNameInput"
                        v-model="newRole.name"
                        type="text"
                        :maxlength="NAME_MAX"
                        placeholder="Ex. Chef de chantier"
                        class="mt-2 w-full h-10 rounded-xl border bg-(--bg) px-3 text-sm text-(--text) focus:outline-none"
                        :class="createError ? 'border-red-500' : 'border-(--border-color) focus:border-(--primary)'"
                        aria-describedby="new-role-hint"
                        @keydown.enter="createRole"
                    />
                    <p id="new-role-hint" class="mt-2 text-xs" :class="createError ? 'text-red-500' : 'text-(--text2)'">
                        {{ createError || 'Le rôle est créé sans permission, sous les rôles système. Vous le réglerez ensuite.' }}
                    </p>
                </div>
                <div>
                    <p class="text-sm font-medium text-(--text)">Couleur</p>
                    <div class="mt-2 flex flex-wrap items-center gap-1.5">
                        <button
                            v-for="c in PRESET_COLORS"
                            :key="c"
                            type="button"
                            class="swatch"
                            :class="{ 'swatch-on': newRole.color === c }"
                            :style="{ backgroundColor: c }"
                            :aria-label="`Couleur ${c}`"
                            :aria-pressed="newRole.color === c"
                            @click="newRole.color = c"
                        />
                        <ColorWheelPicker v-model="newRole.color" />
                    </div>
                </div>
            </div>
            <template #footer>
                <button type="button" class="default" @click="showCreate = false">Annuler</button>
                <button type="button" class="primary flex items-center gap-2" :disabled="!newRole.name.trim() || creating" @click="createRole">
                    <i v-if="creating" class="bi bi-arrow-repeat animate-spin" />
                    Créer
                </button>
            </template>
        </Popup>

        <ConfirmDelete
            :show="roleToDelete !== null"
            item-type="le rôle"
            :item-name="roleToDelete ? roleLabel(roleToDelete) : ''"
            :loading="deleting"
            @cancel="roleToDelete = null"
            @confirm="deleteRole"
        />

    </div>
</template>

<script lang="ts" setup>

import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import { openedOrg, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { useToast } from '@/composables/useToast';
import { usePermissions } from '@/composables/usePermissions';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import useWSocket from '@/composables/useWSocket';
import { PERMISSION_KEYS, PERMISSION_REGISTRY, permissionGroupsFor, type Permission, type PermissionScope, type PermissionValue, type RoleData } from '@/config/permissions.config';
import Popup from '@/components/Popup.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import ColorWheelPicker from '@/components/common/ColorWheelPicker.vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { isSystemRole, memberRank, roleLabel } from '../roleRank';

const toast = useToast();
const router = useRouter();
const orgId = computed(() => openedOrg.value?.id);
const { fetchRoles, invalidateRolesCache, invalidateCache, fetchPermissions, can } = usePermissions(orgId);
const { canSeeRoute } = useSettingsNav(orgId);

const fmt = (n: number) => n.toLocaleString('fr-FR');
/** createRoleSchema / updateRoleSchema : 1 à 32 caractères, couleur en #rrggbb. */
const NAME_MAX = 32;
const DEFAULT_COLOR = '#6b7280';
const PRESET_COLORS = ['#94a3b8', '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#d946ef', '#f43f5e'];
const SCOPE_TABS: Array<{ id: PermissionScope; label: string }> = [
    { id: 'org', label: 'Organisation' },
    { id: 'space', label: 'Dans les espaces' },
];
const TRI: Array<{ value: PermissionValue; label: string; icon: string; on: string }> = [
    { value: 'INHERIT', label: 'Non accordée', icon: 'bi-dash-lg', on: 'tri-on' },
    { value: 'ALLOW', label: 'Accordée', icon: 'bi-check-lg', on: 'tri-on tri-allow' },
    { value: 'DENY', label: 'Interdite', icon: 'bi-slash-circle', on: 'tri-on tri-deny' },
];

// ---------- Chargement ----------

const roles = ref<RoleData[]>([]);
const loading = ref(true);
const selectedRoleId = ref<string | null>(null);
const selectedRole = computed(() => roles.value.find(r => r.id === selectedRoleId.value));

async function loadRoles() {
    if (!orgId.value) return;
    try {
        invalidateRolesCache();
        roles.value = await fetchRoles();
        if (!roles.value.some(r => r.id === selectedRoleId.value)) selectedRoleId.value = roles.value[0]?.id ?? null;
        if (!hasChanges.value) resetDraft();
    } catch (err) {
        console.error(err);
        toast.show('Les rôles n\'ont pas pu être chargés.', 'error');
    } finally {
        loading.value = false;
    }
}

let socket: any = null;
const onRolesUpdated = async () => {
    invalidateCache();
    await fetchPermissions();
    // Une modification en cours n'est pas écrasée : la liste se met à jour, le brouillon reste.
    await loadRoles();
};
onMounted(async () => {
    await loadRoles();
    const s = await useWSocket();
    socket = s.value;
    socket?.on('roles:updated', onRolesUpdated);
});
onUnmounted(() => socket?.off('roles:updated', onRolesUpdated));

// ---------- Droits (mêmes règles que roleService dans l'API) ----------

const iAmOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const me = computed(() => openedOrg.value?.members?.find(m => m.userId === user.value?.id));
const myRank = computed(() => (iAmOwner.value ? Infinity : memberRank(me.value, roles.value)));
/** Un rôle créé arrive en position 20 (createRole) : il faut être au-dessus pour le créer. */
const createBlock = computed(() => (!iAmOwner.value && myRank.value <= 20 ? 'Votre rang ne permet pas de créer un rôle' : ''));

const roleLock = computed(() => {
    const r = selectedRole.value;
    if (!r) return '';
    if (r.name === 'OWNER') return 'Le rôle Propriétaire a toutes les permissions et ne se modifie pas.';
    if (!iAmOwner.value && r.position >= myRank.value) return 'Ce rôle est de rang égal ou supérieur au vôtre : vous pouvez le consulter, pas le modifier.';
    return '';
});
/** Un délégué ne change pas une permission qu'il ne détient pas (updateRole, audit QA6). */
const permLock = (key: Permission) => (!roleLock.value && !iAmOwner.value && !can(key) ? "Vous n'avez pas cette permission : vous ne pouvez pas la changer" : '');
const deleteBlock = computed(() => {
    const r = selectedRole.value;
    if (!r) return '';
    if (isSystemRole(r)) return 'Les rôles système ne se suppriment pas.';
    if (!iAmOwner.value && r.position >= myRank.value) return 'Ce rôle est de rang égal ou supérieur au vôtre.';
    return '';
});
/** Les rôles système gardent leur place ; un délégué ne déplace que les rôles sous le sien (reorderRoles). */
const canMove = (r: RoleData) => !isSystemRole(r) && (iAmOwner.value || r.position < myRank.value);

// ---------- Brouillon du rôle choisi ----------

type Draft = { name: string; color: string | null; perms: Record<Permission, PermissionValue> };
const draft = ref<Draft | null>(null);
const original = ref<Draft | null>(null);

const draftOf = (r: RoleData): Draft => {
    const perms = Object.fromEntries(PERMISSION_KEYS.map(k => [k, r.name === 'OWNER' ? 'ALLOW' : 'INHERIT'])) as Record<Permission, PermissionValue>;
    if (r.name !== 'OWNER') for (const p of r.permissions) if (p.permission in perms) perms[p.permission as Permission] = p.value;
    return { name: r.name, color: r.color, perms };
};
function resetDraft() {
    const r = selectedRole.value;
    original.value = r ? draftOf(r) : null;
    draft.value = r ? draftOf(r) : null;
}

const changedPerms = computed(() => {
    if (!draft.value || !original.value) return {};
    return Object.fromEntries(PERMISSION_KEYS.filter(k => draft.value!.perms[k] !== original.value!.perms[k]).map(k => [k, draft.value!.perms[k]]));
});
const hasChanges = computed(() => !!draft.value && !!original.value && (
    draft.value.name !== original.value.name || draft.value.color !== original.value.color || Object.keys(changedPerms.value).length > 0
));
const nameError = computed(() => {
    if (!draft.value || !selectedRole.value || isSystemRole(selectedRole.value)) return '';
    const name = draft.value.name.trim();
    if (!name) return 'Le nom ne peut pas être vide';
    if (roles.value.some(r => r.id !== selectedRoleId.value && r.name === name)) return 'Un autre rôle porte déjà ce nom';
    return '';
});
const colorModel = computed({
    get: () => draft.value?.color || DEFAULT_COLOR,
    set: (c: string) => { if (draft.value) draft.value.color = c.toLowerCase(); },
});

const { attention } = useUnsavedChanges(hasChanges);
function selectRole(id: string) {
    if (id === selectedRoleId.value) return;
    // Changer de rôle perdrait le brouillon : la barre d'enregistrement secoue, comme en quittant la page.
    if (hasChanges.value) { attention.value++; return; }
    selectedRoleId.value = id;
    searchQuery.value = '';
    resetDraft();
}

// ---------- Permissions affichées ----------

const scopeTab = ref<PermissionScope>('org');
const searchQuery = ref('');
const groupsByScope = { org: permissionGroupsFor('org'), space: permissionGroupsFor('space') };
const visibleGroups = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    if (!q) return groupsByScope[scopeTab.value];
    // La recherche couvre les deux niveaux : on ne sait pas toujours où se range une permission.
    return (['org', 'space'] as const).flatMap(scope => groupsByScope[scope].map(g => ({
        ...g,
        name: scope === 'space' ? `Dans les espaces · ${g.name}` : g.name,
        keys: g.keys.filter(k => `${PERMISSION_REGISTRY[k].label} ${PERMISSION_REGISTRY[k].description}`.toLowerCase().includes(q)),
    }))).filter(g => g.keys.length);
});

// ---------- Enregistrement ----------

const saving = ref(false);
const refusedLabels = (data: { permissions?: string[] }) => (data.permissions ?? []).map(k => PERMISSION_REGISTRY[k as Permission]?.label ?? k).join(', ');

async function save() {
    const r = selectedRole.value;
    if (!r || !draft.value || !original.value || nameError.value) {
        if (nameError.value) attention.value++;
        return;
    }
    const body: Record<string, unknown> = {};
    if (draft.value.name.trim() !== original.value.name) body.name = draft.value.name.trim();
    if (draft.value.color !== original.value.color) body.color = draft.value.color;
    if (Object.keys(changedPerms.value).length) body.permissions = changedPerms.value;

    saving.value = true;
    try {
        const res = await sfetch(`/api/orgs/${orgId.value}/roles/${r.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const refused = refusedLabels(data);
            toast.show(refused ? `${data.error} : ${refused}.` : (data.error || 'Les modifications n\'ont pas pu être enregistrées.'), 'error', 6000);
            return;
        }
        toast.show('Rôle enregistré.', 'success');
        original.value = JSON.parse(JSON.stringify(draft.value));
        if (body.name) draft.value.name = original.value!.name = body.name as string;
        invalidateCache();
        await fetchPermissions();
        await loadRoles();
    } catch {
        toast.show('Erreur de connexion.', 'error');
    } finally {
        saving.value = false;
    }
}

// ---------- Ordre ----------

const dragIndex = ref<number | null>(null);
const dragOverIndex = ref<number | null>(null);
function onDragStart(index: number, e: DragEvent) {
    if (!canMove(roles.value[index]!)) { e.preventDefault(); return; }
    dragIndex.value = index;
}
async function onDrop(index: number) {
    const from = dragIndex.value;
    dragIndex.value = dragOverIndex.value = null;
    if (from === null || from === index || !canMove(roles.value[index]!)) return;
    const next = [...roles.value];
    const [moved] = next.splice(from, 1);
    next.splice(index, 0, moved!);
    roles.value = next;
    try {
        const res = await sfetch(`/api/orgs/${orgId.value}/roles/reorder`, { method: 'PUT', body: JSON.stringify({ roleIds: next.map(r => r.id) }) });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.show(data.error || 'L\'ordre n\'a pas pu être changé.', 'error');
        } else {
            toast.show('Ordre des rôles enregistré.', 'success');
        }
    } catch {
        toast.show('Erreur de connexion.', 'error');
    }
    // Les positions réelles viennent de l'API (un délégué ne fait que permuter les rôles sous le sien).
    await loadRoles();
}

// ---------- Création ----------

const showCreate = ref(false);
const creating = ref(false);
const createError = ref('');
const newNameInput = ref<HTMLInputElement | null>(null);
const newRole = ref({ name: '', color: PRESET_COLORS[7]! });
watch(() => newRole.value.name, () => { createError.value = ''; });

function openCreate() {
    newRole.value = { name: '', color: PRESET_COLORS[7]! };
    createError.value = '';
    showCreate.value = true;
    void nextTick(() => newNameInput.value?.focus());
}
async function createRole() {
    const name = newRole.value.name.trim();
    if (!name || creating.value) return;
    if (roles.value.some(r => r.name === name)) { createError.value = 'Un rôle porte déjà ce nom'; return; }
    if (hasChanges.value) { attention.value++; return; }
    creating.value = true;
    try {
        const res = await sfetch(`/api/orgs/${orgId.value}/roles`, { method: 'POST', body: JSON.stringify({ name, color: newRole.value.color.toLowerCase() }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { createError.value = data.error || 'Le rôle n\'a pas pu être créé.'; return; }
        showCreate.value = false;
        toast.show(`Rôle « ${name} » créé.`, 'success');
        selectedRoleId.value = data.id;
        await loadRoles();
        resetDraft();
    } catch {
        createError.value = 'Erreur de connexion.';
    } finally {
        creating.value = false;
    }
}

// ---------- Suppression ----------

const roleToDelete = ref<RoleData | null>(null);
const deleting = ref(false);
async function deleteRole() {
    const r = roleToDelete.value;
    if (!r) return;
    deleting.value = true;
    try {
        const res = await sfetch(`/api/orgs/${orgId.value}/roles/${r.id}`, { method: 'DELETE' });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.show(data.error || 'Le rôle n\'a pas pu être supprimé.', 'error');
            return;
        }
        toast.show(`Rôle « ${roleLabel(r)} » supprimé.`, 'success');
        if (selectedRoleId.value === r.id) { selectedRoleId.value = null; draft.value = original.value = null; }
        await loadRoles();
    } catch {
        toast.show('Erreur de connexion.', 'error');
    } finally {
        deleting.value = false;
        roleToDelete.value = null;
    }
}
</script>

<style scoped>
/* Même surface que les cartes du Profil, des Modules, des Membres et des Invitations (dash-card de l'accueil). */
.roles-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
    overflow: hidden;
}
.roles-card-header {
    min-height: 3rem;
    padding: 0 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    border-bottom: 1px solid var(--border-color);
    font-size: 0.875rem;
    font-weight: 600;
}
.role-item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.5rem;
    padding: 0 0.75rem 0 0.5rem;
    border-radius: 0.625rem;
    border-top: 2px solid transparent;
    transition: background-color 150ms;
}
.role-item:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
.role-item-active,
.role-item-active:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
.role-item-over { border-top-color: var(--primary); }
.role-tag {
    flex: none;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    color: var(--text2);
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
.role-row {
    min-height: 3rem;
    padding: 0.625rem 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    font-size: 0.875rem;
}
.role-row + .role-row { border-top: 1px solid var(--border-color); }
.role-row dt { color: var(--text2); flex-shrink: 0; }
.role-row dd { font-weight: 500; }
.swatch {
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 999px;
    border: 1px solid rgb(0 0 0 / 0.15);
    cursor: pointer;
    transition: transform 150ms;
}
.swatch:hover:not(:disabled) { transform: scale(1.1); }
.swatch:disabled { opacity: 0.5; cursor: not-allowed; }
.swatch-on { box-shadow: 0 0 0 2px var(--bg2), 0 0 0 4px var(--text); }
.scope-seg {
    display: flex;
    gap: 0.125rem;
    padding: 0.125rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
}
.scope-seg button {
    flex: 1;
    height: 1.75rem;
    padding: 0 0.75rem;
    border-radius: 0.625rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text2);
    white-space: nowrap;
    cursor: pointer;
}
.scope-seg button:hover { color: var(--text); }
.scope-seg .scope-seg-on { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.perm-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1.25rem;
}
.perm-row + .perm-row { border-top: 1px solid var(--border-color); }
/* Trois valeurs côte à côte : non accordée, accordée, interdite. */
.tri {
    display: inline-flex;
    padding: 0.125rem;
    gap: 0.125rem;
    border-radius: 0.625rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
}
.tri button {
    width: 2rem;
    height: 1.625rem;
    border-radius: 0.5rem;
    display: grid;
    place-items: center;
    font-size: 0.8125rem;
    color: var(--text2);
    cursor: pointer;
    transition: background-color 150ms, color 150ms;
}
.tri button:hover:not(:disabled) { color: var(--text); }
.tri button:disabled { cursor: not-allowed; }
.tri button:disabled:not(.tri-on) { opacity: 0.4; }
.tri .tri-on { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.tri .tri-allow { background: color-mix(in srgb, var(--primary) 18%, transparent); color: var(--primary); }
.tri .tri-deny { background: rgb(239 68 68 / 0.14); color: #ef4444; }
</style>
