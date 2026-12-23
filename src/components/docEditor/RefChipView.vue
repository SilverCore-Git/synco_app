<template>
    <!-- Seule sur sa ligne (tâche, fichier, dossier) : la vraie carte des messages. -->
    <NodeViewWrapper
        v-if="asCard"
        as="span"
        class="doc-ref-card"
        :data-kind="kind"
        @click.capture="onCardClick"
    >
        <TaskCard v-if="kind === 'task' && card.status === 'ok' && card.data" :task="(card.data as Task)" class="cursor-pointer" />
        <FileCard
            v-else-if="kind === 'file' && card.status === 'ok' && card.data"
            :file="(card.data as StoredFile)"
            :dragged-file-id="null"
            show-parent-folder
        />
        <FolderRefCard v-else-if="kind === 'folder' && card.status === 'ok' && card.data" :folder="(card.data as Folder)" />
        <span v-else class="doc-ref-chip" :class="{ 'doc-ref-chip--restricted': card.status === 'error' }">
            <i class="bi" :class="icon" aria-hidden="true" />
            <span>{{ card.status === 'error' ? `${KIND_NAMES[kind]} inaccessible` : 'Chargement…' }}</span>
        </span>
    </NodeViewWrapper>

    <NodeViewWrapper
        v-else
        as="span"
        class="doc-ref-chip"
        :class="{ 'doc-ref-chip--restricted': !info.ok, 'doc-ref-chip--link': canOpen }"
        :data-kind="kind"
        :title="title"
        @click="onChipClick"
    >
        <SpaceLogo v-if="kind === 'space' && space" :name="$p(space.name)" :logo="space.logo" :size="14" />
        <i v-else class="bi" :class="icon" aria-hidden="true" />
        <span>{{ prefix }}{{ kind === 'space' ? $p(info.label) : info.label }}</span>
    </NodeViewWrapper>
</template>

<script setup lang="ts">
/**
 * Référence Synco dans un document. Au fil du texte, une pastille au libellé résolu ; seule sur sa ligne, une
 * tâche, un fichier ou un dossier prend la forme de sa carte, comme dans les messages (décoration posée par
 * docRefCards.ts). Un clic ouvre la cible : profil d'un membre, fichier par-dessus le document, salon, tâche,
 * dossier ou espace (le document est alors enregistré et fermé, voir FileViewer.openDocRef).
 */
import { computed, watch } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { openedOrg } from '@/assets/var';
import { docRefLabel, ensureDocRefLabel } from '@/composables/useDocRefLabels';
import { ensureRefCard, refCardState } from '@/composables/useReferenceCards';
import { openProfile } from '@/composables/useProfile';
import { isRefKind, type DocRefKind } from '@/services/docEditor/docNodes';
import { REF_CARD_KINDS } from '@/services/docEditor/docRefCards';
import SpaceLogo from '@/components/common/SpaceLogo.vue';
import TaskCard from '@/views/OrgSpace/components/SpaceTasks/TaskCard.vue';
import FileCard from '@/views/OrgSpace/components/SpaceFiles/FileCard.vue';
import FolderRefCard from '@/views/OrgSpace/components/SpaceFiles/FolderRefCard.vue';
import type { Folder, StoredFile, Task, User } from '@/types/types';

const props = defineProps(nodeViewProps);

const ICONS: Record<DocRefKind, string> = {
    user: 'bi-person-fill', role: 'bi-shield-fill', thread: 'bi-hash', task: 'bi-check2-square',
    file: 'bi-file-earmark-fill', folder: 'bi-folder-fill', space: 'bi-grid-fill',
};
const KIND_NAMES: Record<DocRefKind, string> = {
    user: 'Membre', role: 'Rôle', thread: 'Salon', task: 'Tâche', file: 'Fichier', folder: 'Dossier', space: 'Espace',
};

const kind = computed<DocRefKind>(() => (isRefKind(props.node.attrs.kind) ? props.node.attrs.kind : 'user'));
const id = computed(() => String(props.node.attrs.id ?? ''));

const asCard = computed(() =>
    REF_CARD_KINDS.has(kind.value) && (props.decorations as readonly { spec?: { refCard?: boolean } }[]).some((d) => d.spec?.refCard));
const card = computed(() => refCardState(kind.value as 'task' | 'file' | 'folder', id.value));

watch([kind, id], ([k, i]) => { if (i) ensureDocRefLabel(k, i); }, { immediate: true });
watch([asCard, kind, id], ([c, k, i]) => { if (c && i) void ensureRefCard(k as 'task' | 'file' | 'folder', i); }, { immediate: true });

const info = computed(() => docRefLabel(kind.value, id.value));
const space = computed(() => (kind.value === 'space' ? openedOrg.value?.spaces?.find((s) => s.id === id.value) : undefined));
const icon = computed(() => ICONS[kind.value]);
const prefix = computed(() => (kind.value === 'user' || kind.value === 'role' ? '@' : ''));
const member = computed(() => (kind.value === 'user' ? openedOrg.value?.members?.find((m) => m.userId === id.value)?.user as User | undefined : undefined));
const canOpen = computed(() => info.value.ok && kind.value !== 'role' && (kind.value !== 'user' || !!member.value));
const title = computed(() => {
    if (!info.value.ok) return `${KIND_NAMES[kind.value]} inaccessible`;
    if (kind.value === 'user') return member.value ? 'Voir le profil' : KIND_NAMES.user;
    if (!canOpen.value) return KIND_NAMES[kind.value];
    return `Ouvrir : ${KIND_NAMES[kind.value].toLowerCase()}`;
});

const openRef = () => props.editor.storage.docMentions?.openRef?.({ kind: kind.value, id: id.value, spaceId: info.value.spaceId });

function onChipClick(event: MouseEvent) {
    if (!canOpen.value) return;
    event.preventDefault();
    event.stopPropagation();
    if (kind.value === 'user') openProfile(member.value!, event);
    else openRef();
}

/**
 * Carte de tâche ou de dossier : leur propre clic changerait de page derrière le document resté ouvert, d'où ce
 * détour par openRef (enregistrer, fermer, puis naviguer). La carte de fichier garde son clic : elle ouvre le
 * fichier par-dessus, sans quitter le document.
 */
function onCardClick(event: MouseEvent) {
    if (kind.value === 'file' || card.value.status !== 'ok') return;
    event.preventDefault();
    event.stopPropagation();
    openRef();
}
</script>
