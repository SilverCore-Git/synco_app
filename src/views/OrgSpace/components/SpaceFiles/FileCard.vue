<template>

    <div 
        v-bind="$attrs"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointerleave="onPointerUp"
        @click="handleClick"
        @contextmenu.prevent.stop="handleContextMenu"
        :class="[
            draggedFileId === file.id ? 'opacity-40 grayscale-50' : '',
            'max-w-full group flex items-center gap-3 p-3 bg-(--bg2)/40 border rounded-xl transition-all cursor-pointer shadow-sm select-none',
            isSelected 
                ? 'border-(--primary) bg-(--primary)/10'
                : 'border-(--border-color) hover:border-(--primary)/50 hover:bg-(--primary)/5',
            isDropdownOpen && !isSelected ? 'border-(--primary)/50 bg-(--primary)/5' : ''
        ]"
    >
        <!-- Selection Checkbox (Only visible in selection mode) -->
        <button 
            v-if="isSelectionMode"
            @click.stop="$emit('toggle-select')"
            class="shrink-0 w-5 h-5 rounded border flex items-center justify-center transition-all duration-200"
            :class="[
                isSelected 
                    ? 'bg-(--primary) border-(--primary) text-white' 
                    : 'border-(--text)/30 hover:border-(--primary) text-transparent'
            ]"
        >
            <i v-if="isSelected" class="bi bi-check text-sm" />
        </button>

        <div 
            @click.stop="onOpenClick"
            class="
                w-10 h-10 flex items-center justify-center 
                rounded-lg bg-black/20 border border-(--border-color) shrink-0 hover:bg-black/30 transition-colors
            "
        >
            <i 
                :class="[getFileInfo(file).icon, getFileInfo(file).color]" 
                class="text-xl transition-transform group-hover:scale-110 duration-300" 
            />
        </div>

        <div class="flex-1 min-w-0" @click.stop="onOpenClick">
            <div class="flex items-center gap-1.5">
                <p class="text-sm font-semibold text-(--text) truncate hover:text-(--primary) transition-colors">{{ file.originalName }}</p>
                <i v-if="file._count?.filePermissions" class="bi bi-shield-lock-fill text-xs text-(--primary)" title="Permissions spécifiques" />
            </div>
            <div class="flex items-center gap-2 text-[9px] font-bold text-(--text2) uppercase tracking-tighter mt-1">
                <span>{{ formatSize(file.size) }}</span>
                <span>•</span>
                <span>{{ file.originalName.split('.').pop() }}</span>
                <template v-if="file.createdAt">
                    <span>•</span>
                    <span>{{ formatDate(file.createdAt) }}</span>
                </template>
            </div>
        </div>

        <div 
            class="flex items-center gap-1 transition-opacity pr-1"
            :class="isDropdownOpen || showParentFolder ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'"
        >
            <!-- Carte citée dans un message (&fichier) : accès direct au dossier qui contient le fichier. -->
            <button
                v-if="showParentFolder && file.workspaceId"
                class="w-8 h-8 rounded-lg hover:bg-(--primary)/10 flex items-center justify-center transition-colors hover:text-(--primary)"
                title="Ouvrir le dossier parent"
                aria-label="Ouvrir le dossier parent"
                @click.stop="openParentFolder"
            >
                <i class="bi bi-folder2-open text-lg" />
            </button>
            <button class="w-8 h-8 rounded-lg hover:bg-(--primary)/10 flex items-center justify-center transition-colors hover:text-(--primary)" @click.stop="downloadFile(file.id)">
                <i class="bi bi-download text-lg" />
            </button>

            <DropDown ref="dropdownRef" align="mouse" @click.stop @toggled="onDropdownToggled">
                <template #trigger>
                    <button class="w-8 h-8 rounded-lg hover:bg-(--primary)/10 flex items-center justify-center transition-colors hover:text-(--primary)">
                        <i class="bi bi-three-dots-vertical text-lg" />
                    </button>
                </template>
                <template #content>
                    <button 
                        v-if="!isSelectionMode"
                        @click="$emit('toggle-select')"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-check2-square" />
                        Sélectionner
                    </button>
                    <button 
                        @click="showEditFile = true"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-pencil" />
                        Renommer
                    </button>
                    <button 
                        @click="showFileInfo(file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-info-circle" />
                        Voir les infos
                    </button>
                    <button 
                        v-if="user?.id === file.ownerId"
                        @click="$emit('show-permissions', file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-shield-lock" />
                        Gérer les accès
                    </button>
                    <button
                        v-if="canShareLink"
                        @click="$emit('request-link', file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-link-45deg" />
                        Lien de téléchargement
                    </button>
                    <button 
                        v-if="file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf'"
                        @click="showWatermarkFile = true"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-shield-lock" />
                        Ajouter un filigrane
                    </button>
                    <button
                        v-if="file.messageId || file.dmMessageId"
                        @click="viewMessagesWithFile(file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-chat-left" />
                        Voir le message
                    </button>
                    <button
                        @click="$emit('request-share', file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2"
                    >
                        <i class="bi bi-send" />
                        Transférer
                    </button>
                    <AskSyncoMenuItem :context="{ kind: 'file', id: file.id, name: file.originalName, detail: file.mimeType, spaceId: file.workspaceId ?? undefined }" />
                    <button
                        @click="deleteFile(file)"
                        class="dropdown-item-annimate dropdown-item-style gap-2 text-red-500! hover:bg-red-500/5!"
                    >
                        <i class="bi bi-trash" />
                        Supprimer
                    </button>
                </template>
            </DropDown>
        </div>

    </div>

    <EditFile
        :is-open="showEditFile"
        :file="file"
        @close="showEditFile = false"
    />

    <WatermarkFile
        v-if="showWatermarkFile"
        :is-open="showWatermarkFile"
        :file="file"
        @close="showWatermarkFile = false"
        @created="onFileWatermarked"
    />

    <FileViewer
        :is-open="showViewer"
        :file="file"
        :show-parent-folder="showParentFolder"
        @close="showViewer = false"
        @updated="onFileUpdated"
        @deleted="emit('file-deleted', file.id)"
    />

