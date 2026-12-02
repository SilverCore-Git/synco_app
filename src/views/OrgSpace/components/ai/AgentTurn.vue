<template>

    <div class="flex flex-col gap-2">

        <!-- Étapes visibles (15 §1.4) : une seule carte en tête du tour, mise à jour en place par chaque `update_steps`. -->
        <StepsCard v-if="steps.length" :steps="steps" class="mb-2" />

        <template v-for="(part, i) in shown" :key="i">

            <div v-if="part.type === 'text' && part.text" class="flex gap-3">
                <TimelineGutter status="text" :is-last="isLastPart(i)" />
                <MarkdownRender :content="part.text" class="flex-1 min-w-0 pb-4" />
            </div>

            <ToolStepItem
                v-else-if="part.type === 'tool'"
                :tool="part.tool"
                :is-last="isLastPart(i)"
                @open-task="(t) => $emit('open-task', t)"
            />

            <ThinkingStepItem
                v-else-if="part.type === 'thinking'"
                :part="part"
                :is-last="isLastPart(i)"
            />

            <div v-else-if="part.type === 'plan'" class="flex gap-3">
                <TimelineGutter status="done" :is-last="isLastPart(i)" />
                <div class="flex-1 min-w-0 pb-4"><slot name="plan" :tool-call-id="part.toolCallId" /></div>
            </div>

            <div v-else-if="part.type === 'artifact'" class="flex gap-3">
                <TimelineGutter status="done" :is-last="isLastPart(i)" />
                <div class="flex-1 min-w-0 pb-4"><slot name="artifact" :message-id="part.messageId" :tool-call-id="part.toolCallId" :artifact-id="part.artifactId" /></div>
            </div>

        </template>

        <div v-if="shown.length === 0 && isGenerating" class="flex gap-1 py-1">
            <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 0ms"></div>
            <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 150ms"></div>
            <div class="w-1.5 h-1.5 bg-(--text2)/60 rounded-full animate-bounce" style="animation-delay: 300ms"></div>
        </div>

    </div>

</template>

<script setup lang="ts">

import type { TurnPart } from './agentTypes';
import ToolStepItem from './ToolStepItem.vue';
import ThinkingStepItem from './ThinkingStepItem.vue';
import TimelineGutter from './TimelineGutter.vue';
import MarkdownRender from '../../views/MarkdownRender.vue';
import StepsCard from '@/components/ai/StepsCard.vue';
import { latestSteps } from '@/services/agent/steps';
import { computed } from 'vue';

const props = defineProps<{ parts: TurnPart[]; isGenerating?: boolean }>();

// Les appels `update_steps` n'ont pas de ligne propre : la carte en tête les remplace.
const steps = computed(() => latestSteps([{ parts: props.parts }]));
const shown = computed(() => props.parts.filter(p => !(p.type === 'tool' && p.tool.name === 'update_steps')));
defineEmits<{
    'open-task': [task: any];
}>();

// Chaque part (texte, tool, thinking) a désormais son propre point dans la timeline, donc "dernier"
// se résume à "dernier élément du tableau" — plus besoin de ne regarder que les parts de type tool.
function isLastPart(index: number) {
    return index === shown.value.length - 1;
}

</script>
