<template>

    <div 
        class="h-full w-full bg-(--bg2) border-r border-l border-(--border-color) "
        :class="isDesktopApp() ? 'border-t' : ''"
    >

        <!-- loader -->
        <template v-if="openedOrg == null" class="h-full w-full">
            
            <ThreadBarDropDown class="h-full w-full">

                <template #trigger>

                    <div
                        class="
                            h-full 
                            flex justify-start items-start flex-col relative
                        "
                        @contextmenu.prevent="showDropDown = !showDropDown"
                    >

                        <div 
                            class="
                                min-h-14 pl-5 px-3 flex justify-between items-center
                                flex-row w-full border-b border-(--border-color)
                            "
                        >

                            <div class="flex justify-center items-center flex-row gap-3 ">
                                <div class=" rounded-lg bg-(--text)/6 h-6 w-6 animate-pulse" />
                                <div class=" rounded-lg bg-(--text)/6 h-5 w-40 animate-pulse" />
                            </div>
                        
                        </div>

                        <ul data-reveal-list
                            class="
                                flex justify-start items-start flex-col flex-1 min-h-0
                                gap-3 w-full px-3 py-5 overflow-scroll *:shrink-0
                            "
                            :style="{ paddingBottom: userCardHeight + 'px' }"
                        >

                            <div
                                v-for="i in 13"
                                :key="i"
                                class=" rounded-lg bg-(--text)/4 h-6 w-full animate-pulse"
                            />

                        </ul>

                    </div>

                </template>

            </ThreadBarDropDown>

        </template>

        <template v-else-if="showSettingsNav" class="h-full w-full">

            <div
                class="
                    h-full w-full relative
                    flex justify-start items-start flex-col 
                "
            >

                <div 
                    class="
                        min-h-14 pl-5 px-3 flex justify-between items-center
                        flex-row w-full border-b border-(--border-color)
                    "
                >

                    <div class="flex justify-center items-center flex-row gap-3 ">
                        <img v-if="icon && icon.startsWith('http')" :src="icon" />
                        <i v-else-if="icon" class="bi" :class="icon" />
                        <h3 class="font-semibold">
                            {{ title }}
                        </h3>
                    </div>
                        
                </div>

                <!-- Recherche : tant qu'un texte est saisi, ses résultats remplacent la liste des pages. -->
                <SettingsSearch v-model="settingsQuery" :can-see-route="canSeeRoute" />

                <ul data-reveal-list
                    v-show="!settingsQuery.trim()"
                    class="
                        flex justify-start items-start flex-col flex-1 min-h-0
                        gap-3 w-full px-3 py-5 overflow-scroll *:shrink-0
                    "
                    :style="{ paddingBottom: userCardHeight + 'px' }"
                >

                    <!-- Arborescence du registre (views/settings/settings.ts) : groupes, sections, sous-sections. -->
                    <li v-for="entry in settingsNavGroups" :key="'settings-group-' + entry.group.id" class="settings-group w-full flex flex-col gap-1">
                        <p class="settings-group-name">{{ entry.group.name }}</p>
                        <template v-for="section in entry.sections" :key="'settings-' + section.node.route">
                            <RouterLink
                                :to="{ name: section.target, query: { ...route.query, showView: '1' } }"
                                class="w-full"
                            >
                                <SettingsViewBtn
                                    :name="section.node.name"
                                    :icon="section.icon"
                                    :active="isSettingsSectionActive(section)"
                                />
                            </RouterLink>
                            <div v-if="section.children.length" class="w-full flex flex-col gap-0.5 pl-7">
                                <RouterLink
                                    v-for="child in section.children"
                                    :key="child.route"
                                    :to="{ name: child.route, query: { ...route.query, showView: '1' } }"
                                    class="settings-sub"
                                    :class="route.name === child.route ? 'is-active' : ''"
                                >{{ child.name }}</RouterLink>
                            </div>
                        </template>
                    </li>

                </ul>

            </div>


        </template>

        <template v-else-if="isChat" class="h-full w-full">

            <div
                class="
                    h-full 
                    flex justify-start items-start flex-col relative
                "
            >

                <div 
                    class="
                        min-h-14 pl-5 px-3 flex justify-between items-center
                        flex-row w-full border-b border-(--border-color)
                    "
                >

                    <div class="flex justify-center items-center flex-row gap-3 ">
                        <img v-if="icon && icon.startsWith('http')" :src="icon" />
                        <i v-else-if="icon" class="bi" :class="icon" />
                        <h3 class="font-semibold">
                            {{ title }}
                        </h3>
                    </div>
                        
                </div>

                <div class="px-3 pb-3 pt-3 w-full border-b border-(--border-color)">
                    <div class="relative w-full">
                        <i class="bi bi-search absolute left-3 top-1/2 -translate-y-1/2 text-(--text2) text-xs"></i>
                        <input 
                            v-model="searchDMQuery"
                            type="text" 
                            placeholder="Rechercher..." 
                            class="w-full bg-black/20 border border-(--text)/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-(--text) outline-none focus:border-(--primary) transition-colors placeholder-(--text2)"
                        />
                    </div>
                </div>

                <ul data-reveal-list
                    class="
                        flex justify-start items-start flex-col flex-1 min-h-0
                        gap-3 w-full px-3 py-5 overflow-y-auto *:shrink-0
                    "
                    :style="{ paddingBottom: userCardHeight + 'px' }"
                >

                    <RouterLink
                        v-for="member in sortedChatMembers"
                        :key="member.id + '-link'"
                        :to="{ name: 'OrgThreadChat', params: { userId: member.id }, query: { showView: '1' } }"
                        class="w-full"
                    >
                        <ChatUserBtn
                            :key="member.id + '-btn'"
                            :user="member"
                            :active="route.params.userId == member.id"
                        />
                    </RouterLink>

                </ul>

            </div>


        </template>

        <template v-else-if="isAI" class="h-full w-full">
            <div class="h-full flex justify-start items-start flex-col relative">
                <div class="min-h-14 pl-5 px-3 flex justify-between items-center flex-row w-full border-b border-(--border-color)">
                    <div class="flex justify-center items-center flex-row gap-3">
                        <i class="bi bi-robot"></i>
                        <h3 class="font-semibold">{{ title }}</h3>
                    </div>

                    <DropDown align="right" class="ml-2">
                        <template #trigger>
                            <button class="default">
                                <i class="bi bi-three-dots text-(--text2)" />
                            </button>
                        </template>
                        <template #content>
                            <button @click="showAiSettings = true" class="dropdown-item-annimate dropdown-item-style">
                                <i class="bi bi-gear mr-2" /> Paramètres
                            </button>
                        </template>
                    </DropDown>
                </div>

                <div
                    class="flex-1 min-h-0 overflow-y-auto p-2 w-full"
                    :style="{ paddingBottom: userCardHeight + 24 + 'px' }"
                >
                    <p class="text-[10px] uppercase font-bold text-(--text2) px-2 mt-2 mb-3">Historique</p>
                    
                    <div v-if="chatSessions.length === 0" class="text-xs text-center text-(--text2) mt-4 italic">
                        Aucune session
                    </div>

                    <div class="space-y-1">
                        <button
                            @click="startAiSession"
                            class="default w-full flex items-center justify-start! gap-2 mb-4"
                        >
                            <i class="bi bi-plus-lg"></i>
                            <span>
                                Nouveau chat
                            </span>
                        </button>

                        <button
                            v-for="session in chatSessions"
                            :key="session.id"
                            class="tab w-full group flex items-center justify-between"
                            :class="activeSessionId === session.id ? 'active' : ''"
                            @click="selectAiSession(session.id)"
                        >
                            <div class="truncate pr-2 flex-1 text-sm">
                                {{ session.title || 'Nouveau chat' }}
                            </div>
                            <div 
                                @click.stop="handleDeleteClick(session)" 
                                class="opacity-0 group-hover:opacity-100 hover:text-red-500 transition-opacity p-1 rounded hover:bg-(--text)/10"
                                title="Supprimer"
                            >
                                <i class="bi bi-trash"></i>
                            </div>
                        </button>
                    </div>
                </div>

                <ConfirmDelete
                    :show="showConfirmDelete"
                    :itemName="sessionToDelete?.title || 'Nouveau chat'"
                    itemType="la session"
                    buttonText="Supprimer"
                    @confirm="confirmDeleteAction"
                    @cancel="showConfirmDelete = false; sessionToDelete = null"
                />
            </div>
        </template>

        <template v-else class="h-full w-full">
            
            <ThreadBarDropDown class="h-full w-full">

                <template #trigger>

                    <div
                        class="
                            h-full 
                            flex justify-start items-start flex-col relative
                        "
                        @contextmenu.prevent="showDropDown = !showDropDown"
                    >

                        <div 
                            class="
                                min-h-14 pl-5 px-3 flex justify-between items-center
                                flex-row w-full border-b border-(--border-color)
                            "
                        >

                            <div class="flex justify-start items-center flex-row gap-3" :title="title">
                                <img v-if="icon && icon.startsWith('http')" :src="icon" class="w-6 h-6 rounded-sm" />
                                <i v-else-if="icon" class="bi" :class="icon" />
                                <h3 class="font-semibold text-ellipsis overflow-hidden whitespace-nowrap max-w-[120px]">
                                    {{ title }}
                                </h3>
                            </div>

                            <ThreadDropDown />
                        
                        </div>

                        <ul data-reveal-list
                            class="
                                flex justify-start items-start flex-col flex-1 min-h-0
                                gap-3 w-full px-3 py-5 overflow-scroll *:shrink-0
                            "
                            :style="{ paddingBottom: userCardHeight + 'px' }"
                        >

                            <SettingsViewBtn
                                v-if="!isHome"
                                name="Rechercher"
                                icon="bi-search"
                                :active="showSearchModal"
                                @click="showSearchModal = true"
                            />

                            <SettingsViewBtn 
                                v-if="!isHome && filesEnabled"
                                name="Fichiers"
                                icon="bi-file-earmark"
                                :active="route.name == 'SpaceFiles'"
                                :data-tab-href="router.resolve({ name: 'SpaceFiles', query: { showView: '1' } }).fullPath"
                                @click="router.push({ name: 'SpaceFiles', query: { showView: '1' } })"
                            />

                            <SettingsViewBtn 
                                v-if="!isHome && todoEnabled"
                                name="Tâches"
                                icon="bi-check2-square"
                                :active="route.name == 'TasksSpace' || route.name == 'TasksSpaceArchived'"
                                :hasUnread="unreadSpaceTasks > 0"
                                :data-tab-href="router.resolve({ name: 'TasksSpace', query: { showView: '1' } }).fullPath"
                                @click="router.push({ name: 'TasksSpace', query: { showView: '1' } })"
                            />

                            <hr v-if="!isHome" class=" w-full h-0.5 bg-(--text)/50 border-none rounded-full my-1" />
                            
                            <draggable
                                v-model="localCategories" 
                                item-key="id"
                                group="categories"
                                @change="onCategoriesChange"
                                ghost-class="opacity-50"
                                drag-class="cursor-grabbing"
                                data-reveal-sublist class="w-full space-y-1 min-h-[10px]"
                                handle=".category-drag-handle"
                            >
                                <template #item="{ element: category }">
                                    <div @contextmenu.stop class="w-full">
                                        <Category 
                                            :category="category"
                                            :threads="threadsByCategory[category.id] || []"
                                        />
                                    </div>
                                </template>
                            </draggable>

                            <!-- Nouvelle catégorie demandée depuis un menu : saisie ici, à sa place. -->
                            <div v-if="isCreatingCategory" class="w-full" @contextmenu.stop>
                                <NewCategoryRow />
                            </div>

                        </ul>

                    </div>

                </template>

            </ThreadBarDropDown>

        </template>

        <AiSettings :show="showAiSettings" @close="showAiSettings = false" />

        <SpaceSearchModal :show="showSearchModal" @close="showSearchModal = false" />

    </div>