</template>

<script lang="ts" setup>

import { useRouter, useRoute } from 'vue-router';
import { user } from '@/assets/var';
import { getFileInfo } from '@/assets/utils/getFileIcon';
import { downloadFile } from '@/assets/utils/downloadFile';
import DropDown from '@/components/DropDown.vue';
import AskSyncoMenuItem from '@/components/agentDock/AskSyncoMenuItem.vue';
import EditFile from '../popup/EditFile.vue';
import WatermarkFile from '../popup/WatermarkFile.vue';
import FileViewer from '../popup/FileViewer.vue';
import type { StoredFile } from '@/types/types';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import { ref } from 'vue';
import { useShareLinkAction } from '@/composables/useShareLinkAction';
import { revealFileInFiles } from '@/composables/useReferenceNavigation';

const toast = useToast();
const router = useRouter();
const route = useRoute();

const showEditFile = ref<boolean>(false);
const showWatermarkFile = ref<boolean>(false);
const showViewer = ref<boolean>(false);
const isDropdownOpen = ref<boolean>(false);
const dropdownRef = ref<any>(null);

const handleContextMenu = (e: MouseEvent) => {
    dropdownRef.value?.toggleDropdown(e);
};

const props = defineProps<{
    file: StoredFile,
    draggedFileId: string | number | null,
    isSelected?: boolean,
    isSelectionMode?: boolean,
    // Affiche le bouton « Ouvrir le dossier parent » (cartes citées via & dans un message).
    showParentFolder?: boolean
}>();

const openParentFolder = () => {
    if (props.file.workspaceId) revealFileInFiles(router, { id: props.file.id, spaceId: props.file.workspaceId });
};

const emit = defineEmits(['file-deleted', 'show-file-info', 'file-watermarked', 'toggle-select', 'range-select', 'request-delete', 'show-permissions', 'request-share', 'request-link']);

const { canShareLink, checkShareLink } = useShareLinkAction(() => ({
    kind: 'file',
    id: props.file.id,
    ownerId: props.file.ownerId,
    attachment: !!(props.file.messageId || props.file.dmMessageId || (props.file as { taskId?: string }).taskId),
}));

