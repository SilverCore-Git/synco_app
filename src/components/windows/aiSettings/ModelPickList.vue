<template>
    <div class="pick-list">
        <TransitionGroup tag="div" name="pick" role="radiogroup" :aria-label="ariaLabel" class="relative" :css="animationsEnabled">
            <div v-for="m in models" :key="m" class="pick-row">
                <button type="button" role="radio" class="pick-radio" :class="{ on: m === defaultModel }" :aria-checked="m === defaultModel"
                    :aria-label="`${m} par défaut`" @click="emit('update:defaultModel', m)"></button>
                <span class="flex-1 min-w-0 truncate text-sm text-(--text)" :title="m">{{ m }}</span>
                <span v-if="m === defaultModel" class="pick-pill">Par défaut</span>
                <button type="button" class="pick-rm" :aria-label="`Retirer ${m}`" @click="remove(m)">
                    <i class="bi bi-x-lg"></i>
                </button>
            </div>
        </TransitionGroup>
        <div v-if="models.length < MAX_MODELS" class="pick-row pick-add" :class="{ sep: models.length }" @keydown.enter.prevent="add(draft)">
            <i class="bi bi-plus-lg text-(--text2) w-4 text-center shrink-0" aria-hidden="true"></i>
            <div class="flex-1 min-w-0">
                <ModelCombobox :id="inputId" v-model="draft" bare :options="available" :placeholder="models.length ? 'Ajouter un modèle' : placeholder"
                    @picked="add" />
            </div>
            <button v-if="canAdd" type="button" class="pick-ok" @click="add(draft)">Ajouter</button>
        </div>
        <p v-else class="pick-row sep text-[13px] text-(--text2)">Limite de {{ MAX_MODELS }} modèles atteinte.</p>
    </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import ModelCombobox from './ModelCombobox.vue';
import useMotion from '@/composables/useMotion';
import { MAX_MODELS } from '@/services/aiProviders';

/**
 * Modèles d'un fournisseur privé, en liste : le bouton radio choisit le modèle par défaut, la croix en retire un, la
 * dernière ligne en ajoute un (choisi dans la liste du compte, ou tapé). Retirer le défaut fait du premier restant le défaut.
 */
const props = defineProps<{ models: string[]; defaultModel: string; options: string[]; placeholder?: string; inputId?: string; ariaLabel?: string }>();
const emit = defineEmits<{ (e: 'update:models', v: string[]): void; (e: 'update:defaultModel', v: string): void }>();

// Une ligne ajoutée glisse en place, une ligne retirée s'efface ; rien ne bouge si les animations sont coupées.
const { animationsEnabled } = useMotion();
const draft = ref('');
const available = computed(() => props.options.filter(m => !props.models.includes(m)));
const valid = (raw: string) => {
    const id = raw.trim();
    return !!id && !/\s/.test(id) && id.length <= 200 && !props.models.includes(id);
};
const canAdd = computed(() => valid(draft.value));

const add = (raw: string) => {
    if (!valid(raw)) return;
    const id = raw.trim();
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
.pick-list { border: 1px solid var(--border-color); border-radius: 0.75rem; background: var(--bg2); }
.pick-row { display: flex; align-items: center; gap: 0.75rem; min-height: 2.75rem; padding: 0 0.5rem 0 0.875rem; }
.pick-row + .pick-row, .pick-row.sep { border-top: 1px solid var(--border-color); }
.pick-radio {
    width: 1rem; height: 1rem; flex-shrink: 0; border-radius: 9999px; border: 1.5px solid var(--text2); opacity: .75;
    transition: border-width .15s, border-color .15s;
}
.pick-radio:hover { border-color: var(--text); opacity: 1; }
.pick-radio.on { border: 5px solid var(--primary); opacity: 1; }
.pick-radio:focus-visible, .pick-rm:focus-visible, .pick-ok:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.pick-pill { flex-shrink: 0; font-size: 11px; font-weight: 600; padding: 0.125rem 0.5rem; border-radius: 9999px; color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent); }
.pick-rm {
    width: 1.875rem; height: 1.875rem; flex-shrink: 0; border-radius: 0.5rem; display: grid; place-items: center;
    font-size: 0.75rem; color: var(--text2); transition: color .15s, background-color .15s;
}
.pick-rm:hover { color: #f87171; background: rgba(239, 68, 68, .1); }
.pick-ok { flex-shrink: 0; font-size: 0.8125rem; font-weight: 600; padding: 0.375rem 0.75rem; border-radius: 0.5rem; color: var(--primary); }
.pick-ok:hover { background: color-mix(in srgb, var(--primary) 10%, transparent); }
.pick-add :deep(.combo-field) { padding-top: 0.625rem; padding-bottom: 0.625rem; font-family: inherit; }
.pick-enter-active { transition: opacity .2s ease, transform .22s cubic-bezier(.2, .8, .2, 1); }
.pick-leave-active { transition: opacity .15s ease; position: absolute; left: 0; right: 0; }
.pick-enter-from { opacity: 0; transform: translateY(-6px); }
.pick-leave-to { opacity: 0; }
.pick-move { transition: transform .22s cubic-bezier(.2, .8, .2, 1); }
:global(html.motion-off) .pick-radio, :global(html.motion-off) .pick-rm { transition: none; }
</style>
