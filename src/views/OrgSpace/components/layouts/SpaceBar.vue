<script setup lang="ts">

import SpaceBarBTN from '../common/SpaceBarBTN.vue';
import DropDown from '@/components/DropDown.vue';
import { useNotificationMutes } from '@/composables/useNotificationMutes';
import MuteMenuItems from '@/components/common/MuteMenuItems.vue';
import OpenInTabMenuItem from '@/components/common/OpenInTabMenuItem.vue';
import { useRoute, useRouter } from 'vue-router';
import CreateNewSpace from '../popup/CreateNewSpace.vue';
import { openedOrg, todoEnabled, aiEnabled, agendaEnabled, whiteboardEnabled, user, userCardHeight } from '@/assets/var';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import { useNotification } from '@/composables/useNotification';
import draggable from 'vuedraggable';
import { ref, watch } from 'vue';
import type { WorkSpace } from '@/types/types';
import sfetch from '@/assets/utils/sfetch';
import { useSettingsAccess } from '@/composables/useSettingsAccess';
import { computed } from 'vue';
import { useVoicePresence } from '@/composables/useVoicePresence';

const router = useRouter();
const route = useRoute();
const orgId = computed(() => openedOrg.value?.id);
const { canOpenSettings } = useSettingsAccess(orgId);
const { getUnreadCountBySpaceId, getUnreadCountForTasks, getUnreadCountForDMs } = useNotification();
const { refreshForOrg, spaceHasVoiceActivity } = useVoicePresence();
const { floating: floatingWhiteboard, minimized: whiteboardMinimized, openWhiteboard } = useWhiteboardLauncher();
const whiteboardOpenHere = computed(() => !!orgId.value && floatingWhiteboard.value?.orgId === orgId.value && !whiteboardMinimized.value);
// Salons/espaces muets : pas de pastille pour les simples messages, les
// mentions passent via getUnreadCountBySpaceId (cf. Category.vue).
const { isSpaceMuted, isThreadMuted } = useNotificationMutes();

const localSpaces = ref<WorkSpace[]>([]);

watch(() => openedOrg.value?.spaces, () => {
    if (!openedOrg.value) return;
    const order = user.value?.data?.workspaceOrder?.[openedOrg.value.id] || [];
    localSpaces.value = [...(openedOrg.value.spaces || [])].sort((a, b) => {
        const indexA = order.indexOf(a.id);
        const indexB = order.indexOf(b.id);
        if (indexA === -1 && indexB === -1) return 0;
        if (indexA === -1) return 1;
        if (indexB === -1) return -1;
        return indexA - indexB;
    });
}, { immediate: true, deep: true });

// Au (re)chargement de l'org, on demande un instantané socket de chaque
// salon vocal pour savoir qui est déjà en vocal, même sans avoir nous-même
// rejoint un appel depuis ce rechargement de page.
watch(() => openedOrg.value?.id, (id) => {
    if (id) refreshForOrg();
}, { immediate: true });

const onSpaceOrderChange = async () => {
    if (!openedOrg.value) return;
    if (!user.value) return;
    
    const newOrder = localSpaces.value.map(s => s.id);
    
    if (!user.value.data) user.value.data = { status: 'online' };
    if (!user.value.data.workspaceOrder) user.value.data.workspaceOrder = {};
    user.value.data.workspaceOrder[openedOrg.value.id] = newOrder;
    
    await sfetch('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
            data: {
                workspaceOrder: user.value.data.workspaceOrder
            }
        })
    });
};


</script>

