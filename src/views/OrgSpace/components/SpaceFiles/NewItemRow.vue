<template>
    <!-- Nouveau dossier, fichier ou tableau blanc : une carte de la liste (FileItemCard, comme FileCard et FolderCard)
         en saisie, en tête de la liste. Plus de fenêtre. -->
    <FileItemCard editing :invalid="!!error" :interactive="false">
        <FileItemIcon v-if="kind === 'folder'" kind="folder" />
        <FileItemIcon v-else kind="file" :name="previewName" />

        <InlineNameInput
            v-model="name"
            bare
            :label="LABELS[kind]"
            :placeholder="LABELS[kind]"
            :submitting="submitting"
            :error="error"
            @submit="submit"
            @cancel="emit('cancel')"
        >
            <template #meta>
                <!-- Même ligne d'infos que FileCard (taille • extension • date), ici le type à créer. -->
                <div class="flex items-center gap-2 text-[9px] font-bold text-(--text2) uppercase tracking-tighter">
                    <span>{{ META[kind] }}</span>
                    <template v-if="kind !== 'folder'">
                        <span>•</span>
                        <span>{{ formatLabel }}</span>
                    </template>
                    <span class="max-sm:hidden">•</span>
                    <span class="max-sm:hidden">Entrée pour créer</span>
                </div>
            </template>

            <template v-if="kind !== 'folder'" #after>
                <!-- Extension tapée dans le nom (« budget.csv ») : reconnue, l'étiquette la reprend. Sinon on la choisit
                     dans la liste des formats du gestionnaire de fichiers (textFileFormats). -->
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
    </FileItemCard>
</template>

<script lang="ts">
export type NewItemKind = 'folder' | 'file' | 'board';
</script>

<script setup lang="ts">

import { computed, ref } from 'vue';
import InlineNameInput from '@/components/common/InlineNameInput.vue';
import SelectMenu, { type SelectMenuOption } from '@/components/common/SelectMenu.vue';
import FileItemCard from './FileItemCard.vue';
import FileItemIcon from './FileItemIcon.vue';
import { useCreateForm } from '@/composables/useCreateForm';
import { getFileIconFor } from '@/assets/utils/getFileIcon';
import { TEXT_FILE_GROUPS, WHITEBOARD_FORMAT, buildFileName, extensionOf, findTextFormat, type TextFileFormat } from '@/assets/utils/textFileFormats';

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

const META: Record<NewItemKind, string> = {
    folder: 'Nouveau dossier',
    file: 'Nouveau fichier',
    board: 'Nouveau',
};

// La liste des formats existante (celle de l'ancienne fenêtre, groupes compris), tableau blanc en dernier.
const toOption = (group: string) => (f: TextFileFormat): SelectMenuOption<string> => {
    const icon = getFileIconFor(`fichier.${f.ext}`);
    return { value: f.ext, label: `.${f.ext}`, hint: f.label, group, icon: `${icon.icon} ${icon.color}` };
};
const FORMAT_OPTIONS: SelectMenuOption<string>[] = [
    ...TEXT_FILE_GROUPS.flatMap(g => g.formats.map(toOption(g.group))),
    toOption('Tableau blanc')(WHITEBOARD_FORMAT),
];

const name = ref(props.kind === 'folder' ? 'Nouveau dossier' : '');
const ext = ref('txt');

const { submitting, error, run } = useCreateForm();

const findFormat = (e: string) => (e === WHITEBOARD_FORMAT.ext ? WHITEBOARD_FORMAT : findTextFormat(e));

/** Format reconnu dans le nom tapé (« budget.csv »), sinon null. */
const detected = computed(() => (name.value.includes('.') ? findFormat(extensionOf(name.value.trim())) ?? null : null));
const effectiveExt = computed(() => (props.kind === 'board' ? WHITEBOARD_FORMAT.ext : detected.value?.ext ?? ext.value));
const formatLabel = computed(() => findFormat(effectiveExt.value)?.label ?? effectiveExt.value);
const previewName = computed(() => buildFileName(name.value.trim() || 'fichier', effectiveExt.value));

const submit = () => run(async () => {
    await props.create(props.kind === 'folder' ? { name: name.value.trim() } : { name: name.value.trim(), ext: effectiveExt.value });
    emit('done');
});

</script>
