<template>
    <div>
        <Popup :isOpen="deviceStepUp.open" :zIndex="3100" @close="cancelDeviceConfirm">
            <template #title>Code de cet appareil</template>
            <p class="text-sm text-(--text2) mb-6 text-center">{{ deviceStepUp.reason }}</p>
            <PinPad v-if="deviceStepUp.open" v-model="deviceStepUp.pin" auto-submit @submit="submitDevicePin" />
        </Popup>
        <ExtensionScene :view="deviceScene" @cancel="cancelDeviceConfirm" />
    </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount } from 'vue';
import Popup from '@/components/Popup.vue';
import PinPad from '@/components/e2ee/PinPad.vue';
import ExtensionScene from '@/components/e2ee/ExtensionScene.vue';
import { cancelDeviceConfirm, deviceScene, deviceStepUp, submitDevicePin } from '@/composables/useDeviceConfirm';

// Quitter la section ferme toute saisie en cours et efface le PIN tapé.
onBeforeUnmount(() => { if (deviceStepUp.open || deviceScene.value) cancelDeviceConfirm(); });
</script>
