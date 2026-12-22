<template>

    <div v-if="$slots.default" @click.stop="open">
        <slot />
    </div>

    <Popup :is-open="isOpen" @close="close">

        <template #title>Nouveau salon</template>

        <form id="create-thread-form" class="flex flex-col gap-5" @submit.prevent="submit">

            <ChoiceGroup v-model="type" size="lg" aria-label="Type de salon" :disabled="submitting" :options="TYPES" />

            <div class="flex flex-col gap-3">
                <div class="flex flex-col gap-2 min-w-0">
                    <label for="create-thread-name" class="text-xs font-bold text-(--text2) uppercase tracking-wider">Nom</label>
                    <div class="relative">
                        <i class="bi absolute left-3.5 top-1/2 -translate-y-1/2 text-(--text2)" :class="type === 'vocal' ? 'bi-volume-up-fill' : 'bi-hash'" aria-hidden="true" />
                        <input
                            id="create-thread-name"
                            ref="nameInput"
                            v-model="name"
                            type="text"
                            maxlength="255"
                            autocomplete="off"
                            :placeholder="type === 'vocal' ? 'Ex : point du lundi' : 'Ex : annonces'"
                            :disabled="submitting"
                            class="w-full bg-(--bg2)/30 border border-(--text)/10 rounded-xl pl-9 pr-4 py-3 text-(--text) placeholder:text-(--text2) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/20 transition-all"
                        />
                    </div>
                </div>
                <div v-if="categoryOptions.length > 1" class="flex items-center gap-2 min-w-0">
                    <SelectMenu
                        v-model="categoryId"
                        :options="categoryOptions"
                        prefix="Dans"
                        aria-label="Catégorie du salon"
                        :z-index="2100"
                        :disabled="submitting"
                    />
                </div>
            </div>

            <div class="flex flex-col gap-2.5">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Qui peut voir ce salon</span>
                <ChoiceGroup v-model="visibility" aria-label="Qui peut voir ce salon" :disabled="submitting" :options="visibilityOptions" />
                <MemberSelector
                    v-if="visibility === 'some'"
                    v-model="viewers"
                    :candidates="scopeCandidates"
                    warn-no-key
                    aria-label="Ajouter des membres qui peuvent voir le salon"
                    :disabled="submitting"
                />
            </div>

            <div v-if="type === 'text'" class="flex flex-col gap-2.5">
                <span class="text-xs font-bold text-(--text2) uppercase tracking-wider">Qui peut écrire</span>
                <ChoiceGroup v-model="writing" aria-label="Qui peut écrire" :disabled="submitting" :options="WRITING" />
                <MemberSelector
                    v-if="writing === 'some'"
                    v-model="writers"
                    :candidates="writerCandidates"
                    fixed-label="Vous et les administrateurs"
                    aria-label="Ajouter des membres qui peuvent écrire"
                    :disabled="submitting"
                />
            </div>

            <div v-if="error" role="alert" class="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 text-red-400 text-sm">
                <i class="bi bi-exclamation-circle mt-0.5" />
                <span>{{ error }}</span>
            </div>

        </form>

        <template #footer>

            <button type="button" class="default" :disabled="submitting" @click="close">Annuler</button>

            <button
                type="submit"
                form="create-thread-form"
                class="primary"
                :class="submitting ? 'loader' : ''"
                :disabled="!name.trim() || !categoryId || submitting"
            >
                Créer le salon
            </button>

        </template>

    </Popup>

</template>

<script setup lang="ts">

