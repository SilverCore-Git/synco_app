<template>
    <FormPopup :open="open" title="Enregistrer une demande" description="Pour une demande reçue par e-mail ou par courrier. Les demandes faites depuis l’app arrivent seules."
        confirm-label="Enregistrer" :busy="busy" :error="error" :confirm-disabled="subject.trim().length === 0" @confirm="create" @cancel="close">
        <div>
            <label :for="`${uid}-t`" :class="UI.label">Type de demande</label>
            <select :id="`${uid}-t`" v-model="type" :class="UI.input"><option v-for="value in REQUEST_TYPES" :key="value" :value="value">{{ REQUEST_TYPE_LABEL[value] }}</option></select>
        </div>
        <div>
            <label :for="`${uid}-c`" :class="UI.label">Canal</label>
            <select :id="`${uid}-c`" v-model="channel" :class="UI.input"><option value="EMAIL">E-mail</option><option value="MAIL">Courrier</option></select>
        </div>
        <div>
            <label :for="`${uid}-b`" :class="UI.label">La personne est identifiée par</label>
            <select :id="`${uid}-b`" v-model="by" :class="UI.input"><option value="user">Son compte Synco (identifiant)</option><option value="email">Son adresse e-mail (sans compte)</option></select>
        </div>
        <div>
            <label :for="`${uid}-s`" :class="UI.label">{{ by === 'user' ? 'Identifiant du compte' : 'Adresse e-mail' }}</label>
            <input :id="`${uid}-s`" v-model="subject" :class="UI.input" autocomplete="off" :type="by === 'email' ? 'email' : 'text'" />
        </div>
        <div>
            <label :for="`${uid}-r`" :class="UI.label">Reçue le (facultatif)</label>
            <input :id="`${uid}-r`" v-model="received" :class="UI.input" type="date" :max="new Date().toISOString().slice(0, 10)" />
            <p class="mt-1 text-xs text-(--text2)">Par défaut : maintenant. Jamais dans le futur.</p>
        </div>
    </FormPopup>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { REQUEST_TYPES, REQUEST_TYPE_LABEL, errorMessage, type CreateRequestInput, type RequestType, type RequestView } from '@/services/adminPrivacy';
import FormPopup from './FormPopup.vue';
import { UI, usePrivacy } from './usePrivacy';

defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: []; created: [request: RequestView] }>();
const { call } = usePrivacy();

const uid = `newreq-${Math.random().toString(36).slice(2, 7)}`;
const type = ref<RequestType>('ACCESS');
const channel = ref<'EMAIL' | 'MAIL'>('EMAIL');
const by = ref<'user' | 'email'>('user');
const subject = ref('');
const received = ref('');
const busy = ref(false);
const error = ref<string | null>(null);

const close = () => { error.value = null; subject.value = ''; received.value = ''; emit('close'); };
const create = async () => {
    const body: CreateRequestInput = {
        type: type.value, channel: channel.value,
        ...(by.value === 'user' ? { subjectUserId: subject.value.trim() } : { subjectEmail: subject.value.trim() }),
        ...(received.value ? { receivedAt: new Date(received.value).toISOString() } : {}),
    };
    busy.value = true;
    try {
        const request = await call<RequestView>('/requests', { method: 'POST', body: { ...body } });
        subject.value = ''; received.value = ''; error.value = null;
        emit('created', request);
    } catch (e) {
        error.value = errorMessage(e);
    } finally {
        busy.value = false;
    }
};
</script>
