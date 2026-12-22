<template>
    <NodeViewWrapper class="doc-callout" :data-kind="kind">
        <button
            v-if="editor.isEditable"
            type="button"
            contenteditable="false"
            class="doc-callout-icon"
            :title="`${meta.label} : cliquer pour changer de type`"
            :aria-label="`Encadré ${meta.label}, changer de type`"
            @mousedown.prevent
            @click="cycle"
        >
            <i class="bi" :class="meta.icon" aria-hidden="true" />
        </button>
        <span v-else contenteditable="false" class="doc-callout-icon" :title="meta.label">
            <i class="bi" :class="meta.icon" aria-hidden="true" />
        </span>
        <NodeViewContent class="doc-callout-body" />
    </NodeViewWrapper>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { CALLOUT_KINDS, isCalloutKind, type CalloutKind } from '@/services/docEditor/docNodes';

const props = defineProps(nodeViewProps);

const META: Record<CalloutKind, { label: string; icon: string }> = {
    note: { label: 'Note', icon: 'bi-info-circle' },
    tip: { label: 'Astuce', icon: 'bi-lightbulb' },
    important: { label: 'Important', icon: 'bi-bookmark-star' },
    warning: { label: 'Attention', icon: 'bi-exclamation-triangle' },
    caution: { label: 'Danger', icon: 'bi-exclamation-octagon' },
};

const kind = computed<CalloutKind>(() => (isCalloutKind(props.node.attrs.kind) ? props.node.attrs.kind : 'note'));
const meta = computed(() => META[kind.value]);

const cycle = () => {
    const next = CALLOUT_KINDS[(CALLOUT_KINDS.indexOf(kind.value) + 1) % CALLOUT_KINDS.length]!;
    props.updateAttributes({ kind: next });
};
</script>