<template>

    <nav
        v-if="openedOrg"
        class="
            h-full min-w-17 bg-(--bg)
            flex justify-start items-center flex-col pt-2.5
            animate-sidebar-reveal
        "
    >

        <ul data-reveal-list
            class="flex justify-start items-center flex-col gap-2 h-full w-full overflow-y-auto *:shrink-0"
            :style="{ paddingBottom: userCardHeight + 16 + 'px' }"
        >

            <RouterLink to="/" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-arrow-bar-left"
                    label="Revenir aux organisation"
                    redhover
                    @click="openedOrg = null"
                />
            </RouterLink>

            <RouterLink v-if="canOpenSettings" :to="`/${openedOrg.id}/settings?showView=0`" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-gear"
                    label="Paramètres"
                    :active="route.name?.toString().startsWith('OrgSettings')"
                    iconFillOnActive
                />
            </RouterLink>

            <hr class="shrink-0 w-8 h-0.5 bg-(--text)/50 border-none rounded-full my-2" />

            <RouterLink :to="`/${openedOrg.id}/home?showView=1`" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-house"
                    label="Général"
                    iconFillOnActive
                    :active="route.name === 'OrgHome' || route.name === 'OrgThreadHome'"
                    :hasUnread="openedOrg?.home?.threads?.some((t: any) => t.hasUnread && !isThreadMuted(t.id))"
                />
            </RouterLink>

            <RouterLink :to="`/${openedOrg.id}/chat?showView=0`" class="relative shrink-0">
                <SpaceBarBTN
                    icon="bi-chat-dots"
                    label="Messages privées"
                    :active="route.name === 'OrgChat' || route.name === 'OrgThreadChat'"
                    iconFillOnActive
                    :hasUnread="getUnreadCountForDMs > 0"
                />
            </RouterLink>

            <RouterLink v-if="todoEnabled" :to="`/${openedOrg.id}/tasks?showView=1`" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-list-check"
                    label="Mes Tâches"
                    :active="route.name === 'TasksGlobal' || route.name === 'TasksGlobalArchived'"
                    :hasUnread="getUnreadCountForTasks > 0"
                />
            </RouterLink>

            <RouterLink v-if="agendaEnabled" :to="`/${openedOrg.id}/agenda?showView=1`" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-calendar3"
                    label="Agenda"
                    :active="route.name === 'AgendaGlobal'"
                />
            </RouterLink>

            <!-- Pas de page : le tableau s'ouvre en fenêtre (flottante, détachée ou native), comme Ctrl+Maj+B. -->
            <SpaceBarBTN
                v-if="whiteboardEnabled"
                class="shrink-0"
                icon="bi-easel"
                label="Tableau blanc (Ctrl+Maj+B)"
                :active="whiteboardOpenHere"
                @click="openWhiteboard({ orgId: openedOrg.id })"
            />

            <RouterLink v-if="aiEnabled" :to="`/${openedOrg.id}/ai?showView=0`" class="shrink-0">
                <SpaceBarBTN
                    icon="bi-robot"
                    label="Synco AI"
                    :active="route.name === 'OrgAI'"
                />
            </RouterLink>
            
            <hr class="shrink-0 w-8 h-0.5 bg-(--text)/50 border-none rounded-full my-2" />

            <draggable
                v-model="localSpaces"
                item-key="id"
                group="workspaces"
                @change="onSpaceOrderChange"
                ghost-class="opacity-50"
                drag-class="cursor-grabbing"
                data-reveal-sublist class="shrink-0 flex flex-col gap-2 w-full"
            >
                <template #item="{ element: space }">
                    <RouterLink
                        :to="`/${openedOrg.id}/${space.id}?showView=0`"
                        class="w-full shrink-0 flex justify-center cursor-grab active:cursor-grabbing"
                    >
                        <DropDown click="right" align="left">
                            <template #trigger>
                                <SpaceBarBTN
                                    :key="'space-' + space.id + '-btn'"
                                    :icon="space.logo!"
                                    :label="space.name"
                                    :active="route.path.includes(space.id)"
                                    :hasUnread="getUnreadCountBySpaceId(space.id).value > 0 || (!isSpaceMuted(space.id) && space.threads?.some((t: any) => t.hasUnread && !isThreadMuted(t.id)))"
                                    :inVoice="spaceHasVoiceActivity(space.id)"
                                    :muted="isSpaceMuted(space.id)"
                                />
                            </template>
                            <template #content>
                                <OpenInTabMenuItem :to="`/${openedOrg.id}/${space.id}?showView=0`" separator />
                                <MuteMenuItems kind="space" :id="space.id" />
                            </template>
                        </DropDown>
                    </RouterLink>
                </template>
            </draggable>

            <CreateNewSpace>
                <SpaceBarBTN
                    icon="bi-plus"
                    label="Créer un nouvel espace"
                />
            </CreateNewSpace>

        </ul>

    </nav>

    <!-- loader -->
    <nav
        v-else
        class="
            h-full min-w-17 bg-(--bg) border-r border-(--border-color)
            flex justify-start items-center flex-col pt-2.5
        "
    >

        <ul data-reveal-list
            class="flex justify-start items-center flex-col gap-2 h-full w-full overflow-y-auto *:shrink-0"
            :style="{ paddingBottom: userCardHeight + 16 + 'px' }"
        >

            <SpaceBarBTN
                icon="bi-arrow-bar-left"
                label="Revenir aux organisation"
                redhover
                @click="openedOrg = null, router.push('/')"
            />

            <div
                v-if="canOpenSettings"
                class="                
                    relative flex items-center justify-center 
                    w-12 h-12 cursor-pointer transition-all duration-300 ease-out
                    bg-(--bg2) rounded-xl overflow-hidden border border-(--primary-dark) animate-pulse
                "
            />

            <hr class="shrink-0 w-8 h-0.5 bg-(--text)/50 border-none rounded-full my-2" />

            <div 
                v-for="i in 2"
                :key="i"
                class="                
                    relative flex items-center justify-center 
                    w-12 h-12 cursor-pointer transition-all duration-300 ease-out
                    bg-(--bg2) rounded-xl overflow-hidden border border-(--primary-dark) animate-pulse
                "
            />
            
            <hr class="shrink-0 w-8 h-0.5 bg-(--text)/50 border-none rounded-full my-2" />

            <div 
                v-for="i in 5"
                :key="i"
                class="                
                    relative flex items-center justify-center 
                    w-12 h-12 cursor-pointer transition-all duration-300 ease-out
                    bg-(--bg2) rounded-xl overflow-hidden border border-(--primary-dark) animate-pulse
                "
            />


        </ul>

    </nav>

</template>