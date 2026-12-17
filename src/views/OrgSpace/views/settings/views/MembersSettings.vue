<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl space-y-6">

                <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div>
                        <h1 class="text-2xl font-bold text-(--text)">Membres</h1>
                        <p class="mt-2 text-sm text-(--text2)">Qui fait partie de {{ openedOrg?.name || "l'organisation" }}, avec quels rôles.</p>
                    </div>
                    <button
                        v-if="canSeeRoute('OrgSettingsInvitations')"
                        type="button"
                        class="primary flex items-center justify-center gap-2 whitespace-nowrap self-start sm:self-auto"
                        @click="router.push({ name: 'OrgSettingsInvitations' })"
                    >
                        <i class="bi bi-person-plus" />
                        Inviter
                    </button>
                </div>

                <!-- Places : membres et invitations en attente, sur la limite la plus basse (offre ou limite de l'organisation). -->
                <section v-if="showSeats" data-setting="members-capacity" class="members-card p-5 space-y-2.5">
                    <div class="flex items-baseline justify-between gap-4 text-sm">
                        <p class="text-(--text2)">
                            <span class="text-xl font-bold text-(--text) tabular-nums">{{ fmt(memberCount) }}</span>
                            membre{{ memberCount > 1 ? 's' : '' }} sur {{ fmt(seatLimit) }} places
                        </p>
                        <p class="tabular-nums" :class="orgFull ? 'text-red-500 font-medium' : 'text-(--text2)'">
                            {{ orgFull ? 'Complet' : `${fmt(freeSeats)} place${freeSeats > 1 ? 's' : ''} libre${freeSeats > 1 ? 's' : ''}` }}
                        </p>
                    </div>
                    <div
                        class="h-2 rounded-full bg-(--text)/10 flex overflow-hidden"
                        role="img"
                        :aria-label="`${memberCount} membres et ${pendingSeats} invitations en attente sur ${seatLimit} places`"
                    >
                        <span class="h-full bg-(--primary)" :style="{ width: pct(memberCount) }" />
                        <span class="h-full bg-(--primary)/35" :style="{ width: pct(pendingSeats) }" />
                    </div>
                    <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-(--text2)">
                        <span class="inline-flex items-center gap-1.5"><i class="w-2 h-2 rounded-sm bg-(--primary)" />{{ fmt(memberCount) }} membre{{ memberCount > 1 ? 's' : '' }}</span>
                        <span class="inline-flex items-center gap-1.5"><i class="w-2 h-2 rounded-sm bg-(--primary)/35" />{{ fmt(pendingSeats) }} invitation{{ pendingSeats > 1 ? 's' : '' }} en attente</span>
                    </div>
                    <p v-if="orgFull" class="pt-1 text-[13px] text-red-500" role="status">{{ memberLimitMessage(seatLimit) }}</p>
                </section>

                <section data-setting="members-list" class="members-card">
                    <header class="min-h-[60px] px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-(--border-color)">
                        <h2 class="text-sm font-semibold text-(--text)">
                            Membres
                            <span class="ml-1.5 text-xs font-normal text-(--text2) tabular-nums">{{ countLabel }}</span>
                        </h2>
                        <div class="flex flex-col sm:flex-row gap-2">
                            <label for="members-role-filter" class="sr-only">Filtrer par rôle</label>
                            <select
                                id="members-role-filter"
                                v-model="roleFilter"
                                class="h-9 rounded-xl border border-(--border-color) bg-(--bg) px-3 text-[13px] font-medium text-(--text) focus:outline-none focus:border-(--primary)"
                            >
                                <option value="">Tous les rôles</option>
                                <option v-for="r in filterRoles" :key="r.id" :value="r.id">{{ roleLabel(r) }}</option>
                            </select>
                            <div class="relative sm:w-72">
                                <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-sm" />
                                <label for="members-search" class="sr-only">Rechercher un membre</label>
                                <input
                                    id="members-search"
                                    v-model="searchQuery"
                                    type="search"
                                    placeholder="Rechercher un nom ou un e-mail"
                                    class="w-full h-9 bg-(--bg) border border-(--border-color) rounded-xl pl-9 pr-3 text-[13px] text-(--text) focus:outline-none focus:border-(--primary) placeholder:text-(--text2)"
                                />
                            </div>
                        </div>
                    </header>

                    <div class="member-grid member-head hidden sm:grid" aria-hidden="true">
                        <span>Personne</span>
                        <span>Rôles</span>
                        <span>Arrivée</span>
                        <span />
                    </div>

                    <ul>
                        <li v-for="m in visibleRows" :key="m.member.id" class="member-grid member-row">
                            <!-- Le nom et l'avatar ouvrent la carte de profil, comme partout dans Synco. -->
                            <button
                                type="button"
                                class="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                                :title="`Voir le profil de ${$p(m.name)}`"
                                @click="m.member.user && toggleProfile(m.member.user, $event)"
                            >
                                <img
                                    :src="m.member.user?.avatarUrl || defaultAvatar($p(m.name))"
                                    alt=""
                                    class="w-9 h-9 rounded-full object-cover bg-(--bg) border border-(--border-color) shrink-0"
                                />
                                <span class="min-w-0">
                                    <span class="flex items-center gap-2">
                                        <span class="text-sm font-semibold text-(--text) truncate group-hover:underline underline-offset-2">{{ $p(m.name) }}</span>
                                        <span v-if="m.isSelf" class="tag tag-primary">Vous</span>
                                        <span v-else-if="m.isOwner" class="tag">Propriétaire</span>
                                    </span>
                                    <span v-if="m.member.user?.email" class="block mt-0.5 text-xs text-(--text2) truncate">{{ m.member.user.email }}</span>
                                </span>
                            </button>

                            <div class="flex flex-wrap gap-1.5 min-w-0">
                                <span v-for="r in m.roles" :key="r.id" class="chip">
                                    <i class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: r.color || '#6b7280' }" />
                                    {{ roleLabel(r) }}
                                </span>
                                <span v-if="!m.roles.length" class="text-xs text-(--text2)">—</span>
                            </div>

                            <span class="text-[13px] text-(--text2) tabular-nums">
                                <span class="sm:hidden">Arrivé le </span>{{ formatDate(m.member.createdAt) }}
                            </span>

                            <div class="relative flex justify-end" data-member-menu>
                                <button
                                    v-if="m.actions"
                                    type="button"
                                    class="w-8 h-8 rounded-[10px] flex items-center justify-center text-(--text2) hover:text-(--text) hover:bg-(--text)/10 transition-colors cursor-pointer"
                                    :class="{ 'bg-(--text)/10 text-(--text)': openMenuId === m.member.id }"
                                    :aria-label="`Actions pour ${$p(m.name)}`"
                                    :aria-expanded="openMenuId === m.member.id"
                                    @click="toggleMenu(m.member.id, $event)"
                                >
                                    <i class="bi bi-three-dots" />
                                </button>
                                <span v-else-if="m.lockReason" class="w-8 h-8 flex items-center justify-center text-xs text-(--text2) opacity-70" :title="m.lockReason">
                                    <i class="bi bi-lock-fill" />
                                    <span class="sr-only">{{ m.lockReason }}</span>
                                </span>

                                <!-- Animé seulement si Paramètres › Apparence › Animations est actif (et que l'OS ne demande pas moins de mouvement). -->
                                <Transition name="member-menu" :css="animationsEnabled">
                                <div
                                    v-if="openMenuId === m.member.id"
                                    class="member-menu"
                                    :class="menuUp ? 'bottom-10 origin-bottom-right' : 'top-10 origin-top-right'"
                                    role="menu"
                                >
                                    <template v-if="canManageRoles">
                                        <p class="px-2.5 pt-2 pb-1.5 text-xs text-(--text2)">Rôles de {{ $p(firstName(m.name)) }}</p>
                                        <label
                                            v-for="r in assignableRoles"
                                            :key="r.id"
                                            class="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium"
                                            :class="roleBlock(r) ? 'opacity-50 cursor-not-allowed' : 'hover:bg-(--text)/5 cursor-pointer'"
                                            :title="roleBlock(r) || undefined"
                                        >
                                            <input
                                                type="checkbox"
                                                class="w-4 h-4 accent-(--primary) shrink-0"
                                                :checked="m.roleIds.includes(r.id)"
                                                :disabled="!!roleBlock(r) || savingRoles"
                                                @change="toggleRole(m.member, r.id, ($event.target as HTMLInputElement).checked)"
                                            />
                                            <i class="w-2 h-2 rounded-full shrink-0" :style="{ backgroundColor: r.color || '#6b7280' }" />
                                            <span class="truncate">{{ roleLabel(r) }}</span>
                                            <span v-if="roleBlock(r)" class="ml-auto pl-2 text-[11px] font-normal text-(--text2) whitespace-nowrap">{{ roleBlockShort(r) }}</span>
                                        </label>
                                    </template>
                                    <template v-if="canKick">
                                        <div v-if="canManageRoles" class="h-px bg-(--border-color) mx-1 my-1.5" />
                                        <button
                                            type="button"
                                            role="menuitem"
                                            class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-red-500 hover:bg-red-500/10 cursor-pointer"
                                            @click="askKick(m.member, $p(m.name))"
                                        >
                                            <i class="bi bi-person-x" />
                                            Exclure de l'organisation…
                                        </button>
                                    </template>
                                </div>
                                </Transition>
                            </div>
                        </li>
                    </ul>

                    <p v-if="filteredRows.length === 0" class="px-5 py-8 text-center text-sm text-(--text2)">
                        Aucun membre ne correspond à cette recherche.
                    </p>

                    <!-- Une page à la fois : l'organisation peut compter des milliers de membres. -->
                    <div v-if="hiddenCount > 0" class="px-5 py-3 border-t border-(--border-color) flex items-center justify-between gap-4 text-[13px] text-(--text2)">
                        <span class="tabular-nums">{{ fmt(visibleRows.length) }} sur {{ fmt(filteredRows.length) }}</span>
                        <button type="button" class="default px-3 h-8 rounded-xl text-[13px] font-medium" @click="visibleCount += PAGE_SIZE">
                            Afficher {{ fmt(Math.min(PAGE_SIZE, hiddenCount)) }} de plus
                        </button>
                    </div>
                </section>

            </div>
        </main>

        <ConfirmDelete
            :show="kickTarget !== null"
            :item-name="kickTarget?.name ?? ''"
            :title="`Exclure ${kickTarget?.name ?? ''} ?`"
            :message="`${kickTarget?.name ?? 'Ce membre'} perdra l'accès à l'organisation et à tous ses espaces. Les clés de chiffrement seront renouvelées en arrière-plan.`"
            button-text="Exclure"
            @cancel="kickTarget = null"
            @confirm="kick"
        />

    </div>
</template>

<script lang="ts" setup>

import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { openedOrg, user } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import sfetch from '@/assets/utils/sfetch';
import { useToast } from '@/composables/useToast';
import { usePermissions } from '@/composables/usePermissions';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { toggleProfile } from '@/composables/useProfile';
import useMotion from '@/composables/useMotion';
import { getMemberLimit, memberLimitMessage } from '@/config/orgLimits';
import { PERMISSION_KEYS, type Permission, type RoleData } from '@/config/permissions.config';
import { startPendingRotations } from '@/services/keyRotationRunner';
import { useRouter } from 'vue-router';
import type { OrgMember } from '@/types/types';

const toast = useToast();
const router = useRouter();
const orgId = computed(() => openedOrg.value?.id);
const { fetchRoles, can } = usePermissions(orgId);
const { canSeeRoute } = useSettingsNav(orgId);
const { animationsEnabled } = useMotion();

const fmt = (n: number) => n.toLocaleString('fr-FR');
const formatDate = (d: string | Date) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const firstName = (name: string) => name.split(/\s+/)[0] || name;

// ---------- Rôles ----------

const roles = ref<RoleData[]>([]);
onMounted(async () => {
    try {
        roles.value = await fetchRoles();
    } catch (err) {
        console.error('Erreur chargement rôles', err);
    }
});

const SYSTEM_LABELS: Record<string, string> = { OWNER: 'Propriétaire', ADMIN: 'Administrateur', MEMBER: 'Membre', GUEST: 'Invité' };
const roleLabel = (r: Pick<RoleData, 'name' | 'isSystem'>) => (r.isSystem && SYSTEM_LABELS[r.name]) || r.name;
const byRank = (a: RoleData, b: RoleData) => b.position - a.position;
const roleById = computed(() => new Map(roles.value.map(r => [r.id, r])));

/** Rôles d'un membre, du plus haut au plus bas ; ancien champ `role` si aucun rôle n'est rattaché. */
const memberRoleIds = (member: OrgMember): string[] => {
    const ids = (member.memberRoles ?? []).map((mr: { roleId: string }) => mr.roleId);
    if (ids.length) return ids;
    const legacy = roles.value.find(r => r.name === member.role);
    return legacy ? [legacy.id] : [];
};

/** Rang (même règle que getMemberRank dans l'API) : la plus haute position de ses rôles, MEMBER s'il n'en a aucun. */
const rankOf = (member: OrgMember | undefined): number => {
    if (!member) return -1;
    const positions = memberRoleIds(member).map(id => roleById.value.get(id)?.position).filter((p): p is number => typeof p === 'number');
    if (positions.length) return Math.max(...positions);
    return roles.value.find(r => r.name === 'MEMBER')?.position ?? 10;
};

const isOwnerUser = (userId?: string) => !!userId && userId === openedOrg.value?.ownerId;
const iAmOwner = computed(() => isOwnerUser(user.value?.id));
const me = computed(() => openedOrg.value?.members?.find(m => m.userId === user.value?.id));
const myRank = computed(() => rankOf(me.value));

// L'API exige ORG_ROLES pour les rôles et ORG_MEMBERS pour exclure (le propriétaire a tout).
const canManageRoles = computed(() => iAmOwner.value || can('ORG_ROLES'));
const canKick = computed(() => iAmOwner.value || can('ORG_MEMBERS'));

/** Rôles proposés : tous sauf OWNER, qui ne se donne pas ici. */
const assignableRoles = computed(() => roles.value.filter(r => r.name !== 'OWNER').sort(byRank));
const filterRoles = computed(() => [...roles.value].sort(byRank));

/** Raison pour laquelle on ne peut pas donner ou retirer ce rôle ; '' si on le peut (mêmes règles que setMemberRoles). */
const roleBlock = (r: RoleData): string => {
    if (iAmOwner.value) return '';
    if (r.position >= myRank.value) return 'Rôle de rang égal ou supérieur au vôtre';
    const knownPermissions = new Set<string>(PERMISSION_KEYS);
    const escalating = r.permissions.some(p => p.value === 'ALLOW' && knownPermissions.has(p.permission) && !can(p.permission as Permission));
    return escalating ? 'Ce rôle accorde des permissions que vous n\'avez pas' : '';
};
const roleBlockShort = (r: RoleData) => (r.position >= myRank.value ? 'rang égal ou supérieur' : 'permissions en plus');

// ---------- Liste ----------

const searchQuery = ref('');
const roleFilter = ref('');
const PAGE_SIZE = 50;
const visibleCount = ref(PAGE_SIZE);
watch([searchQuery, roleFilter], () => { visibleCount.value = PAGE_SIZE; });

const rows = computed(() => (openedOrg.value?.members ?? []).map(member => {
    const name = member.user?.name || 'Utilisateur inconnu';
    const isSelf = member.userId === user.value?.id;
    const isOwner = isOwnerUser(member.userId);
    const roleIds = memberRoleIds(member);
    const memberRoles = roleIds.map(id => roleById.value.get(id)).filter((r): r is RoleData => !!r && r.name !== 'OWNER').sort(byRank);
    // Un non-propriétaire n'agit que sur un membre strictement en dessous de lui (canActOnMember).
    const reachable = !isSelf && !isOwner && (iAmOwner.value || myRank.value > rankOf(member));
    const lockReason = isSelf ? 'Vous ne pouvez pas modifier votre propre compte ici'
        : isOwner ? 'Le propriétaire ne peut pas être modifié'
        : !reachable ? 'Membre de rang égal ou supérieur au vôtre'
        : '';
    const actions = reachable && (canManageRoles.value || canKick.value);
    return { member, name, isSelf, isOwner, roleIds, roles: memberRoles, actions, lockReason: (canManageRoles.value || canKick.value) ? lockReason : '' };
}));

const filteredRows = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    return rows.value.filter(r => {
        if (roleFilter.value && !r.roleIds.includes(roleFilter.value)) return false;
        if (!q) return true;
        return r.name.toLowerCase().includes(q) || (r.member.user?.email ?? '').toLowerCase().includes(q);
    });
});
const visibleRows = computed(() => filteredRows.value.slice(0, visibleCount.value));
const hiddenCount = computed(() => Math.max(0, filteredRows.value.length - visibleCount.value));
const countLabel = computed(() => {
    const total = rows.value.length;
    return filteredRows.value.length === total ? fmt(total) : `${fmt(filteredRows.value.length)} sur ${fmt(total)}`;
});

