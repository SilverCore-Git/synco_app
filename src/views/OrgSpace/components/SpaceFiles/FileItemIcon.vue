<template>
    <!-- Vignette 40 px des cartes du gestionnaire de fichiers. Fichier : icône et couleur de getFileIconFor.
         Dossier : teinte du dossier. Le slot remplace l'icône (ex. crayon au survol dans FolderCard). -->
    <div
        class="w-10 h-10 flex items-center justify-center rounded-lg shrink-0"
        :class="kind === 'folder' ? folderTint(color) : 'bg-black/20 border border-(--border-color)'"
    >
        <slot>
            <i v-if="kind === 'folder'" class="bi bi-folder-fill text-xl" aria-hidden="true" />
            <i v-else class="text-xl transition-transform group-hover:scale-110 duration-300" :class="[info.icon, info.color]" aria-hidden="true" />
        </slot>
    </div>
</template>

<script setup lang="ts">

import { computed } from 'vue';
import { getFileIconFor } from '@/assets/utils/getFileIcon';
import { folderTint } from './folderColors';

const props = defineProps<{
    kind: 'file' | 'folder';
    /** Nom du fichier (extension comprise), pour l'icône. */
    name?: string;
    mimeType?: string | null;
    /** Couleur du dossier (Folder.color). */
    color?: string | null;
}>();

const info = computed(() => getFileIconFor(props.name ?? '', props.mimeType));

</script>
