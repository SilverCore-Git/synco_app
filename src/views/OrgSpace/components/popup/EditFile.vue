<template>

    <Popup :is-open="isOpen" @close="closeModal">

        <template #title>Renommer le fichier</template>

        <form @submit.prevent="handleSubmit" class="space-y-5">

            <div class="flex gap-2 flex-col">
                <label class="text-xs font-bold text-(--text2) uppercase tracking-wider">
                    Nom du fichier
                </label>
                <input 
                    v-model="form.name"
                    type="text" 
                    placeholder="Nom du fichier..."
                    ref="nameInput"
                    class="
                        w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl 
                        px-4 py-3 text-(--text) placeholder:text-(--text2) 
                        focus:outline-none focus:border-(--primary)/50 focus:ring-1
                        focus:ring-(--primary)/20 transition-all
                    "
                    :disabled="loading"
                />
                <p v-if="needsRepair" class="text-xs text-(--text2)">
                    Ce fichier a été renommé par une version précédente de Synco et ne peut plus être ouvert. Validez le nom pour le réparer.
                </p>
            </div>

        </form>

        <template #footer>
            <button 
                @click="closeModal" 
                class="default"
                :disabled="loading"
            >
                Annuler
            </button>

            <button 
                @click="handleSubmit"
                class="primary"
                :class="[
                    loading ? 'loader' : ''
                ]"
                :disabled="loading || !form.name.trim() || !isChanged"
            >
                {{ loading ? 'Enregistrement...' : 'Renommer' }}
            </button>
        </template>

    </Popup>

</template>

<script setup lang="ts">

import { ref, reactive, nextTick, watch, computed } from 'vue';
import Popup from '@/components/Popup.vue';
import type { StoredFile } from '@/types/types';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import { fetchFileMetadata, fileErrorMessage, fileKekOf } from '@/assets/utils/downloadFile';
import { isFileKeyV3, manifestNameV3, resealManifestV3 } from '@/assets/utils/fileKeyV3';

const emit = defineEmits([ 'close', 'updated' ]);

const props = defineProps<{
    file: StoredFile; 
    isOpen: boolean
}>();

const loading = ref<boolean>(false);
const nameInput = ref<HTMLInputElement | null>(null);
const toast = useToast();
/** Fichier v3 dont le manifeste chiffré porte un autre nom que l'enregistrement (renommé avant le rescellement). */
const needsRepair = ref(false);

const form = reactive({
  name: props.file.originalName,
});

const isChanged = computed(() => {
    return form.name.trim() !== props.file.originalName || needsRepair.value;
});

watch(() => props.isOpen, async (val) => {
    if (val) 
    {
        form.name = props.file.originalName;
        needsRepair.value = false;
        await nextTick();
        nameInput.value?.focus();
        checkManifest().catch(() => { /* clé indisponible : le renommage le signalera */ });
    }
});

async function checkManifest() {
    const meta = await fetchFileMetadata(props.file.id);
    if (!isFileKeyV3(meta.encryptedFileKey)) return;
    needsRepair.value = (await manifestNameV3(meta.encryptedFileKey, await fileKekOf(meta))) !== meta.originalName;
}

const closeModal = () => {
    emit('close')
};

const handleSubmit = async () => {

    const name = form.name.trim();
    if (!name || !isChanged.value) return;

    loading.value = true;

    try {
        
        // Fichier v3 (FC11) : le nom est aussi dans le manifeste chiffré, rescellé ici sous la même DEK ;
        // sans cela le téléchargement refuserait le fichier (FileSubstitutedError).
        const meta = await fetchFileMetadata(props.file.id);
        const encryptedFileKey = isFileKeyV3(meta.encryptedFileKey)
            ? await resealManifestV3(meta.encryptedFileKey, await fileKekOf(meta), name)
            : undefined;

        const res = await sfetch(`/api/cdn/meta/${props.file.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
                update: { originalName: name, ...(encryptedFileKey ? { encryptedFileKey } : {}) }
            })
        });

        if (!res.ok)
        {
            const errorData = await res.json();
            toast.show(errorData.message || errorData.error || 'Une erreur est survenue.', 'error');
        }
        else
        {
            props.file.originalName = name;
            needsRepair.value = false;
            toast.show('Fichier renommé avec succès', 'success');
            emit('updated', props.file);
        }
    
        closeModal();

    }
    catch (err: any) {
        toast.show(fileErrorMessage(err, 'Une erreur est survenue.'), 'error');
        console.error('Update error:', err);
    } 
    finally {
        loading.value = false;
    }

};

</script>