</template>


<script lang="ts" setup>

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { Thread, WorkSpace, Category as CategoryType } from '@/types/types';
import { openedOrg, todoEnabled, filesEnabled, userCardHeight } from '@/assets/var';
import draggable from 'vuedraggable';
import useWSocket from '@/composables/useWSocket';
import ThreadDropDown from '../dropdown/ThreadDropDown.vue';
import ThreadBarDropDown from '../dropdown/ThreadBarDropDown.vue';
import ChatUserBtn from '../CanalBar/ChatUserBtn.vue';
import SettingsViewBtn from '../CanalBar/SettingsViewBtn.vue';
import SettingsSearch from '../CanalBar/SettingsSearch.vue';
import type { SettingsNavGroup } from '../../views/settings/settings';
import { usePermissions } from '@/composables/usePermissions';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import Category from '../CanalBar/Category.vue';
import NewCategoryRow from '../CanalBar/NewCategoryRow.vue';
import { useCategoryCreation } from '@/composables/useCategoryCreation';
import isDesktopApp from '@/assets/isDesktopApp';

const { isCreating: isCreatingCategory } = useCategoryCreation();
import DropDown from '@/components/DropDown.vue';
import AiSettings from '@/components/windows/AiSettings.vue';
import SpaceSearchModal from '../popup/SpaceSearchModal.vue';
import { chatSessions, activeSessionId, newSession, deleteSession, loadSession } from '@/services/AIService';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { useRecentDMs } from '@/composables/useRecentDMs';
import { useNotification } from '@/composables/useNotification';

