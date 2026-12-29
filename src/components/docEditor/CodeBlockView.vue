<template>
    <NodeViewWrapper class="doc-code-block" :data-language="language || detected || undefined">
        <div class="doc-code-head" contenteditable="false">
            <SelectMenu
                v-if="editor.isEditable"
                class="doc-code-lang"
                :model-value="language"
                :options="options"
                :z-index="2600"
                align="right"
                searchable
                search-placeholder="Rechercher un langage"
                aria-label="Langage du bloc de code"
                @update:model-value="pick"
            />
            <span v-else class="doc-code-lang-label">{{ readLabel }}</span>
        </div>
        <pre><NodeViewContent as="code" :class="language ? `language-${language}` : undefined" /></pre>
    </NodeViewWrapper>
</template>

<script setup lang="ts">
/**
 * Bloc de code de l'éditeur Markdown : langage au choix (ou détecté, « Automatique »), coloration par
 * CodeBlockLowlight (docSchema.ts). Le langage choisi est l'attribut `language`, écrit après les ``` du Markdown.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import { CODE_LANGUAGES, canonicalLanguage, detectLanguage, languageLabel } from '@/services/docEditor/docCodeHighlight';

const props = defineProps(nodeViewProps);

const language = computed(() => canonicalLanguage(props.node.attrs.language));

/** Langage détecté quand aucun n'est choisi, recalculé un peu après la frappe (la détection essaie chaque langage). */
const detected = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
    () => [language.value, props.node.textContent] as const,
    ([lang, text], old) => {
        clearTimeout(timer);
        if (lang) { detected.value = null; return; }
        if (!old) { detected.value = detectLanguage(text); return; }
        timer = setTimeout(() => { detected.value = detectLanguage(text); }, 400);
    },
    { immediate: true },
);
onBeforeUnmount(() => clearTimeout(timer));

const options = computed<SelectMenuOption<string>[]>(() => {
    const auto: SelectMenuOption<string> = {
        value: '',
        label: detected.value ? `Automatique (${languageLabel(detected.value)})` : 'Automatique',
        icon: 'bi-magic',
    };
    const list: SelectMenuOption<string>[] = CODE_LANGUAGES.map((l) => ({ ...l }));
    // Langage écrit à la main dans le Markdown et absent de la liste : gardé tel quel.
    if (language.value && !list.some((o) => o.value === language.value)) list.unshift({ value: language.value, label: language.value });
    return [auto, ...list];
});

const readLabel = computed(() => (language.value ? languageLabel(language.value) : detected.value ? languageLabel(detected.value) : ''));

const pick = (value: string) => props.updateAttributes({ language: value || null });
</script>
