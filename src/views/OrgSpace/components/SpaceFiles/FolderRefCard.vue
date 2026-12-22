<template>

    <FileItemCard @click="openFolder">
        <FileItemIcon kind="folder" :color="folder.color" />

        <div class="flex-1 min-w-0">
            <div class="flex items-center gap-1.5">
                <p class="text-sm font-semibold text-(--text) truncate group-hover:text-(--primary) transition-colors">{{ folder.name }}</p>
                <i v-if="folder._count?.folderPermissions" class="bi bi-shield-lock-fill text-xs text-(--primary)" title="Permissions spécifiques" />
            </div>
            <p class="text-[9px] text-(--text2) font-bold uppercase tracking-tighter mt-1">Dossier</p>
        </div>

        <i class="bi bi-box-arrow-up-right text-(--text2) opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />

    </FileItemCard>

</template>

<script lang="ts" setup>

// Carte légère pour une référence <folder:id> dans un message — contrairement
// à FolderCard.vue (grille du file manager), pas de sélection/drag&drop/menu
// contextuel : un seul geste utile ici, ouvrir le dossier dans le gestionnaire
// de fichiers (voir useReferenceNavigation.ts).

import { useRouter } from 'vue-router';
import { openedOrg } from '@/assets/var';
import type { Folder } from '@/types/types';
import FileItemCard from './FileItemCard.vue';
import FileItemIcon from './FileItemIcon.vue';

const props = defineProps<{
    folder: Folder;
}>();

const router = useRouter();

const openFolder = () => {
    const orgId = openedOrg.value?.id;
    if (!orgId || !props.folder.workspaceId) return;
    router.push({
        name: 'SpaceFiles',
        params: { orgId, spaceId: props.folder.workspaceId },
        query: { showView: '1', folderId: props.folder.id },
    });
};

</script>
