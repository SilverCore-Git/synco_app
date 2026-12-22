<template>
    <!-- Nouvelle catégorie, saisie à la fin de la liste, là où elle apparaîtra (plus de fenêtre). Chevron et texte
         reprennent l'en-tête de Category.vue. -->
    <InlineNameInput
        v-model="name"
        compact
        label="Nom de la catégorie"
        placeholder="Catégorie"
        hint=""
        :submitting="submitting"
        :error="error"
        indent-class="pl-1"
        input-class="py-1 text-[11px] font-bold uppercase tracking-wider placeholder:normal-case placeholder:font-semibold"
        @submit="submit"
        @cancel="stop"
    >
        <template #icon>
            <i class="bi bi-chevron-right inline-block text-[10px] text-(--text2) pl-1 rotate-90" aria-hidden="true" />
        </template>
    </InlineNameInput>
</template>

<script setup lang="ts">

import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import InlineNameInput from '@/components/common/InlineNameInput.vue';
import { openedOrg } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import { apiErrorMessage, useCreateForm } from '@/composables/useCreateForm';
import { useCategoryCreation } from '@/composables/useCategoryCreation';
import type { Category } from '@/types/types';

const route = useRoute();
const { stop } = useCategoryCreation();
const { submitting, error, run } = useCreateForm();

const name = ref('');

const isHome = computed(() => route.name === 'OrgHome' || route.name === 'OrgThreadHome');
const space = computed(() => (isHome.value ? null : openedOrg.value?.spaces?.find(s => s.id === route.params.spaceId) ?? null));
const categories = computed<Category[] | undefined>(() => (isHome.value ? openedOrg.value?.home?.categories : space.value?.categories));

const submit = () => run(async () => {
    const trimmed = name.value.trim();
    if (!trimmed) return;
    const url = isHome.value ? `/api/categories/org/${route.params.orgId}` : `/api/categories/space/${route.params.spaceId}`;
    const res = await sfetch(url, {
        method: 'POST',
        body: JSON.stringify({ name: trimmed, index: (categories.value?.length ?? 0) + 1 }),
    });
    if (!res.ok) throw new Error(await apiErrorMessage(res, 'Création de la catégorie impossible, réessayez.'));
    const category = await res.json();
    if (category?.error) throw new Error('Création de la catégorie impossible, réessayez.');
    if (categories.value && !categories.value.some(c => c.id === category.id)) categories.value.push(category as Category);
    stop();
});

</script>