const orgId = computed(() => openedOrg.value?.id);
const { fetchPermissions } = usePermissions(orgId);

const route = useRoute();

// Permissions résolues sur le space affiché (surcharges comprises) : les
// boutons des threads s'en servent via can(…, spaceId).
watch(() => [orgId.value, route.params.spaceId] as const, ([org, space]) => {
    if (org && space) fetchPermissions(String(space));
}, { immediate: true });
const router = useRouter();

const isChat = computed(() => route.name == 'OrgChat' || route.name == 'OrgThreadChat' || route.name == 'OrgThreadChatPrivateMeet');
const isHome = computed(()=> route.name == 'OrgHome' || route.name == 'OrgThreadHome');
const isSettings = computed(()=> route.name?.toString().startsWith('OrgSettings'));
const isAI = computed(() => route.name === 'OrgAI');

const selectAiSession = (sessionId: string) => {
    loadSession(sessionId);
    router.push({ query: { ...route.query, showView: '1' } });
};

const startAiSession = () => {
    newSession();
    router.push({ query: { ...route.query, showView: '1' } });
};

// Point « non lu » sur le bouton Tâches : tâches assignées / modifiées
// (notifications TASK_ASSIGNED) dans l'espace ouvert.
const { getUnreadCountForSpaceTasks } = useNotification();
const unreadSpaceTasks = computed(() => getUnreadCountForSpaceTasks(String(route.params.spaceId ?? '')).value);

