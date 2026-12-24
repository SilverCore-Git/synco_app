<template>

    <div v-if="files.length > 0" class="mt-3 flex flex-col items-start gap-2 min-w-0 max-w-full">

        <VoiceMessage
            v-for="file in voiceFiles"
            :key="file.id"
            :file="file"
            @not-voice="notVoice.add(file.id)"
        />

        <div v-if="mediaFiles.length > 0" class="flex flex-wrap items-start gap-2 w-full">
            <MessageMedia
                v-for="file in mediaFiles"
                :key="file.id"
                :file="file"
                @open="(url: string) => lightbox = { url, fileName: file.originalName }"
            />
        </div>

        <div v-if="otherFiles.length > 0" class="flex flex-wrap gap-2 max-w-full">

            <div
                v-for="file in otherFiles"
                :key="file.id"
                class="
                    group/file relative flex items-center gap-3 p-2
                    rounded-lg border border-(--text)/10
                    bg-(--text)/3 hover:bg-(--text)/5 transition-all
                    max-w-full sm:max-w-sm min-w-0 overflow-hidden
                "
                :title="file.originalName"
            >

                <div class="w-10 h-10 shrink-0 flex items-center justify-center rounded bg-(--bg) border border-(--text)/5">

                    <i class="bi text-xl" :class="[ getFileInfo(file).color, getFileInfo(file).icon ]" />

                </div>

                <div class="flex flex-col min-w-0 flex-1 pr-2 cursor-default" :class="open ? 'cursor-pointer' : ''" @click="open?.(file)">
                    <span class="text-xs font-medium text-(--text) truncate min-w-0">
                        {{ $pf(file.originalName) }}
                    </span>
                    <span class="text-[10px] text-(--text2)">
                        {{ formatBytes(file.size) }}
                    </span>
                </div>

                <button
                    v-if="saveToSpace"
                    @click="saveToSpace(file)"
                    class="ml-auto p-1.5 rounded-md hover:bg-(--primary)/20 text-(--text2) hover:text-(--primary) transition-colors"
                    title="Enregistrer dans un espace"
                    aria-label="Enregistrer dans un espace"
                >
                    <i class="bi bi-folder-plus" />
                </button>

                <button
                    v-else-if="file.workspaceId"
                    @click="reveal(file)"
                    class="ml-auto p-1.5 rounded-md hover:bg-(--primary)/20 text-(--text2) hover:text-(--primary) transition-colors"
                    title="Afficher dans les fichiers"
                >
                    <i class="bi bi-folder2-open" />
                </button>

                <button
                    @click="download ? download(file) : downloadFile(file.id)"
                    :class="file.workspaceId || saveToSpace ? '' : 'ml-auto'"
                    class="p-1.5 rounded-md hover:bg-(--primary)/20 text-(--text2) hover:text-(--primary) transition-colors"
                    title="Télécharger"
                >
                    <i class="bi bi-download" />
                </button>

            </div>

        </div>

        <MediaLightbox
            v-if="lightbox"
            :url="lightbox.url"
            :file-name="lightbox.fileName"
            @close="lightbox = null"
        />

    </div>

</template>

<script setup lang="ts">

// Pièces jointes d'un message (DM comme salon) : les images / audios / vidéos
// de la liste blanche (mediaTypes.ts) sont affichés en ligne via
// MessageMedia, les autres fichiers gardent la carte « nom + taille +
// télécharger ».

import { computed, reactive, ref } from 'vue';
import type { StoredFile } from '@/types/types';
import { getFileInfo } from '@/assets/utils/getFileIcon';
import { downloadFile } from '@/assets/utils/downloadFile';
import { revealFileInFiles } from '@/composables/useReferenceNavigation';
import { useRouter } from 'vue-router';
import { getMediaKind } from '@/assets/utils/mediaTypes';
import { formatBytes } from '@/views/OrgSpace/components/SpaceStats/statsFormat';
import MessageMedia from './MessageMedia.vue';
import MediaLightbox from './MediaLightbox.vue';
import VoiceMessage from '@/components/voiceNote/VoiceMessage.vue';
import { mayBeVoiceNote } from '@/services/voice/voiceNotes';

const props = defineProps<{
    files: StoredFile[];
    /** Source de téléchargement fournie par l'appelant (ex. artefact de l'agent déchiffré sous CK) ; défaut : `downloadFile(file.id)`. */
    download?: (file: StoredFile) => void | Promise<void>;
    /** Action optionnelle « Enregistrer dans un espace » (remplace « Afficher dans les fichiers »). */
    saveToSpace?: (file: StoredFile) => void;
    /** Clic sur la carte (ex. ouvrir la visionneuse). */
    open?: (file: StoredFile) => void;
    /** Le message s'annonce comme un vocal (looksLikeVoiceMessage) : sa pièce jointe passe par le lecteur vocal. */
    voice?: boolean;
}>();

const lightbox = ref<{ url: string; fileName: string } | null>(null);

// « Afficher dans les fichiers » : seuls les fichiers d'un espace figurent
// dans un gestionnaire de fichiers (pas ceux des DM ni des salons
// d'organisation).
const router = useRouter();
const reveal = (file: StoredFile) => {
    if (file.workspaceId) revealFileInFiles(router, { id: file.id, spaceId: file.workspaceId });
};

// Vocal annoncé par le message : lecteur vocal tant que son manifeste chiffré le confirme, fichier ordinaire sinon.
const notVoice = reactive(new Set<string>());
const isVoice = (f: StoredFile) => !!props.voice && mayBeVoiceNote(f) && !notVoice.has(f.id);
const voiceFiles = computed(() => props.files.filter(isVoice));
const mediaFiles = computed(() => props.files.filter(f => !isVoice(f) && getMediaKind(f.mimeType) !== null));
const otherFiles = computed(() => props.files.filter(f => !isVoice(f) && getMediaKind(f.mimeType) === null));

</script>
