<template>
    <!-- Nouveau dossier, fichier ou tableau blanc, saisi directement en tête de la liste (plus de fenêtre). -->
    <InlineNameInput
        v-model="name"
        :label="LABELS[kind]"
        :placeholder="LABELS[kind]"
        :submitting="submitting"
        :error="error"
        indent-class="pl-13"
        @submit="submit"
        @cancel="emit('cancel')"
    >
        <template #icon>
            <div v-if="kind === 'folder'" class="w-10 h-10 flex items-center justify-center rounded-lg shrink-0 text-yellow-500 bg-yellow-500/10">
                <i class="bi bi-folder-fill text-xl" />
            </div>
            <div v-else class="w-10 h-10 flex items-center justify-center rounded-lg shrink-0 bg-black/20 border border-(--border-color)">
                <i class="text-xl" :class="[icon.icon, icon.color]" />
            </div>
        </template>

        <template v-if="kind !== 'folder'" #after>
            <!-- Extension tapée dans le nom : reconnue, l'étiquette la reprend. Sinon on la choisit. -->
            <span
                v-if="kind === 'board' || detected"
                class="shrink-0 h-8 px-2.5 inline-flex items-center rounded-lg text-[13px] font-semibold bg-(--primary)/12 text-(--primary)"
            >.{{ effectiveExt }}</span>
            <SelectMenu
                v-else
                v-model="ext"
                :options="FORMAT_OPTIONS"
                aria-label="Format du fichier"
                searchable
                search-placeholder="Rechercher un format"
                align="right"
                :disabled="submitting"
                class="shrink-0"
            />
        </template>
    </InlineNameInput>
</template>

<script lang="ts">
export type NewItemKind = 'folder' | 'file' | 'board';
</script>

<script setup lang="ts">

import { computed, ref } from 'vue';
import InlineNameInput from '@/components/common/InlineNameInput.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import { useCreateForm } from '@/composables/useCreateForm';
import { getFileIconFor } from '@/assets/utils/getFileIcon';
import { TEXT_FILE_GROUPS, WHITEBOARD_FORMAT, buildFileName, extensionOf, findTextFormat } from '@/assets/utils/textFileFormats';

const props = defineProps<{
    kind: NewItemKind;
    /** Création réelle ; lève une Error au message affichable en cas d'échec. */
    create: (item: { name: string; ext?: string }) => Promise<void>;
}>();

const emit = defineEmits<{ done: []; cancel: [] }>();

const LABELS: Record<NewItemKind, string> = {
    folder: 'Nom du dossier',
    file: 'Nom du fichier',
    board: 'Nom du tableau blanc',
};

const FORMAT_OPTIONS = TEXT_FILE_GROUPS.flatMap(g => g.formats.map(f => ({ value: f.ext, label: `.${f.ext}`, hint: `${g.group} · ${f.label}` })));

const name = ref(props.kind === 'folder' ? 'Nouveau dossier' : '');
const ext = ref('txt');

const { submitting, error, run } = useCreateForm();

/** Format reconnu dans le nom tapé (« budget.csv »), sinon null. */
const detected = computed(() => (name.value.includes('.') ? findTextFormat(extensionOf(name.value.trim())) ?? null : null));
const effectiveExt = computed(() => (props.kind === 'board' ? WHITEBOARD_FORMAT.ext : detected.value?.ext ?? ext.value));
const icon = computed(() => getFileIconFor(buildFileName(name.value.trim() || 'fichier', effectiveExt.value)));

const submit = () => run(async () => {
    await props.create(props.kind === 'folder' ? { name: name.value.trim() } : { name: name.value.trim(), ext: effectiveExt.value });
    emit('done');
});

</script>