const showDropDown = ref<boolean>(false);
const showSearchModal = ref<boolean>(false);
const showAiSettings = ref<boolean>(false);

// Pages de paramètres listées pour ce membre ; la recherche des paramètres suit les mêmes règles.
const { canOpenSettings, nav: settingsNavGroups, canSeeRoute } = useSettingsNav(orgId);
const showSettingsNav = computed(() => isSettings.value && canOpenSettings.value);
const isSettingsSectionActive = (section: SettingsNavGroup['sections'][number]) =>
    route.name === section.node.route || section.children.some(c => c.route === route.name);
const settingsQuery = ref('');

// Mêmes conditions que l'affichage du bouton « Rechercher » : branche
// « espace » du template (ni paramètres, ni DM, ni IA) et hors accueil.
const canSearchSpace = computed(() =>
    openedOrg.value != null && !showSettingsNav.value && !isChat.value && !isAI.value && !isHome.value
);

// Ctrl+F (Cmd+F sur macOS) dans un espace ouvre la recherche de l'espace au
// lieu de la recherche native du navigateur, qui ne voit que les messages
// déjà chargés — et jamais leur contenu déchiffré hors écran. Un composant
// qui gère déjà le raccourci (ex. l'éditeur de code de FileViewer) appelle
// preventDefault() : on le laisse faire.
const onSearchShortcut = (e: KeyboardEvent) => {
    if (e.defaultPrevented || !canSearchSpace.value) return;
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return;
    e.preventDefault();
    showSearchModal.value = true;
};

onMounted(() => window.addEventListener('keydown', onSearchShortcut));
onBeforeUnmount(() => window.removeEventListener('keydown', onSearchShortcut));

const searchDMQuery = ref('');

// État partagé (survit au démontage/remontage de ThreadsBar entre les
// sections Tasks/Agenda/Home et le reste) — chargé une fois par session dans
// OrgLayout.vue, tenu à jour par son listener socket persistant. Avant ce
// changement, chaque ouverture du panneau DM refaisait l'appel réseau et
// repartait d'une liste vide, d'où le délai visible et le tri qui "sautait"
// une fois la réponse arrivée.
const { recentDMUsers } = useRecentDMs();

