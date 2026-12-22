<template>
    <!-- Renommage d'un fichier en place : la carte passe en saisie, comme NewItemRow à la création.
         Entrée renomme, Échap annule ; l'erreur reste sous le nom et la saisie n'est pas perdue. -->
    <FileItemCard editing :invalid="!!error" :interactive="false" @click.stop @contextmenu.stop>
        <FileItemIcon kind="file" :name="previewName" :mime-type="file.mimeType" />

        <InlineNameInput
            v-model="name"
            bare
            select-base-name
            label="Nom du fichier"
            placeholder="Nom du fichier"
            submit-label="Renommer"
            :submitting="submitting"
            :error="error"
            @submit="submit"
            @cancel="emit('cancel')"
        >
            <template #meta>
                <div class="flex items-center gap-2 text-[9px] font-bold text-(--text2) uppercase tracking-tighter">
                    <template v-if="needsRepair">
                        <span class="normal-case tracking-normal font-semibold">Fichier à réparer : validez le nom pour pouvoir l'ouvrir à nouveau</span>
                    </template>
                    <template v-else>
                        <span>Renommer</span>
                        <span class="max-sm:hidden">•</span>
                        <span class="max-sm:hidden">Entrée pour valider</span>
                    </template>
                </div>
            </template>
        </InlineNameInput>
    </FileItemCard>
</template>

<script setup lang="ts">

import { computed, onMounted, ref } from 'vue';
import InlineNameInput from '@/components/common/InlineNameInput.vue';
import FileItemCard from './FileItemCard.vue';
import FileItemIcon from './FileItemIcon.vue';
import { useCreateForm } from '@/composables/useCreateForm';
import { useToast } from '@/composables/useToast';
import { fileNeedsNameRepair, renameFile } from '@/services/fileActions';
import type { StoredFile } from '@/types/types';

const props = defineProps<{ file: StoredFile }>();

const emit = defineEmits<{ done: [name: string]; cancel: [] }>();

const toast = useToast();
const name = ref(props.file.originalName);
/** Fichier v3 dont le manifeste chiffré porte un autre nom : le valider tel quel le répare. */
const needsRepair = ref(false);

const { submitting, error, run } = useCreateForm();

const previewName = computed(() => name.value.trim() || props.file.originalName);

onMounted(() => {
    fileNeedsNameRepair(props.file.id)
        .then(v => { needsRepair.value = v; })
        .catch(() => { /* clé indisponible : le renommage le signalera */ });
});

const submit = () => run(async () => {
    const next = name.value.trim();
    // Rien à changer : on referme simplement la saisie.
    if (next === props.file.originalName && !needsRepair.value) {
        emit('cancel');
        return;
    }
    await renameFile(props.file.id, next);
    toast.show('Fichier renommé', 'success');
    emit('done', next);
});

</script>