const onDropdownToggled = (open: boolean) => {
    isDropdownOpen.value = open;
    if (open) void checkShareLink();
};

let longPressTimer: any = null;

const onPointerDown = (e: PointerEvent) => {
    // Only left click or touch
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // CTRL/CMD/MAJ : c'est un clic de sélection, pas un appui long.
    if (selectionModifier(e)) return;
    longPressTimer = setTimeout(() => {
        if (!props.isSelected) {
            emit('toggle-select');
            // Provide haptic feedback on mobile if supported
            if (navigator.vibrate) navigator.vibrate(50);
        }
    }, 500);
};

const onPointerUp = () => {
    if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
    }
};

// CTRL/CMD → (dé)sélectionne l'élément cliqué. MAJ → sélectionne toute la
// plage entre le dernier élément sélectionné et celui-ci.
const selectionModifier = (e: MouseEvent | PointerEvent): 'toggle' | 'range' | null => {
    if (e.ctrlKey || e.metaKey) return 'toggle';
    if (e.shiftKey) return 'range';
    return null;
};

const handleClick = (e: MouseEvent) => {
    const modifier = selectionModifier(e);

    if (modifier) {
        // Empêche la navigation/l'ouverture portée par les parents
        e.stopPropagation();
        e.preventDefault();
        emit(modifier === 'range' ? 'range-select' : 'toggle-select');
        return;
    }

    if (props.isSelectionMode) {
        emit('toggle-select');
    }
};

// Nom et icône ouvrent l'aperçu, sauf avec CTRL/MAJ où le clic sert à sélectionner.
const onOpenClick = (e: MouseEvent) => {
    if (selectionModifier(e)) {
        handleClick(e);
        return;
    }
    showViewer.value = true;
};

const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const formatDate = (date: string | Date) => {
    const d = new Date(date);
    return d.toLocaleDateString('fr-FR', { 
        day: '2-digit', 
        month: '2-digit', 
        year: 'numeric' 
    });
};

// Show file info - emit event for parent to handle
const showFileInfo = (file: StoredFile) => {
    emit('show-file-info', file);
};



// View message that contains this file
const viewMessagesWithFile = async (file: StoredFile) => {
    try {
        if (!file.workspaceId) {
            toast.show('Ce fichier n\'est pas lié à un espace', 'error');
            return;
        }
        
        // Fetch messages containing this file
        const response = await sfetch(`/api/spaces/${file.workspaceId}/files/${file.id}/messages`, {
            method: 'GET'
        });
        
        const data = await response.json();
        
        // If there are thread messages, navigate to the space thread
        if (data.threadMessages && data.threadMessages.length > 0) {
            const firstThreadMessage = data.threadMessages[0];
            router.push({
                name: 'SpaceThreadView',
                params: { 
                    orgId: route.params.orgId,
                    spaceId: file.workspaceId,
                    threadId: firstThreadMessage.threadId 
                },
                query: { select: firstThreadMessage.id }
            });
        } 
        // If there are DM messages, navigate to the DM chat
        else if (data.dmMessages && data.dmMessages.length > 0) {
            const dm = data.dmMessages[0];
            router.push({
                name: 'OrgThreadChat',
                params: { 
                    orgId: route.params.orgId,
                    userId: dm.senderId
                },
                query: { select: dm.id }
            });
        }
        else {
            toast.show('Aucun message ne contient ce fichier', 'info');
        }
    } catch (error) {
        console.error('Error fetching file messages:', error);
        toast.show('Erreur lors de la récupération des messages', 'error');
    }
};

// Delete file
const deleteFile = (file: StoredFile) => {
    emit('request-delete', file);
};

const onFileUpdated = (updatedMetadata: any) => {
    Object.assign(props.file, updatedMetadata);
};

const onFileWatermarked = (newFileMetadata: StoredFile) => {
    // Émettre un événement pour indiquer au composant parent (SpaceFiles) qu'un nouveau fichier a été créé
    emit('file-watermarked', newFileMetadata);
};

</script>