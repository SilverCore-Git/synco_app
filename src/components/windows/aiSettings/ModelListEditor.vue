<template>
    <div class="space-y-3">
        <ul v-if="models.length" class="rounded-xl border border-(--border-color) bg-(--bg) divide-y divide-(--border-color)/60 overflow-hidden">
            <li v-for="m in models" :key="m" class="flex items-center gap-3 px-4 py-2.5">
                <span class="flex-1 min-w-0 truncate text-sm font-mono text-(--text)" :title="m">{{ m }}</span>
                <span v-if="m === defaultModel" class="text-[10px] font-bold uppercase tracking-wide text-(--primary) bg-(--primary)/10 px-2 py-0.5 rounded-full shrink-0">Par défaut</span>
                <button v-else type="button" class="text-xs text-(--text2) hover:text-(--primary) transition-colors shrink-0" @click="emit('update:defaultModel', m)">
                    Définir par défaut
                </button>
                <button type="button" class="w-7 h-7 rounded-lg flex items-center justify-center text-(--text2) hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
                    :aria-label="`Retirer ${m}`" @click="remove(m)">
                    <i class="bi bi-x-lg text-xs"></i>
                </button>
            </li>
        </ul>
        <p v-else class="text-xs text-(--text2) rounded-xl border border-dashed border-(--border-color) px-4 py-3">
            Aucun modèle ajouté : ajoutez au moins un modèle que les membres pourront utiliser.
        </p>

        <div v-if="models.length < MAX_MODELS" class="flex items-start gap-2" @keydown.enter.prevent="add">
            <div class="flex-1 min-w-0">
                <ModelCombobox :id="inputId" v-model="draft" :options="available" :placeholder="placeholder" />
            </div>
            <button type="button" class="add-btn" :disabled="!canAdd" @click="add">
                <i class="bi bi-plus-lg mr-1"></i>Ajouter
            </button>
        </div>
        <p v-else class="text-[11px] text-(--text2)">Limite de {{ MAX_MODELS }} modèles atteinte.</p>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import ModelCombobox from './ModelCombobox.vue';
import { MAX_MODELS } from '@/services/aiProviders';

/**
 * Modèles qu'un fournisseur met à disposition : on en ajoute (liste du fournisseur ou saisie libre), on en retire, et l'un
 * d'eux est le modèle par défaut. Retirer le défaut fait du premier restant le nouveau défaut.
 */
const props = defineProps<{ models: string[]; defaultModel: string; options: string[]; placeholder?: string; inputId?: string }>();
const emit = defineEmits<{ (e: 'update:models', v: string[]): void; (e: 'update:defaultModel', v: string): void }>();

const draft = ref('');
const available = computed(() => props.options.filter(m => !props.models.includes(m)));
const canAdd = computed(() => {
    const id = draft.value.trim();
    return !!id && !/\s/.test(id) && id.length <= 200 && !props.models.includes(id);
});

const add = () => {
    if (!canAdd.value) return;
    const id = draft.value.trim();
    emit('update:models', [...props.models, id]);
    if (!props.defaultModel) emit('update:defaultModel', id);
    draft.value = '';
};

const remove = (m: string) => {
    const next = props.models.filter(x => x !== m);
    emit('update:models', next);
    if (m === props.defaultModel) emit('update:defaultModel', next[0] ?? '');
};
</script>

<style scoped>
.add-btn {
    display: inline-flex; align-items: center; flex-shrink: 0;
    padding: 0.75rem 1rem; border-radius: 0.75rem; font-size: 0.8125rem; font-weight: 600;
    color: var(--primary); background: color-mix(in srgb, var(--primary) 10%, transparent);
    transition: background-color .15s, opacity .15s;
}
.add-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--primary) 18%, transparent); }
.add-btn:disabled { opacity: .45; cursor: not-allowed; }
</style>
