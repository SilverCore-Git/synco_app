<template>

  <!-- `compact` : pas de bouton à soi, l'appelant ouvre le choix de fichier par `pickFile()` ; le cadre
       n'apparaît que pendant le recadrage et se referme après validation, prêt pour une autre image. -->
  <div
    v-if="compact || !loading"
    :class="compact
      ? (imageSrc ? 'relative p-2 bg-(--bg2) rounded-2xl w-full flex flex-col gap-3 border border-(--text)/5' : 'hidden')
      : 'relative p-2 bg-(--bg2) rounded-2xl z-110 w-full flex flex-col gap-2 border border-(--text)/5'"
  >

        <input
            type="file"
            ref="fileInput"
            accept="image/*"
            @change="onFileChange"
            style="display: none"
        />

        <button v-if="!compact" @click.stop="triggerFileSelect()" type="button" class="primary">Sélectionner une photo</button>

        <div v-if="imageSrc" class="flex flex-col gap-3" :class="compact ? '' : 'mt-2'">
            <div class="h-[200px] sm:h-[250px] w-full overflow-hidden rounded-xl relative bg-black/20 flex items-center justify-center">
                <cropper
                    ref="cropperRef"
                    class="w-full h-full"
                    :src="imageSrc"
                    :stencil-component="type === 'square' ? undefined : CircleStencil"
                    :stencil-props="{
                        aspectRatio: 1
                    }"
                    image-restriction="stencil"
                />
            </div>

            <div :class="compact ? 'flex justify-end gap-2' : 'contents'">
                <button v-if="compact" @click.stop="cancelCrop" type="button" class="default">Annuler</button>
                <button @click.stop="cropAndUpload" :disabled="loading" type="button" class="primary">
                    {{ loading ? 'Envoi...' : 'Valider le recadrage' }}
                </button>
            </div>

        </div>

  </div>

</template>

<script setup lang="ts">

import { Cropper, CircleStencil } from 'vue-advanced-cropper';
import 'vue-advanced-cropper/dist/style.css';
import { ref } from 'vue';

const props = withDefaults(defineProps<{
  modelValue: string;
  type?: 'circle' | 'square';
  compact?: boolean;
}>(), {
  type: 'circle',
  compact: false
});

const emit = defineEmits(['update:modelValue', 'onBase64']);

const imageSrc = ref<string | null>(null);
const cropperRef = ref<any>(null);
const loading = ref<boolean>(false);
const fileInput = ref<HTMLInputElement | null>(null);

const triggerFileSelect = () => {
  fileInput.value?.click();
};

const onFileChange = (event: any) => {
    const file = event.target.files[0];
    if (file)
    {
        imageSrc.value = URL.createObjectURL(file);
    }
    // Permet de rechoisir le même fichier après une annulation.
    if (props.compact) event.target.value = '';
};

const cancelCrop = () => {
    if (imageSrc.value) URL.revokeObjectURL(imageSrc.value);
    imageSrc.value = null;
};

const cropAndUpload = async () => {

    const { canvas } = cropperRef.value.getResult();

    if (canvas)
    {

        loading.value = true;

        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.7);

        emit('onBase64', compressedBase64);

        if (props.compact) {
            cancelCrop();
            loading.value = false;
        }

    }

};

const triggerEnter = () => {
    if (!imageSrc.value) {
        triggerFileSelect();
    } else if (!loading.value) {
        cropAndUpload();
    }
};

defineExpose({ triggerEnter, pickFile: triggerFileSelect });

</script>
