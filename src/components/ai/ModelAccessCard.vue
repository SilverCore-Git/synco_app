<template>
    <section class="rounded-2xl border border-orange-500/40 bg-(--bg2) overflow-hidden" aria-labelledby="model-access-title">

        <div class="flex items-start gap-4 p-5">
            <div class="w-10 h-10 rounded-xl bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0">
                <i class="bi bi-box-arrow-up-right text-lg"></i>
            </div>
            <div class="flex-1 min-w-0 space-y-2">
                <h4 id="model-access-title" class="font-bold text-sm text-(--text) leading-snug break-words">
                    Synco AI voudrait utiliser {{ providerName }} / <span class="font-mono">{{ request.modelId }}</span>
                    pour {{ request.title ? 'cette sous-tâche :' : 'une sous-tâche.' }}
                </h4>
                <p v-if="request.title" class="rounded-lg bg-(--bg) border border-(--text)/10 px-3 py-2 text-sm text-(--text) break-words"
                    aria-label="Titre de la sous-tâche, écrit par l'assistant">{{ request.title }}</p>
                <p class="text-xs text-(--text2) leading-relaxed">
                    Vos données de cette sous-tâche partiraient chez {{ providerName }}.
                    Si vous refusez, la sous-tâche reste chez le fournisseur de cette conversation.
                </p>
            </div>
        </div>

        <div v-if="!decided" class="grid grid-cols-1 sm:grid-cols-2 gap-2 px-5 pb-5">
            <button v-for="c in choices" :key="c.id" type="button" :disabled="busy"
                class="!flex !flex-col !items-start !justify-start !gap-0 text-left px-4 py-3 rounded-xl text-sm transition-colors disabled:opacity-50"
                :class="c.id === 'once' ? 'primary' : c.id === 'refuse' ? 'default !text-red-400' : 'default'"
                @click="choose(c.id)">
                <span class="block font-semibold">{{ c.label }}</span>
                <span class="block text-xs mt-1 font-normal opacity-80 leading-snug">{{ c.hint }}</span>
            </button>
        </div>

        <p v-else class="mx-5 mb-5 px-4 py-3 rounded-xl text-sm flex items-start gap-3 leading-relaxed"
            :class="decided === 'refuse' ? 'bg-(--bg) text-(--text2)' : 'bg-green-500/10 text-(--text)'" role="status">
            <i class="bi mt-0.5" :class="decided === 'refuse' ? 'bi-x-circle' : 'bi-check-circle-fill text-green-500'"></i>
            {{ decidedText }}
        </p>

        <p v-if="error" class="px-5 pb-5 -mt-2 text-xs text-red-400" role="alert">{{ error }}</p>
    </section>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import type { ApiPort } from '@/services/aiRuntime/ports';
import { GRANT_CHOICES, GrantApiError, createModelGrant, grantErrorMessage, type GrantChoice } from '@/services/aiModelGrants';
import { getProviderMeta, type AiProviderId } from '@/services/aiProviders';

/**
 * Carte de `request_model_access` (15 §6.6). L'appareil écrit l'accord par la route utilisateur ; le parent de la carte
 * dépose ensuite la réponse (`answer`) qui réveille le worker : la carte ne fait que l'accord, puis émet `decided`.
 * « Refuser » n'écrit rien. Un accord écrit n'est jamais défait ici (la révocation est dans les réglages IA).
 */
const props = defineProps<{
    api: ApiPort;
    orgId: string;
    sessionId: string;
    toolCallId: string;
    request: { provider: AiProviderId; modelId: string; title?: string };
}>();

const emit = defineEmits<{ (e: 'decided', choice: GrantChoice): void }>();

const choices = GRANT_CHOICES;
const busy = ref(false);
const error = ref('');
const decided = ref<GrantChoice | null>(null);

/** Fournisseur d'org seulement (`modelAccessRequest` a refusé tout autre nom) : jamais un fournisseur personnel (PC143). */
const providerName = computed(() => getProviderMeta(props.request.provider).name);

const decidedText = computed(() => {
    switch (decided.value) {
        case 'once': return 'Autorisé une fois.';
        case 'conversation': return 'Autorisé pour cette conversation.';
        case 'always': return 'Toujours autorisé pour ce fournisseur et ce modèle. Vous pouvez le retirer dans vos réglages IA.';
        case 'refuse': return 'Refusé : la sous-tâche reste chez le fournisseur de la conversation.';
        default: return '';
    }
});

const choose = async (choice: GrantChoice) => {
    if (busy.value || decided.value) return;
    error.value = '';
    busy.value = true;
    try {
        if (choice !== 'refuse') {
            await createModelGrant(props.api, props.orgId, props.sessionId, {
                provider: props.request.provider, modelId: props.request.modelId, scope: choice, toolCallId: props.toolCallId,
            });
        }
        decided.value = choice;
        emit('decided', choice);
    } catch (e) {
        error.value = e instanceof GrantApiError ? grantErrorMessage(e.code) : grantErrorMessage('');
    } finally {
        busy.value = false;
    }
};
</script>
