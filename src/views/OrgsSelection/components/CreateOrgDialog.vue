<template>

    <Popup :is-open="isOpen" width="lg" :origin-point="originPoint" @close="close">

        <template #title>Nouvelle organisation</template>

        <form id="create-org-form" class="grid gap-6 sm:grid-cols-[minmax(0,1fr)_15rem]" @submit.prevent="submit">

            <div class="flex flex-col gap-6 min-w-0">

                <div class="flex flex-col gap-2">
                    <label for="create-org-name" class="text-xs font-bold text-(--text2) uppercase tracking-wider">Nom</label>
                    <input
                        id="create-org-name"
                        ref="nameInput"
                        v-model="name"
                        type="text"
                        maxlength="255"
                        autocomplete="off"
                        placeholder="Ex : Silvercore, Atelier Nord…"
                        :disabled="submitting"
                        class="w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl px-4 py-3 text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20 transition-all"
                    />
                </div>

                <div class="flex flex-col gap-2">
                    <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Logo <span class="normal-case font-normal tracking-normal">· facultatif</span></span>
                    <div class="flex items-center gap-4">
                        <EntityIcon
                            :name="name"
                            :logo="logo"
                            :size="72"
                            class="rounded-xl bg-(--bg2)"
                            :class="logo ? 'border border-(--text)/10' : 'border border-dashed border-(--text)/20'"
                        />
                        <div class="flex gap-2">
                            <button
                                type="button"
                                :disabled="submitting"
                                class="px-3 py-2 rounded-lg bg-(--text)/5 text-(--text) text-sm font-semibold hover:bg-(--text)/10 transition-colors disabled:opacity-40"
                                @click="iconSelector?.pickFile()"
                            >
                                {{ logo ? 'Changer' : 'Choisir une image' }}
                            </button>
                            <button
                                v-if="logo"
                                type="button"
                                :disabled="submitting"
                                class="px-3 py-2 rounded-lg text-(--text2) text-sm hover:text-(--text) hover:bg-(--text)/5 transition-colors"
                                @click="logo = ''"
                            >
                                Retirer
                            </button>
                        </div>
                    </div>
                    <IconSelector ref="iconSelector" type="square" compact :model-value="logo" @on-base64="(b64: string) => logo = b64" />
                </div>

            </div>

            <div class="flex flex-col gap-2 min-w-0">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Aperçu</span>
                <OrgBtn :org="{ id: 'create-org-preview', name, logo }" preview placeholder-name="Nom de l'organisation" />
            </div>

            <p v-if="quotaLabel" class="sm:hidden text-xs text-(--text2)">{{ quotaLabel }}</p>

            <div v-if="error" role="alert" class="sm:col-span-2 flex items-start gap-2 p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">
                <i class="bi bi-exclamation-circle mt-0.5" />
                <span>{{ error }}</span>
            </div>

        </form>

        <template #footer>

            <!-- Sur téléphone, le quota passe dans le corps : le pied n'a la place que pour les deux boutons. -->
            <div v-if="quotaLabel" class="mr-auto self-center max-sm:hidden flex items-center gap-2.5 text-xs text-(--text2)">
                <div v-if="quota && quota.max <= 10" class="flex gap-0.5" aria-hidden="true">
                    <span
                        v-for="i in quota.max"
                        :key="i"
                        class="w-4 h-1.5 rounded-full"
                        :class="i <= quota.owned + 1 ? 'bg-(--primary)' : 'bg-(--text)/15'"
                    />
                </div>
                <span>{{ quotaLabel }}</span>
            </div>

            <button type="button" class="default" :disabled="submitting" @click="close">Annuler</button>

            <button
                type="submit"
                form="create-org-form"
                class="primary"
                :class="submitting ? 'loader' : ''"
                :disabled="!name.trim() || submitting"
            >
                Créer l'organisation
            </button>

        </template>

    </Popup>

</template>

<script setup lang="ts">

import { computed, nextTick, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import IconSelector from '@/components/common/IconSelector.vue';
import EntityIcon from '@/components/common/EntityIcon.vue';
import OrgBtn from './OrgBtn.vue';
import sfetch from '@/assets/utils/sfetch';
import { apiErrorMessage, useCreateForm } from '@/composables/useCreateForm';
import type { Org } from '@/types/types';

const props = defineProps<{
    isOpen: boolean;
    /** Centre de la carte « Créer » : la fenêtre semble en partir. */
    originPoint?: { x: number; y: number } | null;
    /** Organisations déjà possédées et maximum autorisé ; inconnu : rien n'est affiché. */
    quota?: { owned: number; max: number } | null;
}>();

const emit = defineEmits<{ close: []; created: [org: Org] }>();

const name = ref('');
const logo = ref('');
const nameInput = ref<HTMLInputElement | null>(null);
const iconSelector = ref<InstanceType<typeof IconSelector> | null>(null);

const { submitting, error, run, reset } = useCreateForm();

const quotaLabel = computed(() => {
    const q = props.quota;
    if (!q || q.max <= 1) return '';
    const n = q.owned + 1;
    return `${n}${n === 1 ? 're' : 'e'} organisation sur ${q.max}`;
});

watch(() => props.isOpen, async (open) => {
    if (!open) return;
    name.value = '';
    logo.value = '';
    reset();
    await nextTick();
    nameInput.value?.focus();
});

// Pendant l'envoi, ni Échap ni un clic à côté ne ferment : la réponse doit pouvoir s'afficher.
const close = () => {
    if (!submitting.value) emit('close');
};

const submit = () => run(async () => {
    const trimmed = name.value.trim();
    if (!trimmed) return;
    const res = await sfetch('/api/orgs', {
        method: 'POST',
        body: JSON.stringify({ name: trimmed, logo: logo.value })
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, "Impossible de créer l'organisation, réessayez."));
    emit('created', await res.json());
});

</script>