// ---------- Places ----------

// Deux limites dans l'API : maxUsers (offre, membres seuls, à l'acceptation) et la limite de l'organisation (PC30,
// invitations en attente comprises). On montre la plus basse ; pendingInviteCount est null pour qui ne gère pas les membres.
const memberCount = computed(() => openedOrg.value?.members?.length ?? openedOrg.value?.stats?.memberCount ?? 0);
const pendingSeats = computed(() => openedOrg.value?.stats?.pendingInviteCount ?? 0);
const showSeats = computed(() => can('ORG_MEMBERS') && openedOrg.value?.stats?.pendingInviteCount != null);
const seatLimit = computed(() => {
    const max = openedOrg.value?.maxUsers;
    const orgLimit = getMemberLimit(openedOrg.value);
    return typeof max === 'number' && max > 0 ? Math.min(max, orgLimit) : orgLimit;
});
const freeSeats = computed(() => Math.max(0, seatLimit.value - memberCount.value - pendingSeats.value));
const orgFull = computed(() => freeSeats.value === 0);
const pct = (n: number) => `${Math.min(100, (n / Math.max(1, seatLimit.value)) * 100)}%`;

// ---------- Menu d'un membre ----------

const openMenuId = ref<string | null>(null);
const menuUp = ref(false);
const toggleMenu = (memberId: string, event: MouseEvent) => {
    if (openMenuId.value === memberId) { openMenuId.value = null; return; }
    // Ouvert vers le haut dans la moitié basse de l'écran, pour ne pas sortir de la fenêtre.
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menuUp.value = rect.top > window.innerHeight / 2;
    openMenuId.value = memberId;
};
const closeMenuOnOutside = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('[data-member-menu]')) openMenuId.value = null;
};
const closeMenuOnEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') openMenuId.value = null; };
onMounted(() => {
    document.addEventListener('click', closeMenuOnOutside);
    document.addEventListener('keydown', closeMenuOnEscape);
});
onBeforeUnmount(() => {
    document.removeEventListener('click', closeMenuOnOutside);
    document.removeEventListener('keydown', closeMenuOnEscape);
});