import { computed, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Popup from '@/components/Popup.vue';
import ChoiceGroup, { type ChoiceOption } from '@/components/common/ChoiceGroup.vue';
import MemberSelector from '@/components/common/MemberSelector.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import { openedOrg, user } from '@/assets/var';
import { resolveMemberSelection, type MemberSelection } from '@/assets/utils/memberDirectory';
import { useCreateForm } from '@/composables/useCreateForm';
import { useHerePermissions } from '@/composables/useHerePermissions';
import { useToast } from '@/composables/useToast';
import { createEncryptedThread } from '@/services/threadCreation';
import type { Category, Thread, ThreadType, User } from '@/types/types';

const route = useRoute();
const router = useRouter();
const toast = useToast();
const { canHere } = useHerePermissions();

const props = defineProps<{
    /** Catégorie proposée à l'ouverture (celle d'où l'on a cliqué). */
    categoryId: string;
    index: number;
}>();

const emit = defineEmits<{ (e: 'opened'): void }>();

const TYPES: ChoiceOption<ThreadType>[] = [
    { value: 'text', label: 'Texte', icon: 'bi-hash' },
    { value: 'vocal', label: 'Vocal', icon: 'bi-volume-up-fill' },
];
const WRITING: ChoiceOption<'all' | 'some'>[] = [
    { value: 'all', label: 'Tous ceux qui voient' },
    { value: 'some', label: 'Certains membres' },
];

const isOpen = ref(false);
const type = ref<ThreadType>('text');
const name = ref('');
const categoryId = ref('');
const visibility = ref<'all' | 'some'>('all');
const writing = ref<'all' | 'some'>('all');
const viewers = ref<MemberSelection>({ userIds: [], roleIds: [] });
const writers = ref<MemberSelection>({ userIds: [], roleIds: [] });
const nameInput = ref<HTMLInputElement | null>(null);

const { submitting, error, run, reset } = useCreateForm();

const isHome = computed(() => route.name === 'OrgHome' || route.name === 'OrgThreadHome');
const space = computed(() => (isHome.value ? null : openedOrg.value?.spaces?.find(s => s.id === route.params.spaceId) ?? null));
const myId = computed(() => user.value?.id ?? '');

// Ouvrable sans déclencheur (slot vide) : un menu déroulant ne doit pas héberger la pop-up, il se fermerait au
// premier clic dedans et la démonterait avec lui — cf. ThreadBarDropDown.vue.
const open = () => {
    isOpen.value = true;
    emit('opened');
};
defineExpose({ open });

const categories = computed<Category[]>(() => (isHome.value ? openedOrg.value?.home?.categories : space.value?.categories) ?? []);
const threads = computed<Thread[]>(() => (isHome.value ? openedOrg.value?.home?.threads : space.value?.threads) ?? []);
const categoryOptions = computed(() => [...categories.value]
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map(c => ({ value: c.id, label: c.name })));

/** Membres qui ont accès au lieu du salon : tout l'accueil, ou les membres de l'espace. */
const scopeIds = computed(() => (isHome.value
    ? (openedOrg.value?.members ?? []).map(m => m.userId)
    : (space.value?.membersId ?? [])));
/** À l'accueil, la recherche passe par le serveur (toute l'organisation) ; dans un espace, parmi ses membres. */
const scopeCandidates = computed(() => (isHome.value ? null : scopeIds.value));

const viewerIds = computed(() => {
    const within = new Set(scopeIds.value);
    const ids = visibility.value === 'some' ? resolveMemberSelection(viewers.value, within) : scopeIds.value;
    return [...new Set([...ids, myId.value].filter(Boolean))];
});
const writerCandidates = computed(() => (visibility.value === 'some' ? viewerIds.value : scopeCandidates.value));

const canPrivate = computed(() => canHere('THREAD_CREATE_PRIVATE'));
const visibilityOptions = computed<ChoiceOption<'all' | 'some'>[]>(() => [
    { value: 'all', label: isHome.value ? 'Toute l\'organisation' : 'Tout l\'espace' },
    { value: 'some', label: 'Certains membres', disabled: !canPrivate.value, disabledReason: "Vous n'avez pas le droit de créer un salon privé." },
]);

watch(isOpen, async (o) => {
    if (!o) return;
    type.value = 'text';
    name.value = '';
    categoryId.value = props.categoryId || categoryOptions.value[0]?.value || '';
    visibility.value = 'all';
    writing.value = 'all';
    viewers.value = { userIds: [], roleIds: [] };
    writers.value = { userIds: [], roleIds: [] };
    reset();
    await nextTick();
    nameInput.value?.focus();
});

const close = () => {
    if (!submitting.value) isOpen.value = false;
};

const submit = () => run(async () => {
    const trimmed = name.value.trim();
    if (!trimmed || !categoryId.value) return;
    const isPrivate = visibility.value === 'some';
    const isReadOnly = type.value === 'text' && writing.value === 'some';
    const accessIds = viewerIds.value;
    const accessSet = new Set(accessIds);
    const recipients = (openedOrg.value?.members ?? []).filter(m => m.user && accessSet.has(m.userId)).map(m => m.user as User);
    if (user.value && !recipients.some(r => r.id === user.value!.id)) recipients.push(user.value);

    // Rang du salon : à la fin de sa catégorie (celle d'origine garde l'index donné par l'appelant).
    const index = categoryId.value === props.categoryId
        ? props.index
        : threads.value.filter(t => t.categoryId === categoryId.value).length + 1;

    const spaceId = route.params.spaceId as string;
    const { thread, skipped } = await createEncryptedThread({
        scope: isHome.value ? 'org' : 'space',
        scopeId: isHome.value ? (route.params.orgId as string) : spaceId,
        categoryId: categoryId.value,
        index,
        name: trimmed,
        type: type.value,
        isPrivate,
        accessMembersId: isPrivate ? accessIds : [],
        isReadOnly,
        writersId: isReadOnly ? resolveMemberSelection(writers.value, accessSet) : [],
        recipients,
    });

    if (isHome.value) {
        const list = openedOrg.value?.home?.threads;
        if (list && !list.some(t => t.id === thread.id)) list.push(thread);
    } else {
        const list = space.value?.threads;
        if (list && !list.some(t => t.id === thread.id)) list.push(thread);
        import('@/services/LocalSearchVectorDB').then(({ localSearchDB }) => {
            localSearchDB.insertDocument({ id: thread.id, workspaceId: spaceId, type: 'THREAD', textContent: thread.name, vector: Array(384).fill(0) });
        });
    }

    isOpen.value = false;
    if (skipped.length) {
        toast.show(`Salon créé. ${skipped.length} membre${skipped.length > 1 ? 's' : ''} sans clé de chiffrement n'${skipped.length > 1 ? 'ont' : 'a'} pas reçu l'accès.`, 'warning', 6000);
    } else {
        toast.show('Salon créé.', 'success');
    }
    await nextTick();
    if (isHome.value) router.push({ name: 'OrgThreadHome', params: { orgId: route.params.orgId, threadId: thread.id } });
    else router.push({ name: 'SpaceThreadView', params: { orgId: route.params.orgId, spaceId, threadId: thread.id } });
});

</script>
