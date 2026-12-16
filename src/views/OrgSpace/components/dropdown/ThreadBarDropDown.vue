<script setup lang="ts">

import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { openedOrg } from '@/assets/var';
import type { WorkSpace } from '@/types/types';

import DropDown from '@/components/DropDown.vue';
import CreateNewCategory from '../popup/CreateNewCategory.vue';
import CreateNewThread from '../popup/CreateNewThread.vue';
import { useHerePermissions } from '@/composables/useHerePermissions';

const { canHere } = useHerePermissions();

// Plusieurs racines (menu + pop-ups) : la classe passée par ThreadsBar va au menu.
defineOptions({ inheritAttrs: false });

// Les pop-ups vivent HORS du contenu du menu : montées dedans, le menu (resté
// ouvert derrière) prenait le premier clic dans la pop-up pour un clic
// extérieur, se fermait et la démontait avec lui.
const categoryModal = ref<InstanceType<typeof CreateNewCategory> | null>(null);
const threadModal = ref<InstanceType<typeof CreateNewThread> | null>(null);


const route = useRoute();
const isHome = computed(()=> route.name == 'OrgHome' || route.name == 'OrgThreadHome');


const currentWorkspace = computed(() => {
    if (isHome.value) return { categories: openedOrg.value?.home.categories, threads: openedOrg.value?.home.threads, id: 'home', name: 'Accueil', logo: 'bi-house', orgId: route.params.orgId } as WorkSpace;
    else return openedOrg.value?.spaces?.find((space: WorkSpace) => space.id == route.params.spaceId && space.orgId == route.params.orgId);
});

</script>

<template>

    <DropDown v-bind="$attrs" align="mouse" click="right">

        <template #trigger>
            <slot name="trigger" />
        </template>

        <template #content>

            <button
                v-if="canHere('CATEGORY_MANAGE')"
                @click="categoryModal?.open()"
                class="dropdown-item-annimate dropdown-item-style"
            >
                <i class="bi bi-folder-plus mr-2" /> Créer une catégorie
            </button>

            <button
                v-if="canHere('THREAD_CREATE')"
                @click="threadModal?.open()"
                class="dropdown-item-annimate dropdown-item-style"
            >
                <i class="bi bi-plus-circle mr-2" /> Créer un salon
            </button>

        </template>

    </Dropdown>

    <CreateNewCategory
        v-if="canHere('CATEGORY_MANAGE')"
        ref="categoryModal"
        :index="(currentWorkspace?.categories?.length || 0) + 1"
        :key="'createNewCategory-' + currentWorkspace?.id"
    />

    <CreateNewThread
        v-if="canHere('THREAD_CREATE')"
        ref="threadModal"
        :index="(currentWorkspace?.threads?.length || 0) + 1"
        :categoryId="currentWorkspace?.categories?.[0]?.id || ''"
        :key="'createNewThread-' + currentWorkspace?.id"
    />

</template>