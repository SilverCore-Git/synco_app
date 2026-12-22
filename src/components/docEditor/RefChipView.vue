<template>
    <NodeViewWrapper
        as="span"
        class="doc-ref-chip"
        :class="{ 'doc-ref-chip--restricted': !info.ok, 'doc-ref-chip--link': canOpen }"
        :data-kind="kind"
        :title="title"
        @click="onClick"
    >
        <SpaceLogo v-if="kind === 'space' && space" :name="$p(space.name)" :logo="space.logo" :size="14" />
        <i v-else class="bi" :class="icon" aria-hidden="true" />
        <span>{{ prefix }}{{ kind === 'space' ? $p(info.label) : info.label }}</span>
    </NodeViewWrapper>
</template>

<script setup lang="ts">
/** Référence Synco dans un document : chip au libellé résolu, qui ouvre sa cible (lecture seule, ou Ctrl/Cmd+clic). */
import { computed, watch } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { openedOrg } from '@/assets/var';
import { docRefLabel, ensureDocRefLabel } from '@/composables/useDocRefLabels';
import { isRefKind, type DocRefKind } from '@/services/docEditor/docNodes';
import SpaceLogo from '@/components/common/SpaceLogo.vue';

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
watch([kind, id], ([k, i]) => { if (i) ensureDocRefLabel(k, i); }, { immediate: true });

const info = computed(() => docRefLabel(kind.value, id.value));
const space = computed(() => (kind.value === 'space' ? openedOrg.value?.spaces?.find((s) => s.id === id.value) : undefined));
const icon = computed(() => ICONS[kind.value]);
const prefix = computed(() => (kind.value === 'user' || kind.value === 'role' ? '@' : ''));
const navigable = computed(() => info.value.ok && kind.value !== 'user' && kind.value !== 'role');
const canOpen = computed(() => navigable.value && !props.editor.isEditable);
const title = computed(() => {
    if (!info.value.ok) return `${KIND_NAMES[kind.value]} inaccessible`;
    if (!navigable.value) return KIND_NAMES[kind.value];
    return props.editor.isEditable ? `${KIND_NAMES[kind.value]} — Ctrl+clic pour ouvrir` : `Ouvrir : ${KIND_NAMES[kind.value].toLowerCase()}`;
});

function onClick(event: MouseEvent) {
    if (!navigable.value) return;
    if (props.editor.isEditable && !(event.ctrlKey || event.metaKey)) return; // en édition, un clic sélectionne
    event.preventDefault();
    event.stopPropagation();
    props.editor.storage.docMentions?.openRef?.({ kind: kind.value, id: id.value, spaceId: info.value.spaceId });
}
</script>