// ---------- Actions ----------

const savingRoles = ref(false);
const toggleRole = async (member: OrgMember, roleId: string, checked: boolean) => {
    const current = memberRoleIds(member);
    const roleIds = checked ? [...new Set([...current, roleId])] : current.filter(id => id !== roleId);
    savingRoles.value = true;
    try {
        const res = await sfetch(`/api/orgs/users/${orgId.value}/role/${member.id}`, { method: 'PATCH', body: JSON.stringify({ roleIds }) });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.show(data.error || "Les rôles n'ont pas pu être changés.", 'error');
            return;
        }
        // L'API n'émet que roles:updated (écouté par la page Rôles) : on reflète le changement ici.
        member.memberRoles = roleIds.map(id => ({ roleId: id, role: roleById.value.get(id) }));
        member.role = roleIds.some(id => roleById.value.get(id)?.name === 'OWNER') ? 'OWNER' : 'MEMBER';
        toast.show('Rôles mis à jour.', 'success');
    } catch {
        toast.show('Erreur de connexion.', 'error');
    } finally {
        savingRoles.value = false;
    }
};

const kickTarget = ref<{ id: string; name: string } | null>(null);
const askKick = (member: OrgMember, name: string) => {
    openMenuId.value = null;
    kickTarget.value = { id: member.id, name };
};
const kick = async () => {
    const target = kickTarget.value;
    kickTarget.value = null;
    if (!target || !orgId.value) return;
    try {
        const res = await sfetch(`/api/orgs/users/${orgId.value}/kick/${target.id}`, { method: 'POST' }).then(r => r.json());
        if (res.error) return toast.show(res.error, 'error');
        toast.show(res.message || `${target.name} a été exclu de l'organisation.`, 'success');
        // Rotation des clés (docs/plan/14 §4.1, D1 = C) : l'appareil qui exclut renouvelle, en tâche de fond.
        void startPendingRotations(orgId.value);
    } catch {
        toast.show("L'exclusion n'a pas abouti.", 'error');
    }
};
</script>