const sortedChatMembers = computed(() => {
    let members = openedOrg.value?.members || [];
    
    if (searchDMQuery.value) {
        const q = searchDMQuery.value.toLowerCase();
        members = members.filter(m => 
            m.user?.name?.toLowerCase().includes(q) || 
            m.user?.pseudo?.toLowerCase().includes(q)
        );
    }

    return [...members].sort((a, b) => {
        const aRecent = recentDMUsers.value.find(r => r.userId === a.userId);
        const bRecent = recentDMUsers.value.find(r => r.userId === b.userId);
        
        if (aRecent && bRecent) return new Date(bRecent.lastInteraction).getTime() - new Date(aRecent.lastInteraction).getTime();
        if (aRecent) return -1;
        if (bRecent) return 1;
        return 0;
    });
});

const showConfirmDelete = ref(false);
const sessionToDelete = ref<any>(null);

const handleDeleteClick = (session: any) => {
    sessionToDelete.value = session;
    showConfirmDelete.value = true;
};

const confirmDeleteAction = async () => {
    if (sessionToDelete.value) {
        await deleteSession(sessionToDelete.value.id);
        showConfirmDelete.value = false;
        sessionToDelete.value = null;
    }
};

const title = computed<string>(() => {
    if (isHome.value) return 'Accueil';
    else if (isChat.value) return 'Messages privés';
    else if (isSettings.value) return 'Paramètres';
    else if (isAI.value) return 'Synco AI';
    else 
    {
        const space = openedOrg.value?.spaces?.find((space: WorkSpace) => space.id == route.params.spaceId && space.orgId == route.params.orgId);
        if (!space) return 'Inconu';
        return space.name;
    }
})

const icon = computed(() => {
    if (isHome.value) return 'bi-house';
    else if (isChat.value) return 'bi-chat-dots';
    else if (isSettings.value) return 'bi-gear';
    else if (isAI.value) return 'bi-robot';
    else
    {
        const space = openedOrg.value?.spaces?.find((space: WorkSpace) => space.id == route.params.spaceId && space.orgId == route.params.orgId);
        if (!space) return 'Inconu';
        return space.logo;
    }
})

const threads = computed<Thread[]>(() => {
    if (isHome.value)
    {
        return openedOrg.value?.home?.threads || [];
    }
    else if (isChat.value) return []
    else if (isSettings.value || isAI.value) return []
    else
    {
        const space = openedOrg.value?.spaces?.find((space: WorkSpace) => space.id == route.params.spaceId && space.orgId == route.params.orgId);
        if (!space) return [];
        return space.threads;
    }
});


const threadsByCategory = computed(() => {

    const map: Record<string, Thread[]> = {};
    
    categories.value.forEach(cat => map[cat.id] = []);
    
    threads.value.forEach(thread => {
        if (map[thread.categoryId]) {
            map[thread.categoryId]?.push(thread);
        }
    });
    
    return map;

});


const categories = computed(() => {
    if (isHome.value)
    {
        return openedOrg.value?.home?.categories || [];
    }
    else if (isChat.value || isAI.value) return []
    else
    {
        const space = openedOrg.value?.spaces?.find((space: WorkSpace) => space.id == route.params.spaceId && space.orgId == route.params.orgId);
        if (!space) return [];
        return space.categories;
    }
});

const localCategories = ref<CategoryType[]>([...categories.value].sort((a, b) => a.index - b.index));

watch(categories, (newVal) => {
    localCategories.value = [...newVal].sort((a, b) => a.index - b.index);
}, { deep: true, immediate: true });

const onCategoriesChange = async () => {
    const socket = await useWSocket();
    
    const updatedCategories = localCategories.value.map((cat, index) => ({
        ...cat,
        index
    }));

    socket.value?.emit('update-categories', {
        orgId: route.params.orgId,
        spaceId: route.params.spaceId || null,
        categories: updatedCategories
    });
};

</script>
<style scoped>
.settings-group + .settings-group { margin-top: 0.75rem; }
.settings-group-name { padding: 0 0.5rem 0.25rem; font-size: 0.75rem; font-weight: 600; color: var(--text2); }
.settings-sub { display: block; width: 100%; padding: 0.3rem 0.5rem; border-radius: 0.5rem; font-size: 0.8rem; font-weight: 500; text-transform: lowercase; letter-spacing: 0.025em; color: var(--text2); transition: background-color 0.2s, color 0.2s; }
.settings-sub:hover { color: var(--text); background: color-mix(in srgb, var(--primary) 5%, transparent); }
.settings-sub.is-active { color: var(--primary); }
</style>
