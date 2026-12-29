<template>
    <NodeViewWrapper as="span" class="doc-image" :class="{ 'doc-image--selected': selected }" data-drag-handle>
        <img v-if="url" :src="url" :alt="alt" :title="node.attrs.title || undefined" draggable="false" @error="failed = true">
        <span v-else-if="!failed" class="doc-image-placeholder" role="img" :aria-label="alt || 'Image'">
            <span class="w-4 h-4 rounded-full border-2 border-(--primary) border-t-transparent animate-spin" />
            Chargement de l'image…
        </span>
        <span v-else class="doc-image-placeholder doc-image-placeholder--error" role="img" :aria-label="alt || 'Image'">
            <i class="bi bi-image" aria-hidden="true" />
            {{ alt || 'Image' }} · inaccessible
        </span>
    </NodeViewWrapper>
</template>

<script setup lang="ts">
/** Image d'un document : fichier Synco déchiffré sur l'appareil, ou adresse https. */
import { computed, ref, watch } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { docImageUrl, syncoFileId } from '@/composables/useDocImages';

const props = defineProps(nodeViewProps);

const url = ref<string | null>(null);
const failed = ref(false);
const alt = computed(() => String(props.node.attrs.alt ?? ''));

let seq = 0;
watch(() => props.node.attrs.src, async (src) => {
    const mine = ++seq;
    url.value = null;
    failed.value = false;
    const fileId = syncoFileId(src);
    if (!fileId) {
        if (typeof src === 'string' && /^https:\/\//i.test(src)) url.value = src;
        else failed.value = true;
        return;
    }
    try {
        const u = await docImageUrl(fileId);
        if (mine === seq) url.value = u;
    } catch {
        if (mine === seq) failed.value = true;
    }
}, { immediate: true });
</script>