<style scoped>
/* Même surface que les cartes du Profil et des Modules (dash-card de l'accueil). */
.members-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
}
.member-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem 1rem;
    align-items: center;
    padding: 0 1.25rem;
}
@media (min-width: 640px) {
    .member-grid { grid-template-columns: minmax(0, 2.2fr) minmax(0, 1.6fr) 7rem 2.5rem; }
}
.member-head {
    padding-top: 0.625rem;
    padding-bottom: 0.625rem;
    font-size: 0.75rem;
    color: var(--text2);
    border-bottom: 1px solid var(--border-color);
}
.member-row {
    position: relative;
    min-height: 3.75rem;
    padding-top: 0.75rem;
    padding-bottom: 0.75rem;
}
.member-row + .member-row { border-top: 1px solid var(--border-color); }
/* Téléphone : personne et actions sur la première ligne, rôles et date dessous. */
@media (max-width: 639px) {
    .member-row > :nth-child(2), .member-row > :nth-child(3) { grid-column: 1 / -1; }
    .member-row > :nth-child(4) { grid-row: 1; grid-column: 2; }
}
.chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 1.375rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
    flex: none;
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
.tag {
    flex: none;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.125rem 0.5rem;
    border-radius: 999px;
    white-space: nowrap;
    color: var(--text2);
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
.tag-primary {
    color: var(--primary);
    border-color: transparent;
    background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.member-menu {
    position: absolute;
    right: 0;
    z-index: 30;
    width: 18.5rem;
    max-height: 22rem;
    overflow-y: auto;
    padding: 0.375rem;
    border-radius: 0.875rem;
    border: 1px solid var(--border-color);
    background: var(--bg);
    box-shadow: 0 18px 36px -10px rgba(0, 0, 0, 0.45);
}
/* Ouverture du menu : même mouvement que le sélecteur d'émojis, depuis le coin du bouton. */
.member-menu-enter-active {
    transition: opacity 160ms ease-out, transform 260ms cubic-bezier(0.34, 1.45, 0.64, 1);
}
.member-menu-leave-active {
    transition: opacity 120ms ease-in, transform 140ms ease-in;
}
.member-menu-enter-from,
.member-menu-leave-to {
    opacity: 0;
    transform: scale(0.92);
}
</style>
